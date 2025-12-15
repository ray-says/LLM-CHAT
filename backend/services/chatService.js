import { getClient } from "../config/gemini.js";

/**
 * Stream text chunks from Gemini for a given user message.
 * Returns an async generator yielding text chunks.
 */
export async function* streamChatResponse(message) {
  const ai = getClient();
  const response = await ai.models.generateContentStream({
    model: "gemini-2.5-flash",
    contents: message,
  });

  for await (const chunk of response) {
    const text = chunk?.text;
    if (text) {
      yield text;
    }
  }
}

