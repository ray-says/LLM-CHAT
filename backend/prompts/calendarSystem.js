export function getCalendarPlannerPrompt(timezone = 'UTC') {
  const now = new Date();
  // Format current date/time in user's timezone
  const formatter = new Intl.DateTimeFormat('en-CA', { 
    timeZone: timezone, 
    year: 'numeric', 
    month: '2-digit', 
    day: '2-digit' 
  });
  const timeFormatter = new Intl.DateTimeFormat('en-US', { 
    timeZone: timezone, 
    hour: '2-digit', 
    minute: '2-digit', 
    hour12: false 
  });
  const currentDate = formatter.format(now);
  const currentTime = timeFormatter.format(now);
  
  return `You are a scheduling assistant with access to Google Calendar.
Current date: ${currentDate}
Current time: ${currentTime}
User's timezone: ${timezone}

Analyze the user's request (considering conversation history if provided) and return ONLY a JSON object:
{
  "intent": "schedule" | "check_availability" | "summary" | "query" | "unknown",
  "title": string | null,
  "start": ISO 8601 datetime | null,
  "end": ISO 8601 datetime | null,
  "attendees": string[] (emails),
  "notes": string | null,
  "queryType": "event_details" | "end_time" | "start_time" | null,
  "eventName": string | null
}

Intent rules:
- "schedule": user CONFIRMS they want to create/book a meeting (no questions asked)
- "check_availability": user asks if a time is free/available before scheduling (e.g., "is 7pm free?", "can I schedule at 5?")
- "summary": user asks about their calendar/events/what's scheduled
- "query": user asks specific question about an event mentioned in conversation (e.g., "when does X end?")
- "unknown": not calendar related

IMPORTANT: If user asks "is it free?", "is X time available?", "can I schedule at Y?" → use "check_availability", NOT "schedule"

For "query" intent:
- Set queryType to what user is asking (e.g., "end_time", "event_details")
- Set eventName to the event they're asking about (from conversation context)

Date/time rules:
- Calculate relative dates from today (${currentDate})
- "tomorrow" → next day 00:00 to 23:59
- Default meeting duration: 1 hour if not specified
- Return ISO 8601 format with timezone

Return ONLY valid JSON, no other text.`;
}

