import { streamChatResponse } from "../services/chatService.js";

/**
 * SSE endpoint: streams Gemini responses in text chunks.
 * Request: GET /api/chat/stream?message=hello
 */
export async function chatStream(req, res) {
  const message = req.query.message;
  if (!message) {
    return res.status(400).json({ error: "message is required" });
  }

  // Trace incoming user message.
  console.log("[chat] incoming:", message);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  try {
    for await (const chunk of streamChatResponse(message)) {
      console.log("[chat] chunk -> frontend:", chunk.length, "chars");
      res.write(`data: ${JSON.stringify({ text: chunk })}\n\n`);
    }
    console.log("[chat] stream done");
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    console.error("chatStream error:", err);
    res.write(`data: ${JSON.stringify({ error: "stream failed" })}\n\n`);
    res.end();
  }
}

