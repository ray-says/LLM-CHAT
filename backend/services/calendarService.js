import { google } from "googleapis";
import { createOAuthClient } from "../config/googleOAuth.js";
import { getTokens } from "./sessionStore.js";

function getAuthedClient(sessionId) {
  const tokens = getTokens(sessionId);
  if (!tokens) return null;
  const client = createOAuthClient();
  client.setCredentials(tokens);
  return client;
}

export async function getPrimaryEventsSummary(sessionId, timeMin, timeMax) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");

  const calendar = google.calendar({ version: "v3", auth: client });
  const resp = await calendar.events.list({
    calendarId: "primary",
    timeMin,
    timeMax,
    singleEvents: true,
    orderBy: "startTime",
    maxResults: 50,
  });
  const events = resp.data.items || [];
  return events;
}

export async function findConflicts(sessionId, startIso, endIso) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");
  const calendar = google.calendar({ version: "v3", auth: client });
  const freebusy = await calendar.freebusy.query({
    requestBody: {
      timeMin: startIso,
      timeMax: endIso,
      items: [{ id: "primary" }],
    },
  });
  const busy = freebusy.data.calendars?.primary?.busy || [];
  return busy;
}

export async function createEvent(sessionId, event, addMeet = false) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");
  const calendar = google.calendar({ version: "v3", auth: client });
  
  const insertParams = {
    calendarId: "primary",
    requestBody: event,
  };
  
  // Add conferenceDataVersion if adding Meet link
  if (addMeet || event.conferenceData) {
    insertParams.conferenceDataVersion = 1;
  }
  
  const resp = await calendar.events.insert(insertParams);
  return resp.data;
}

/**
 * Get a single event by ID
 */
export async function getEventById(sessionId, eventId) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");
  const calendar = google.calendar({ version: "v3", auth: client });
  const resp = await calendar.events.get({
    calendarId: "primary",
    eventId,
  });
  return resp.data;
}

/**
 * Update an existing event (partial update with patch)
 * @param {string} sessionId 
 * @param {string} eventId 
 * @param {object} updates - Fields to update (summary, start, end, attendees, description, location)
 */
export async function updateEvent(sessionId, eventId, updates) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");
  const calendar = google.calendar({ version: "v3", auth: client });
  
  // Use patch for partial updates
  const resp = await calendar.events.patch({
    calendarId: "primary",
    eventId,
    requestBody: updates,
    sendUpdates: "all", // Send email notifications to attendees
  });
  return resp.data;
}

/**
 * Delete an event
 */
export async function deleteEvent(sessionId, eventId) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");
  const calendar = google.calendar({ version: "v3", auth: client });
  
  await calendar.events.delete({
    calendarId: "primary",
    eventId,
    sendUpdates: "all", // Notify attendees about cancellation
  });
  return { deleted: true, eventId };
}

/**
 * Find event by name/summary in a time range
 */
export async function findEventByName(sessionId, eventName, daysRange = 30) {
  const now = new Date();
  const timeMin = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
  const timeMax = new Date(now.getTime() + daysRange * 24 * 3600 * 1000).toISOString();
  
  const events = await getPrimaryEventsSummary(sessionId, timeMin, timeMax);
  const searchTerm = (eventName || "").toLowerCase();
  
  // First try exact match
  let match = events.find(e => e.summary?.toLowerCase() === searchTerm);
  
  // Then try partial match
  if (!match) {
    match = events.find(e => e.summary?.toLowerCase().includes(searchTerm));
  }
  
  // Then try if search term contains event name
  if (!match) {
    match = events.find(e => searchTerm.includes(e.summary?.toLowerCase()));
  }
  
  return match || null;
}

