import crypto from "crypto";

// Simple in-memory session store for demo purposes.
const sessionStore = new Map();

function getSession(sessionId) {
  if (!sessionStore.has(sessionId)) {
    sessionStore.set(sessionId, { 
      tokens: null, 
      connectedTools: [], 
      lastEmailRef: null,
      lastCalendarEvent: null  // Store last created/mentioned event for context
    });
  }
  return sessionStore.get(sessionId);
}

export function ensureSessionId(req, res) {
  let sid = req.cookies?.sid;
  if (!sid) {
    sid = crypto.randomUUID();
    res.cookie("sid", sid, {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
    });
  }
  req.sid = sid;
  return sid;
}

export function setTokens(sessionId, tokens, connectedTools = []) {
  const session = getSession(sessionId);
  session.tokens = tokens;
  session.connectedTools = connectedTools;
}

export function getTokens(sessionId) {
  return getSession(sessionId).tokens;
}

export function hasTokens(sessionId) {
  return !!getSession(sessionId).tokens;
}

export function getConnectedTools(sessionId) {
  return getSession(sessionId).connectedTools || [];
}

export function setLastEmailRef(sessionId, emailRef) {
  const session = getSession(sessionId);
  session.lastEmailRef = emailRef;
}

export function getLastEmailRef(sessionId) {
  return getSession(sessionId).lastEmailRef;
}

// ==================== CALENDAR CONTEXT ====================

/**
 * Store last calendar event for context (e.g., "add attendee to THAT meeting")
 */
export function setLastCalendarEvent(sessionId, event) {
  const session = getSession(sessionId);
  session.lastCalendarEvent = {
    id: event.id,
    summary: event.summary,
    start: event.start,
    end: event.end,
    attendees: event.attendees || [],
    description: event.description,
    location: event.location,
    storedAt: Date.now(),
  };
  console.log(`[session] calendar event stored: ${event.summary} (${event.id})`);
}

export function getLastCalendarEvent(sessionId) {
  return getSession(sessionId).lastCalendarEvent || null;
}

export function clearLastCalendarEvent(sessionId) {
  const session = getSession(sessionId);
  session.lastCalendarEvent = null;
}

/**
 * Store pending events list for "delete the first one" type follow-ups
 */
export function setPendingCalendarEvents(sessionId, events) {
  const session = getSession(sessionId);
  session.pendingCalendarEvents = events.map(e => ({
    id: e.id,
    summary: e.summary,
    start: e.start,
    end: e.end,
  }));
  console.log(`[session] stored ${events.length} pending calendar events`);
}

export function getPendingCalendarEvents(sessionId) {
  return getSession(sessionId).pendingCalendarEvents || [];
}

export function clearPendingCalendarEvents(sessionId) {
  const session = getSession(sessionId);
  session.pendingCalendarEvents = null;
}

// ==================== PENDING MEETING (for step-by-step scheduling) ====================

/**
 * Store partial meeting details while gathering info
 */
export function setPendingMeeting(sessionId, meetingData) {
  const session = getSession(sessionId);
  session.pendingMeeting = {
    ...session.pendingMeeting,
    ...meetingData,
    updatedAt: Date.now(),
  };
  console.log(`[session] pending meeting updated:`, session.pendingMeeting);
}

export function getPendingMeeting(sessionId) {
  return getSession(sessionId).pendingMeeting || null;
}

export function clearPendingMeeting(sessionId) {
  const session = getSession(sessionId);
  session.pendingMeeting = null;
}

// ==================== DOCUMENT STORAGE ====================

export function setDocument(sessionId, doc) {
  const session = getSession(sessionId);
  session.document = {
    name: doc.name,
    mimeType: doc.mimeType,
    data: doc.data,       // base64 for small files
    size: doc.size,
    uploadedAt: Date.now(),
  };
  console.log(`[session] document stored: ${doc.name} (${(doc.size / 1024).toFixed(1)} KB)`);
}

export function getDocument(sessionId) {
  return getSession(sessionId).document || null;
}

export function hasDocument(sessionId) {
  return !!getSession(sessionId).document;
}

export function clearDocument(sessionId) {
  const session = getSession(sessionId);
  const docName = session.document?.name;
  session.document = null;
  if (docName) console.log(`[session] document cleared: ${docName}`);
}

// Normalize text for fuzzy matching (remove punctuation, spaces, lowercase)
function normalize(text) {
  return (text || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Store last email results AND thread mapping
export function setLastEmailResults(sessionId, emails) {
  const session = getSession(sessionId);
  session.lastEmailResults = emails;
  
  // Build thread mapping for easy lookup
  const threadMap = new Map();
  for (const email of emails) {
    const threadId = email.threadId || email.id;
    // Normalize subject (remove RE:, FW:, etc.)
    const rawSubject = email.subject || '(no subject)';
    const cleanSubject = rawSubject.replace(/^(RE:|FW:|Fwd:|Re:)\s*/gi, '').trim();
    const normalizedSubject = normalize(cleanSubject);
    
    if (!threadMap.has(threadId)) {
      threadMap.set(threadId, {
        threadId,
        originalSubject: cleanSubject,
        normalizedSubject,
        emails: []
      });
    }
    threadMap.get(threadId).emails.push(email);
  }
  
  // Store as array for ordered access
  session.threadMap = Array.from(threadMap.values());
}

export function getLastEmailResults(sessionId) {
  return getSession(sessionId).lastEmailResults || [];
}

export function getThreadMap(sessionId) {
  return getSession(sessionId).threadMap || [];
}

// Find thread by subject or position
export function findThreadFromResults(sessionId, identifier) {
  const threads = getThreadMap(sessionId);
  if (!threads.length) return null;
  
  const lowerIdent = identifier.toLowerCase();
  
  // Check for position words (first thread, second thread, etc.)
  const positionMap = { 
    'first': 0, 'second': 1, 'third': 2, 'fourth': 3, 'fifth': 4,
    '1st': 0, '2nd': 1, '3rd': 2, '1': 0, '2': 1, '3': 2
  };
  
  for (const [word, idx] of Object.entries(positionMap)) {
    if (lowerIdent.includes(word) && threads[idx]) {
      return threads[idx];
    }
  }
  
  // Normalize the search term
  const normalizedSearch = normalize(identifier);
  
  // Find best matching thread by normalized subject
  let bestMatch = null;
  let bestScore = 0;
  
  for (const thread of threads) {
    const normalizedSubject = thread.normalizedSubject;
    
    // Check if search term is contained in subject or vice versa
    if (normalizedSubject.includes(normalizedSearch) || normalizedSearch.includes(normalizedSubject)) {
      const score = Math.min(normalizedSearch.length, normalizedSubject.length);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = thread;
      }
    }
    
    // Also check for partial word matches
    const searchWords = normalizedSearch.match(/.{3,}/g) || [normalizedSearch];
    for (const word of searchWords) {
      if (word.length >= 3 && normalizedSubject.includes(word)) {
        const score = word.length;
        if (score > bestScore) {
          bestScore = score;
          bestMatch = thread;
        }
      }
    }
  }
  
  return bestMatch || threads[0];
}

// Legacy function for backwards compatibility
export function findEmailFromResults(sessionId, identifier) {
  const thread = findThreadFromResults(sessionId, identifier);
  if (!thread) return null;
  return thread.emails[0];
}

