import { Router } from "express";
import { getCalendarPlannerPrompt } from "../prompts/calendarSystem.js";
import { getTokens } from "../services/sessionStore.js";
import { findConflicts, createEvent, getPrimaryEventsSummary } from "../services/calendarService.js";
import { getClient } from "../config/gemini.js";

const router = Router();

function ensureConnected(req, res) {
  if (!req.sid) return false;
  const tokens = getTokens(req.sid);
  if (!tokens) {
    res.status(401).json({ error: "not_connected" });
    return false;
  }
  return true;
}

async function parseRequestWithModel(message, timezone = 'UTC', history = []) {
  const ai = getClient();
  const systemPrompt = getCalendarPlannerPrompt(timezone);
  
  // Build conversation context from history
  let contextBlock = "";
  if (history.length > 0) {
    contextBlock = "Recent conversation:\n" + 
      history.map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`).join("\n") +
      "\n\n";
  }
  
  const prompt = `${systemPrompt}\n\n${contextBlock}Current user request: "${message}"`;
  const resp = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
  });
  // @google/genai returns text directly on the response object
  const text = resp.text ?? "";
  console.log("parseRequestWithModel raw:", text);
  try {
    if (!text) throw new Error("no text in model response");
    const jsonStart = text.indexOf("{");
    const jsonEnd = text.lastIndexOf("}");
    if (jsonStart === -1 || jsonEnd === -1) throw new Error("no json found");
    const parsed = JSON.parse(text.slice(jsonStart, jsonEnd + 1));
    return parsed;
  } catch (err) {
    console.error("parseRequestWithModel JSON parse failed:", err);
    return { intent: "unknown" };
  }
}

function heuristicIntent(message) {
  const q = message.toLowerCase();
  // Check availability keywords (questions about free time)
  const availabilityKeys = ["is it free", "is that free", "am i free", "is .* available", "available at", "free at", "can i schedule"];
  if (availabilityKeys.some((k) => new RegExp(k).test(q))) return "check_availability";
  // Schedule intent keywords (direct commands, no question)
  const scheduleKeys = ["schedule a", "book a", "set up a", "create a meeting", "arrange a", "please schedule", "go ahead and schedule"];
  if (scheduleKeys.some((k) => q.includes(k)) && !q.includes("?")) return "schedule";
  // Summary intent keywords
  const summaryKeys = ["my schedule", "my calendar", "what's on", "whats on", "my day", "my week", "my events", "what do i have"];
  if (summaryKeys.some((k) => q.includes(k))) return "summary";
  return "unknown";
}

async function parseIntent(message, timezone = 'UTC', history = []) {
  const parsed = await parseRequestWithModel(message, timezone, history);
  if (parsed.intent && parsed.intent !== "unknown") return parsed;
  // Fallback to heuristic if model couldn't determine intent
  const h = heuristicIntent(message);
  if (h !== "unknown") {
    console.log("[parseIntent] using heuristic fallback:", h);
    return { ...parsed, intent: h };
  }
  return parsed;
}

function suggestAlternatives(requestedStart, requestedEnd, conflicts, count = 2) {
  const duration = new Date(requestedEnd) - new Date(requestedStart);
  const slots = [];
  
  // Find the latest conflict end time
  let latestConflictEnd = new Date(requestedEnd);
  for (const c of conflicts) {
    const conflictEnd = new Date(c.end);
    if (conflictEnd > latestConflictEnd) {
      latestConflictEnd = conflictEnd;
    }
  }
  
  // Suggest slots starting AFTER all conflicts end
  for (let i = 0; i < count; i++) {
    const slotStart = new Date(latestConflictEnd.getTime() + i * 30 * 60 * 1000);
    const slotEnd = new Date(slotStart.getTime() + duration);
    slots.push({ start: slotStart.toISOString(), end: slotEnd.toISOString() });
  }
  return slots;
}

router.post("/plan", async (req, res) => {
  console.log("[calendar/plan] req.sid:", req.sid);
  if (!ensureConnected(req, res)) {
    console.log("[calendar/plan] not connected, returning 401");
    return;
  }
  const { message, timezone = 'UTC', history = [] } = req.body || {};
  if (!message) return res.status(400).json({ error: "message_required" });
  try {
    console.log("[calendar/plan] parsing intent for:", message, "timezone:", timezone, "history length:", history.length);
    const parsed = await parseIntent(message, timezone, history);
    console.log("[calendar/plan] parsed intent:", parsed);
    if (parsed.intent === "schedule") {
      if (!parsed.start || !parsed.end) {
        return res.json({
          status: "need_info",
          message: "I need the time window to schedule this. Please provide start and end.",
        });
      }
      const conflicts = await findConflicts(req.sid, parsed.start, parsed.end);
      if (!conflicts || conflicts.length === 0) {
        const created = await createEvent(req.sid, {
          summary: parsed.title || "New meeting",
          start: { dateTime: parsed.start, timeZone: timezone },
          end: { dateTime: parsed.end, timeZone: timezone },
          attendees: (parsed.attendees || []).map((email) => ({ email })),
          description: parsed.notes || "",
        });
        return res.json({
          status: "created",
          event: created,
          message: `Scheduled "${created.summary}" at ${parsed.start}.`,
        });
      }
      return res.json({
        status: "conflict",
        conflicts,
        suggestions: suggestAlternatives(parsed.start, parsed.end, conflicts),
        message: "Time is busy. Here are alternative slots.",
      });
    }

    if (parsed.intent === "check_availability") {
      if (!parsed.start || !parsed.end) {
        return res.json({
          status: "need_info",
          message: "What time would you like me to check?",
        });
      }
      const conflicts = await findConflicts(req.sid, parsed.start, parsed.end);
      if (!conflicts || conflicts.length === 0) {
        return res.json({
          status: "available",
          start: parsed.start,
          end: parsed.end,
          title: parsed.title,
          message: `Yes, that time is free! Would you like me to schedule the meeting?`,
        });
      }
      return res.json({
        status: "busy",
        conflicts,
        suggestions: suggestAlternatives(parsed.start, parsed.end, conflicts),
        message: "That time is busy.",
      });
    }

    if (parsed.intent === "summary") {
      const now = new Date();
      const timeMin = parsed.start || now.toISOString();
      const timeMax = parsed.end || new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString();
      console.log("[calendar/plan] fetching events from", timeMin, "to", timeMax);
      const events = await getPrimaryEventsSummary(req.sid, timeMin, timeMax);
      console.log("[calendar/plan] got", events.length, "events");
      return res.json({
        status: "summary",
        events,
        start: timeMin,
        end: timeMax,
      });
    }

    if (parsed.intent === "query" && parsed.eventName) {
      // User asking about a specific event - search recent events
      const now = new Date();
      const timeMin = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
      const timeMax = new Date(now.getTime() + 30 * 24 * 3600 * 1000).toISOString();
      const events = await getPrimaryEventsSummary(req.sid, timeMin, timeMax);
      
      // Find matching event by name (case-insensitive partial match)
      const searchTerm = parsed.eventName.toLowerCase();
      const match = events.find(e => e.summary?.toLowerCase().includes(searchTerm));
      
      if (match) {
        const startTime = match.start?.dateTime || match.start?.date;
        const endTime = match.end?.dateTime || match.end?.date;
        const startDate = new Date(startTime);
        const endDate = new Date(endTime);
        const timeOpts = { hour: 'numeric', minute: '2-digit' };
        
        let answer = '';
        if (parsed.queryType === "end_time") {
          answer = `**${match.summary}** wraps up at **${endDate.toLocaleTimeString('en-US', timeOpts)}**.`;
        } else if (parsed.queryType === "start_time") {
          answer = `**${match.summary}** starts at **${startDate.toLocaleTimeString('en-US', timeOpts)}**.`;
        } else {
          answer = `**${match.summary}** runs from **${startDate.toLocaleTimeString('en-US', timeOpts)}** to **${endDate.toLocaleTimeString('en-US', timeOpts)}**.`;
        }
        return res.json({ status: "query_result", message: answer, event: match });
      }
      return res.json({ status: "query_result", message: `Hmm, I couldn't find an event called "${parsed.eventName}" on your calendar. Maybe it's named differently?` });
    }

    return res.json({ status: "noop", message: "No actionable calendar intent detected." });
  } catch (err) {
    console.error("calendar plan error:", err);
    res.status(500).json({ error: "calendar_plan_failed" });
  }
});

export default router;