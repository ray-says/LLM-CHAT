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

/**
 * Get recent emails from inbox
 */
export async function getRecentEmails(sessionId, maxResults = 10) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");

  const gmail = google.gmail({ version: "v1", auth: client });
  
  const response = await gmail.users.messages.list({
    userId: "me",
    maxResults,
    labelIds: ["INBOX"],
  });

  const messages = response.data.messages || [];
  const emails = await Promise.all(
    messages.map(async (msg) => {
      const detail = await gmail.users.messages.get({
        userId: "me",
        id: msg.id,
        format: "metadata",
        metadataHeaders: ["From", "Subject", "Date"],
      });
      
      const headers = detail.data.payload?.headers || [];
      const getHeader = (name) => headers.find((h) => h.name === name)?.value || "";
      
      return {
        id: msg.id,
        threadId: msg.threadId,
        from: getHeader("From"),
        subject: getHeader("Subject"),
        date: getHeader("Date"),
        snippet: detail.data.snippet,
      };
    })
  );

  return emails;
}

/**
 * Search emails by query (sender name, email, or subject keywords)
 */
export async function searchEmails(sessionId, query, maxResults = 10) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");

  const gmail = google.gmail({ version: "v1", auth: client });
  
  const response = await gmail.users.messages.list({
    userId: "me",
    maxResults,
    q: query,
  });

  const messages = response.data.messages || [];
  const emails = await Promise.all(
    messages.map(async (msg) => {
      const detail = await gmail.users.messages.get({
        userId: "me",
        id: msg.id,
        format: "metadata",
        metadataHeaders: ["From", "Subject", "Date"],
      });
      
      const headers = detail.data.payload?.headers || [];
      const getHeader = (name) => headers.find((h) => h.name === name)?.value || "";
      
      return {
        id: msg.id,
        threadId: msg.threadId,
        from: getHeader("From"),
        subject: getHeader("Subject"),
        date: getHeader("Date"),
        snippet: detail.data.snippet,
      };
    })
  );

  return emails;
}

/**
 * Get full email content by ID
 */
export async function getEmailById(sessionId, emailId) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");

  const gmail = google.gmail({ version: "v1", auth: client });
  
  const detail = await gmail.users.messages.get({
    userId: "me",
    id: emailId,
    format: "full",
  });

  const headers = detail.data.payload?.headers || [];
  const getHeader = (name) => headers.find((h) => h.name === name)?.value || "";

  // Extract body text
  let body = "";
  const payload = detail.data.payload;
  
  if (payload.body?.data) {
    body = Buffer.from(payload.body.data, "base64").toString("utf-8");
  } else if (payload.parts) {
    const textPart = payload.parts.find((p) => p.mimeType === "text/plain");
    if (textPart?.body?.data) {
      body = Buffer.from(textPart.body.data, "base64").toString("utf-8");
    }
  }

  return {
    id: emailId,
    threadId: detail.data.threadId,
    from: getHeader("From"),
    to: getHeader("To"),
    subject: getHeader("Subject"),
    date: getHeader("Date"),
    body: body.slice(0, 2000), // Limit body length
    snippet: detail.data.snippet,
  };
}

/**
 * Get email thread with full message bodies
 */
export async function getEmailThread(sessionId, threadId) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");

  const gmail = google.gmail({ version: "v1", auth: client });
  
  const thread = await gmail.users.threads.get({
    userId: "me",
    id: threadId,
    format: "full",
  });

  return thread.data.messages?.map((msg) => {
    const headers = msg.payload?.headers || [];
    const getHeader = (name) => headers.find((h) => h.name === name)?.value || "";
    
    // Extract body text
    let body = "";
    const payload = msg.payload;
    
    if (payload?.body?.data) {
      body = Buffer.from(payload.body.data, "base64").toString("utf-8");
    } else if (payload?.parts) {
      const textPart = payload.parts.find((p) => p.mimeType === "text/plain");
      if (textPart?.body?.data) {
        body = Buffer.from(textPart.body.data, "base64").toString("utf-8");
      }
    }
    
    return {
      id: msg.id,
      from: getHeader("From"),
      subject: getHeader("Subject"),
      date: getHeader("Date"),
      body: body.slice(0, 1500), // Limit per message
      snippet: msg.snippet,
    };
  }) || [];
}

/**
 * Create a draft reply
 */
export async function createDraft(sessionId, { to, subject, body, threadId, inReplyTo }) {
  const client = getAuthedClient(sessionId);
  if (!client) throw new Error("not_connected");

  const gmail = google.gmail({ version: "v1", auth: client });

  // Build email message
  const emailLines = [
    `To: ${to}`,
    `Subject: ${subject}`,
    inReplyTo ? `In-Reply-To: ${inReplyTo}` : "",
    inReplyTo ? `References: ${inReplyTo}` : "",
    "Content-Type: text/plain; charset=utf-8",
    "",
    body,
  ].filter(Boolean);

  const email = emailLines.join("\r\n");
  const encodedEmail = Buffer.from(email).toString("base64url");

  const draft = await gmail.users.drafts.create({
    userId: "me",
    requestBody: {
      message: {
        raw: encodedEmail,
        threadId: threadId || undefined,
      },
    },
  });

  return {
    id: draft.data.id,
    message: draft.data.message,
  };
}

