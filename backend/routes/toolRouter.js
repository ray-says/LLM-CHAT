import { Router } from "express";
import { getRouterPrompt } from "../prompts/routerPrompt.js";
import { buildGmailContextPrompt, buildEmailComposerPrompt } from "../prompts/gmailAssistant.js";
import { getTokens, getConnectedTools, getLastEmailRef, setLastEmailRef, setLastEmailResults, findEmailFromResults, findThreadFromResults, getLastEmailResults, setDocument, getDocument, hasDocument, clearDocument as clearSessionDocument, setLastCalendarEvent, getLastCalendarEvent, setPendingCalendarEvents, getPendingCalendarEvents, clearPendingCalendarEvents, setPendingMeeting, getPendingMeeting, clearPendingMeeting } from "../services/sessionStore.js";
import { findConflicts, createEvent, getPrimaryEventsSummary, updateEvent, deleteEvent, findEventByName, getEventById } from "../services/calendarService.js";
import { getRecentEmails, searchEmails, getEmailById, createDraft, getEmailThread } from "../services/gmailService.js";
import { analyzeDocument, getDocumentInfo } from "../services/documentService.js";
import { getClient } from "../config/gemini.js";

const router = Router();

// DELETE /api/tools/document - Clear document from session
router.delete("/document", (req, res) => {
  if (!req.sid) {
    return res.status(400).json({ error: "no_session" });
  }
  
  clearSessionDocument(req.sid);
  console.log("[tool-router] document cleared from session");
  
  return res.json({ success: true });
});

// Helper to check connection
function ensureConnected(req, res) {
  if (!req.sid) return false;
  const tokens = getTokens(req.sid);
  if (!tokens) {
    res.status(401).json({ error: "not_connected", message: "Please connect your Google account first." });
    return false;
  }
  return true;
}

// Route the user request to the appropriate tool
async function routeRequest(message, timezone, history, connectedTools, documentInfo = null) {
  const ai = getClient();
  const systemPrompt = getRouterPrompt(timezone, connectedTools, documentInfo);
  
  let contextBlock = "";
  if (history.length > 0) {
    contextBlock = "Recent conversation:\n" + 
      history.map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`).join("\n") +
      "\n\n";
  }
  
  const prompt = `${systemPrompt}\n\n${contextBlock}User message: "${message}"`;
  
  const resp = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
  });
  
  const text = resp.text ?? "";
  console.log("[router] raw response:", text);
  
  try {
    const jsonStart = text.indexOf("{");
    const jsonEnd = text.lastIndexOf("}");
    if (jsonStart === -1 || jsonEnd === -1) throw new Error("no json");
    return JSON.parse(text.slice(jsonStart, jsonEnd + 1));
  } catch (err) {
    console.error("[router] parse error:", err);
    return { tool: "chat", confidence: 0.5, intent: "unknown" };
  }
}

// Format date helpers
function formatDateNatural(isoString) {
  const d = new Date(isoString);
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatTime(isoString) {
  return new Date(isoString).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// Suggest alternative times after conflicts
function suggestAlternatives(requestedStart, requestedEnd, conflicts, count = 2) {
  const duration = new Date(requestedEnd) - new Date(requestedStart);
  const slots = [];
  
  let latestConflictEnd = new Date(requestedEnd);
  for (const c of conflicts) {
    const conflictEnd = new Date(c.end);
    if (conflictEnd > latestConflictEnd) latestConflictEnd = conflictEnd;
  }
  
  for (let i = 0; i < count; i++) {
    const slotStart = new Date(latestConflictEnd.getTime() + i * 30 * 60 * 1000);
    const slotEnd = new Date(slotStart.getTime() + duration);
    slots.push({ start: slotStart.toISOString(), end: slotEnd.toISOString() });
  }
  return slots;
}

// Execute calendar actions
async function handleCalendar(sessionId, intent, params, timezone) {
  console.log("[calendar] intent:", intent, "params:", params);
  
  if (intent === "schedule") {
    // Merge with any pending meeting from previous turns
    const pendingMeeting = getPendingMeeting(sessionId) || {};
    const merged = {
      title: params.title || pendingMeeting.title || "Meeting",
      start: params.start || pendingMeeting.start,
      end: params.end || pendingMeeting.end,
      attendees: params.attendees?.length > 0 ? params.attendees : pendingMeeting.attendees,
      duration: params.duration || pendingMeeting.duration, // No default - must be asked
      addMeet: params.addMeet !== undefined ? params.addMeet : pendingMeeting.addMeet, // No default - must be asked
    };
    
    // Calculate end time from duration if start exists but end doesn't
    if (merged.start && !merged.end) {
      const startDate = new Date(merged.start);
      merged.end = new Date(startDate.getTime() + merged.duration * 60 * 1000).toISOString();
    }
    
    // Check if time needs AM/PM clarification (params.needsAmPm flag from router)
    if (params.needsAmPm) {
      setPendingMeeting(sessionId, { ...merged, askedOptionals: true });
      return { 
        status: "need_info", 
        message: `Did you mean ${params.ambiguousTime} AM or PM?`,
        pendingMeeting: merged 
      };
    }
    
    // Filter valid email attendees
    const validAttendees = (merged.attendees || [])
      .filter(e => typeof e === 'string' && e.includes('@'));
    
    // Track if we've already asked about optional fields (duration, meet)
    const askedOptionals = pendingMeeting.askedOptionals || false;
    
    // FIRST TIME: Ask about time, duration, and Meet together
    if (!merged.start && !askedOptionals) {
      setPendingMeeting(sessionId, { ...merged, askedOptionals: true });
      return { 
        status: "need_info", 
        message: "When would you like to schedule it, how long should it be, and would you like a Google Meet link?", 
        pendingMeeting: merged 
      };
    }
    
    // If still no time after first ask, just ask for time
    if (!merged.start) {
      setPendingMeeting(sessionId, { ...merged, askedOptionals: true });
      return { status: "need_info", message: "What time would you like to schedule it?", pendingMeeting: merged };
    }
    
    // Attendees are always required
    if (validAttendees.length === 0) {
      setPendingMeeting(sessionId, { ...merged, askedOptionals: true });
      return { status: "need_info", message: "Who should I invite? Please provide their email addresses.", pendingMeeting: merged };
    }
    
    // After asking once, apply defaults for optional fields
    if (!merged.duration) {
      merged.duration = 30; // Default 30 minutes
    }
    if (merged.addMeet === undefined || merged.addMeet === null) {
      merged.addMeet = false; // Default no Meet link
    }
    
    // All required info present - check for conflicts
    const conflicts = await findConflicts(sessionId, merged.start, merged.end);
    if (conflicts && conflicts.length > 0) {
      // Store pending meeting so user can pick alternative time
      setPendingMeeting(sessionId, merged);
      return {
        status: "conflict",
        conflicts,
        suggestions: suggestAlternatives(merged.start, merged.end, conflicts),
        pendingMeeting: merged,
      };
    }
    
    // No conflicts - create the event
    const eventData = {
      summary: merged.title,
      start: { dateTime: merged.start, timeZone: timezone },
      end: { dateTime: merged.end, timeZone: timezone },
      attendees: validAttendees.map(e => ({ email: e })),
    };
    
    // Add Google Meet if requested
    if (merged.addMeet) {
      eventData.conferenceData = {
        createRequest: {
          requestId: `meet-${Date.now()}`,
          conferenceSolutionKey: { type: "hangoutsMeet" }
        }
      };
    }
    
    const event = await createEvent(sessionId, eventData, merged.addMeet);
    
    // Clear pending and store created event
    clearPendingMeeting(sessionId);
    setLastCalendarEvent(sessionId, event);
    
    return { status: "created", event, start: merged.start, addMeet: merged.addMeet };
  }
  
  if (intent === "check_availability") {
    if (!params.start || !params.end) {
      return { status: "need_info", message: "What time would you like me to check?" };
    }
    const conflicts = await findConflicts(sessionId, params.start, params.end);
    if (!conflicts || conflicts.length === 0) {
      return { status: "available", start: params.start, end: params.end, title: params.title };
    }
    return {
      status: "busy",
      conflicts,
      suggestions: suggestAlternatives(params.start, params.end, conflicts),
    };
  }
  
  if (intent === "summary") {
    const now = new Date();
    const timeMin = params.start || now.toISOString();
    const timeMax = params.end || new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString();
    const events = await getPrimaryEventsSummary(sessionId, timeMin, timeMax);
    
    // Store events for context (e.g., "delete that meeting" after seeing summary)
    if (events.length > 0) {
      setPendingCalendarEvents(sessionId, events);
      // If only ONE event, also set as lastCalendarEvent for easy "that one" reference
      if (events.length === 1) {
        setLastCalendarEvent(sessionId, events[0]);
      }
    }
    
    return { status: "summary", events, start: timeMin, end: timeMax };
  }
  
  if (intent === "query") {
    const now = new Date();
    const timeMin = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
    const timeMax = new Date(now.getTime() + 30 * 24 * 3600 * 1000).toISOString();
    const events = await getPrimaryEventsSummary(sessionId, timeMin, timeMax);
    
    const searchTerm = (params.eventName || "").toLowerCase();
    // Find the most relevant match - prefer exact matches, then partial
    let match = events.find(e => e.summary?.toLowerCase() === searchTerm);
    if (!match) {
      match = events.find(e => e.summary?.toLowerCase().includes(searchTerm));
    }
    
    if (match) {
      const startTime = match.start?.dateTime || match.start?.date;
      const endTime = match.end?.dateTime || match.end?.date;
      const startDate = new Date(startTime);
      const endDate = new Date(endTime);
      const timeOpts = { hour: 'numeric', minute: '2-digit' };
      const dateOpts = { weekday: 'short', month: 'short', day: 'numeric' };
      
      // Extract attendee names
      const attendees = (match.attendees || [])
        .map(a => a.displayName || a.email?.split('@')[0] || 'Unknown')
        .filter(name => name);
      const attendeeList = attendees.length > 0 
        ? attendees.join(', ') 
        : 'No attendees listed';
      
      let answer = '';
      if (params.queryType === "end_time") {
        answer = `**${match.summary}** wraps up at **${endDate.toLocaleTimeString('en-US', timeOpts)}**.`;
      } else if (params.queryType === "start_time") {
        answer = `**${match.summary}** starts at **${startDate.toLocaleTimeString('en-US', timeOpts)}**.`;
      } else if (params.queryType === "attendees" || params.queryType === "details") {
        // Show full details including attendees
        answer = `**${match.summary}**\n`;
        answer += `📅 ${startDate.toLocaleDateString('en-US', dateOpts)} from ${startDate.toLocaleTimeString('en-US', timeOpts)} to ${endDate.toLocaleTimeString('en-US', timeOpts)}\n`;
        answer += `👥 **With:** ${attendeeList}`;
        if (match.description) {
          answer += `\n📝 ${match.description}`;
        }
        if (match.location) {
          answer += `\n📍 ${match.location}`;
        }
      } else {
        answer = `**${match.summary}** runs from **${startDate.toLocaleTimeString('en-US', timeOpts)}** to **${endDate.toLocaleTimeString('en-US', timeOpts)}**.`;
      }
      return { status: "query_result", message: answer, event: match };
    }
    return { status: "query_result", message: `I couldn't find an event called "${params.eventName}" on your calendar.` };
  }
  
  if (intent === "update") {
    // Find the event to update
    let targetEvent = null;
    const eventName = params.eventName || "";
    
    // Check if referring to "last" or "that" event
    if (eventName.toLowerCase() === "last" || eventName.toLowerCase().includes("that")) {
      targetEvent = getLastCalendarEvent(sessionId);
    }
    
    // If not found, search by name
    if (!targetEvent && eventName) {
      targetEvent = await findEventByName(sessionId, eventName);
    }
    
    // Still not found? Try last event as fallback
    if (!targetEvent) {
      targetEvent = getLastCalendarEvent(sessionId);
    }
    
    if (!targetEvent || !targetEvent.id) {
      return { 
        status: "need_info", 
        message: "I couldn't find that event. Which event would you like to update?" 
      };
    }
    
    // Build the update payload
    const updates = params.updates || {};
    const patchData = {};
    
    // Handle adding attendees
    if (updates.addAttendees && updates.addAttendees.length > 0) {
      // Get current attendees from the event
      const currentAttendees = targetEvent.attendees || [];
      const newAttendees = updates.addAttendees
        .filter(email => typeof email === 'string' && email.includes('@'))
        .map(email => ({ email }));
      
      patchData.attendees = [...currentAttendees, ...newAttendees];
    }
    
    // Handle removing attendees
    if (updates.removeAttendees && updates.removeAttendees.length > 0) {
      const currentAttendees = patchData.attendees || targetEvent.attendees || [];
      const removeEmails = updates.removeAttendees.map(e => e.toLowerCase());
      patchData.attendees = currentAttendees.filter(
        a => !removeEmails.includes(a.email?.toLowerCase())
      );
    }
    
    // Handle time change
    if (updates.newTime) {
      // Parse the new time and create start/end
      const newStart = new Date(updates.newTime);
      const duration = 30 * 60 * 1000; // Default 30 min if we can't determine
      const newEnd = new Date(newStart.getTime() + duration);
      
      patchData.start = { dateTime: newStart.toISOString(), timeZone: timezone };
      patchData.end = { dateTime: newEnd.toISOString(), timeZone: timezone };
    }
    
    // Handle title change
    if (updates.newTitle) {
      patchData.summary = updates.newTitle;
    }
    
    // Handle description change
    if (updates.newDescription) {
      patchData.description = updates.newDescription;
    }
    
    // Handle location change
    if (updates.newLocation) {
      patchData.location = updates.newLocation;
    }
    
    if (Object.keys(patchData).length === 0) {
      return { status: "need_info", message: "What would you like to change about this event?" };
    }
    
    console.log("[calendar] updating event:", targetEvent.id, "with:", patchData);
    const updatedEvent = await updateEvent(sessionId, targetEvent.id, patchData);
    
    // Update stored event
    setLastCalendarEvent(sessionId, updatedEvent);
    
    return { status: "updated", event: updatedEvent, changes: Object.keys(patchData) };
  }
  
  if (intent === "delete") {
    const eventName = params.eventName || "";
    const eventTime = params.eventTime || "";
    
    // Check if user is selecting from pending list (e.g., "the first one", "number 2", "Team Sync")
    const pendingEvents = getPendingCalendarEvents(sessionId);
    if (pendingEvents.length > 0) {
      let targetEvent = null;
      
      // Check for number reference
      const numMatch = eventName.match(/(\d+)/);
      if (numMatch) {
        const idx = parseInt(numMatch[1]) - 1;
        if (idx >= 0 && idx < pendingEvents.length) {
          targetEvent = pendingEvents[idx];
        }
      }
      
      // Check for position words
      const positionMap = { 'first': 0, 'second': 1, 'third': 2, 'fourth': 3, 'fifth': 4, 'sixth': 5 };
      for (const [word, idx] of Object.entries(positionMap)) {
        if (eventName.toLowerCase().includes(word) && idx < pendingEvents.length) {
          targetEvent = pendingEvents[idx];
          break;
        }
      }
      
      // Check for name match from pending list
      if (!targetEvent && eventName) {
        targetEvent = pendingEvents.find(e => 
          e.summary?.toLowerCase().includes(eventName.toLowerCase())
        );
      }
      
      // Check for "that", "the", "single", "only" references - use lastCalendarEvent or first pending
      if (!targetEvent) {
        const vagueRefs = ['that', 'the one', 'single', 'only', 'it'];
        const isVagueRef = vagueRefs.some(ref => eventName.toLowerCase().includes(ref));
        if (isVagueRef) {
          // Try lastCalendarEvent first (set when only 1 event was shown)
          targetEvent = getLastCalendarEvent(sessionId);
          // If still not found and only 1 pending event, use that
          if (!targetEvent && pendingEvents.length === 1) {
            targetEvent = pendingEvents[0];
          }
        }
      }
      
      if (targetEvent) {
        console.log("[calendar] deleting from pending list:", targetEvent.id, targetEvent.summary);
        await deleteEvent(sessionId, targetEvent.id);
        clearPendingCalendarEvents(sessionId);
        return { status: "deleted", event: targetEvent };
      }
    }
    
    // Check if user gave a specific reference
    const hasSpecificRef = eventName && 
      (eventName.toLowerCase() === "last" || 
       eventName.toLowerCase().includes("that") ||
       eventName.length > 3); // Has a meaningful event name
    
    // If no specific reference, show list of upcoming meetings
    if (!hasSpecificRef && !eventTime) {
      const now = new Date();
      const timeMax = new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString();
      const events = await getPrimaryEventsSummary(sessionId, now.toISOString(), timeMax);
      
      if (events.length === 0) {
        return { status: "need_info", message: "You don't have any upcoming meetings to cancel." };
      }
      
      // Store for follow-up selection
      setPendingCalendarEvents(sessionId, events.slice(0, 6));
      
      // Build list for user to choose
      const meetingList = events.slice(0, 6).map((ev, i) => {
        const start = ev.start?.dateTime || ev.start?.date;
        const time = start ? new Date(start).toLocaleString('en-US', { 
          weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' 
        }) : 'TBD';
        return `${i + 1}. **${ev.summary || 'Untitled'}** — ${time}`;
      }).join('\n');
      
      return { 
        status: "confirm_delete", 
        message: `Which meeting would you like to cancel?\n\n${meetingList}\n\nJust tell me the name or number.`,
        events: events.slice(0, 6)
      };
    }
    
    // Find the event to delete
    let targetEvent = null;
    
    // Check if referring to "last" or "that" event
    if (eventName.toLowerCase() === "last" || eventName.toLowerCase().includes("that")) {
      targetEvent = getLastCalendarEvent(sessionId);
    }
    
    // Try to find by time if provided
    if (!targetEvent && eventTime) {
      const targetDate = new Date(eventTime);
      const timeMin = new Date(targetDate.getTime() - 30 * 60 * 1000).toISOString();
      const timeMax = new Date(targetDate.getTime() + 30 * 60 * 1000).toISOString();
      const events = await getPrimaryEventsSummary(sessionId, timeMin, timeMax);
      
      if (events.length === 1) {
        targetEvent = events[0];
      } else if (events.length > 1) {
        // Store for follow-up and ask
        setPendingCalendarEvents(sessionId, events);
        const meetingList = events.map((ev, i) => `${i + 1}. **${ev.summary || 'Untitled'}**`).join('\n');
        return { 
          status: "confirm_delete", 
          message: `I found multiple meetings at that time:\n\n${meetingList}\n\nWhich one should I cancel?`,
          events 
        };
      }
    }
    
    // If not found, search by name
    if (!targetEvent && eventName) {
      targetEvent = await findEventByName(sessionId, eventName);
    }
    
    // Still not found? Try last event as fallback
    if (!targetEvent) {
      targetEvent = getLastCalendarEvent(sessionId);
    }
    
    if (!targetEvent || !targetEvent.id) {
      return { 
        status: "need_info", 
        message: "I couldn't find that event. Which event would you like to cancel?" 
      };
    }
    
    console.log("[calendar] deleting event:", targetEvent.id, targetEvent.summary);
    await deleteEvent(sessionId, targetEvent.id);
    clearPendingCalendarEvents(sessionId);
    
    return { status: "deleted", event: targetEvent };
  }
  
  return { status: "noop" };
}

// Generate natural response using LLM
async function generateGmailResponse(userMessage, emailData, history = []) {
  const ai = getClient();
  const prompt = buildGmailContextPrompt(userMessage, emailData, history);
  
  console.log("[gmail-llm] generating response...");
  const resp = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
  });
  
  return resp.text ?? "I processed your email request but couldn't generate a response.";
}

// Compose professional email using LLM
async function composeEmailWithLLM(userIntent, context = {}) {
  const ai = getClient();
  const prompt = buildEmailComposerPrompt(userIntent, context);
  
  console.log("[gmail-llm] composing email for intent:", userIntent);
  const resp = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
  });
  
  const composedEmail = resp.text ?? "";
  console.log("[gmail-llm] composed email length:", composedEmail.length);
  return composedEmail.trim();
}

// Execute Gmail actions with LLM-powered responses
async function handleGmail(sessionId, intent, params, userMessage, history = []) {
  console.log("[gmail] intent:", intent, "params:", params);
  
  let emailData = null;
  
  // Step 1: Fetch the appropriate email data based on intent
  if (intent === "email_summary") {
    const emails = await getRecentEmails(sessionId, 10);
    setLastEmailResults(sessionId, emails);
    if (emails.length > 0) setLastEmailRef(sessionId, emails[0]);
    
    emailData = { type: 'search_results', emails, searchQuery: 'recent inbox' };
  }
  
  else if (intent === "email_search") {
    const query = params.query || `from:${params.senderName}`;
    const emails = await searchEmails(sessionId, query, 10);
    setLastEmailResults(sessionId, emails);
    if (emails.length > 0) setLastEmailRef(sessionId, emails[0]);
    
    emailData = { type: 'search_results', emails, searchQuery: params.senderName || query };
  }
  
  else if (intent === "email_read" || intent === "email_thread") {
    let targetThread = null;
    let targetEmail = null;
    
    // Try stored context first (position or subject match)
    if (params.emailId && typeof params.emailId === 'string') {
      const isRealId = /^[a-zA-Z0-9]{10,}$/.test(params.emailId);
      if (!isRealId) {
        targetThread = findThreadFromResults(sessionId, params.emailId);
        console.log("[gmail] stored context match:", targetThread?.originalSubject);
        if (targetThread?.emails?.length) {
          targetEmail = targetThread.emails[0];
        }
      }
    }
    
    // If no stored match, try FRESH SEARCH with user's keywords
    if (!targetEmail && params.emailId) {
      console.log("[gmail] no stored match, doing fresh search for:", params.emailId);
      const searchQuery = params.emailId.replace(/^(the|show|read|full|message|email|thread|from|about)\s+/gi, '').trim();
      if (searchQuery.length >= 3) {
        const freshResults = await searchEmails(sessionId, searchQuery, 10);
        if (freshResults.length > 0) {
          console.log("[gmail] fresh search found:", freshResults.length, "emails");
          setLastEmailResults(sessionId, freshResults);
          targetEmail = freshResults[0];
          // For fresh search, return search results and let LLM decide
          emailData = { type: 'search_results', emails: freshResults, searchQuery };
        }
      }
    }
    
    // Fallback to last reference
    if (!targetEmail && !emailData) {
      targetEmail = getLastEmailRef(sessionId);
    }
    
    // If we have a specific email to read
    if (targetEmail?.id && !emailData) {
      const wantsThread = intent === "email_thread" || 
        (params.emailId && (params.emailId.toLowerCase().includes('thread') || params.emailId.toLowerCase().includes('full')));
      
      if (wantsThread || (targetThread && targetThread.emails?.length > 1)) {
        const threadMessages = await getEmailThread(sessionId, targetEmail.threadId);
        threadMessages.sort((a, b) => new Date(a.date) - new Date(b.date));
        setLastEmailRef(sessionId, targetEmail);
        
        emailData = { 
          type: 'thread', 
          messages: threadMessages, 
          subject: targetThread?.originalSubject || targetEmail.subject 
        };
      } else {
        const email = await getEmailById(sessionId, targetEmail.id);
        setLastEmailRef(sessionId, email);
        emailData = { type: 'single_email', email };
      }
    }
    
    // Still no data? Report no results
    if (!emailData) {
      emailData = { 
        type: 'no_results', 
        searchQuery: params.emailId || 'your request',
        suggestion: 'Try searching for emails first, e.g., "show me emails from John"'
      };
    }
  }
  
  else if (intent === "draft_reply" || intent === "compose_email") {
    let toAddress, subject, userIntent, threadId, previousEmails = [];
    
    // Check if this is a NEW EMAIL (params has to/subject/body object)
    if (params.draftContent && typeof params.draftContent === 'object' && params.draftContent.to) {
      toAddress = params.draftContent.to;
      subject = params.draftContent.subject || 'No Subject';
      userIntent = params.draftContent.body || userMessage; // User's intent for the email
      threadId = null;
      console.log("[gmail] composing NEW email to:", toAddress);
    } 
    // Check if params has direct to/subject/body
    else if (params.to) {
      toAddress = params.to;
      subject = params.subject || 'No Subject';
      userIntent = params.body || params.draftContent || userMessage;
      threadId = null;
      console.log("[gmail] composing NEW email (direct params) to:", toAddress);
    }
    // Otherwise, this is a REPLY to the last referenced email
    else {
      const lastRef = getLastEmailRef(sessionId);
      
      if (!lastRef) {
        return { 
          status: "llm_response", 
          message: "I'd be happy to help you draft an email! Please specify:\n\n• **To reply**: Tell me which email to reply to (e.g., 'reply to the email from Dardan')\n• **New email**: Tell me who to email (e.g., 'draft an email to john@example.com about...')"
        };
      }
      
      // Extract email from "Name <email>" format
      const fromMatch = lastRef.from?.match(/<(.+?)>/) || [null, lastRef.from];
      toAddress = fromMatch[1] || lastRef.from;
      subject = lastRef.subject?.startsWith("Re:") ? lastRef.subject : `Re: ${lastRef.subject}`;
      userIntent = typeof params.draftContent === 'string' ? params.draftContent : (params.replyIntent || userMessage);
      threadId = lastRef.threadId;
      previousEmails = [lastRef]; // Include previous email for context
      console.log("[gmail] replying to:", toAddress, "thread:", threadId);
    }
    
    // Use LLM to compose professional email
    console.log("[gmail] using LLM to compose email with intent:", userIntent);
    const composedBody = await composeEmailWithLLM(userIntent, {
      to: toAddress,
      subject: subject,
      previousEmails: previousEmails,
    });
    
    // Create the draft with LLM-composed body
    const draft = await createDraft(sessionId, {
      to: toAddress,
      subject: subject,
      body: composedBody,
      threadId: threadId,
    });
    
    const isReply = !!threadId;
    return { 
      status: "llm_response", 
      message: `✅ **Draft ${isReply ? 'reply ' : ''}created!**\n\n**To:** ${toAddress}\n**Subject:** ${subject}\n\n---\n\n${composedBody}\n\n---\n\nI've saved this as a draft in Gmail. You can review and send it from there.\n\nWould you like me to modify the draft or change the tone?`
    };
  }
  
  // Step 2: If we have email data, generate LLM response
  if (emailData) {
    try {
      const llmResponse = await generateGmailResponse(userMessage, emailData, history);
      return { status: "llm_response", message: llmResponse };
    } catch (err) {
      console.error("[gmail-llm] error:", err);
      // Fallback to raw data if LLM fails
      return { status: "email_data", ...emailData };
    }
  }
  
  return { status: "noop" };
}

// Execute Document actions
async function handleDocument(sessionId, intent, params, userMessage, history = []) {
  console.log("[document] intent:", intent, "params:", params);
  
  try {
    const response = await analyzeDocument(sessionId, userMessage, history);
    return { status: "document_response", message: response };
  } catch (err) {
    console.error("[document] error:", err);
    return { 
      status: "document_error", 
      message: "I had trouble analyzing the document. Please try again or upload a different file."
    };
  }
}

// Main router endpoint
router.post("/", async (req, res) => {
  console.log("[tool-router] request received");
  
  const { message, timezone = "UTC", history = [], file } = req.body || {};
  if (!message) return res.status(400).json({ error: "message_required" });
  
  // Handle file upload if present
  if (file && file.data && file.name && file.mimeType) {
    console.log("[tool-router] file received:", file.name, file.mimeType, `${(file.size / 1024).toFixed(1)} KB`);
    setDocument(req.sid, {
      name: file.name,
      mimeType: file.mimeType,
      data: file.data,
      size: file.size || 0,
    });
  }
  
  const connectedTools = getConnectedTools(req.sid);
  const documentInfo = getDocumentInfo(req.sid);
  const hasDoc = hasDocument(req.sid);
  
  console.log("[tool-router] connected tools:", connectedTools, "hasDocument:", hasDoc, "message:", message);
  
  // If no tools connected AND no document, go straight to chat
  if (connectedTools.length === 0 && !hasDoc) {
    return res.json({ tool: "chat", status: "no_tools" });
  }
  
  try {
    // Route the request (include document info)
    const routing = await routeRequest(message, timezone, history, connectedTools, documentInfo);
    console.log("[tool-router] routing decision:", routing);
    
    // Handle clarification needed (either explicit "clarify" tool OR tool with clarifyQuestion)
    if (routing.tool === "clarify" || (routing.clarifyQuestion && (!routing.params?.start || !routing.params?.end))) {
      return res.json({
        status: "clarify",
        message: routing.clarifyQuestion || "Could you tell me a bit more about what you'd like to do?",
      });
    }
    
    // Handle chat fallback
    if (routing.tool === "chat") {
      return res.json({ tool: "chat", status: "chat" });
    }
    
    // Check if requested tool is connected (skip for document - it doesn't need Google auth)
    if (routing.tool !== "document" && !connectedTools.includes(routing.tool)) {
      return res.json({
        status: "tool_not_connected",
        tool: routing.tool,
        message: `To do that, you'll need to connect your ${routing.tool === "gmail" ? "Gmail" : "Google Calendar"}. Click the + button to connect.`,
      });
    }
    
    // Execute the appropriate tool
    let result;
    if (routing.tool === "document") {
      // Document doesn't require Google auth
      result = await handleDocument(req.sid, routing.intent, routing.params || {}, message, history);
    } else if (routing.tool === "calendar") {
      if (!ensureConnected(req, res)) return;
      result = await handleCalendar(req.sid, routing.intent, routing.params || {}, timezone);
    } else if (routing.tool === "gmail") {
      if (!ensureConnected(req, res)) return;
      // Pass userMessage and history for LLM-powered response
      result = await handleGmail(req.sid, routing.intent, routing.params || {}, message, history);
    }
    
    return res.json({ tool: routing.tool, ...result });
    
  } catch (err) {
    console.error("[tool-router] error:", err);
    return res.status(500).json({ error: "router_error", message: err.message });
  }
});

export default router;

