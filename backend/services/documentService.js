/**
 * Document Service
 * Handles document analysis with Gemini's multimodal capabilities
 */

import { getClient } from "../config/gemini.js";
import { getDocument } from "./sessionStore.js";
import { buildDocumentPrompt } from "../prompts/documentPrompt.js";

/**
 * Analyze document with Gemini using inline data
 * @param {string} sessionId - Session ID
 * @param {string} userMessage - User's question
 * @param {Array} history - Conversation history
 * @returns {Promise<string>} - LLM response
 */
export async function analyzeDocument(sessionId, userMessage, history = []) {
  const doc = getDocument(sessionId);
  
  if (!doc) {
    return "No document is currently uploaded. Please upload a file first using the + button.";
  }
  
  console.log(`[document] analyzing: ${doc.name} (${doc.mimeType})`);
  
  const ai = getClient();
  const textPrompt = buildDocumentPrompt(userMessage, doc.name, doc.mimeType, history);
  
  try {
    // Build multimodal content array
    const contents = [
      {
        inlineData: {
          mimeType: doc.mimeType,
          data: doc.data, // base64 encoded
        },
      },
      {
        text: textPrompt,
      },
    ];
    
    console.log(`[document] sending to Gemini with ${doc.mimeType} inline data`);
    
    const resp = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: contents,
    });
    
    const responseText = resp.text ?? "";
    console.log(`[document] response length: ${responseText.length} chars`);
    
    return responseText || "I analyzed the document but couldn't generate a response. Please try rephrasing your question.";
    
  } catch (err) {
    console.error("[document] Gemini error:", err);
    
    // Handle specific errors
    if (err.message?.includes("INVALID_ARGUMENT")) {
      return "I had trouble processing this document. It might be corrupted or in an unsupported format.";
    }
    if (err.message?.includes("quota")) {
      return "I'm currently rate-limited. Please wait a moment and try again.";
    }
    
    throw err;
  }
}

/**
 * Get document info for display
 * @param {string} sessionId - Session ID
 * @returns {object|null} - Document metadata or null
 */
export function getDocumentInfo(sessionId) {
  const doc = getDocument(sessionId);
  if (!doc) return null;
  
  return {
    name: doc.name,
    mimeType: doc.mimeType,
    size: doc.size,
    uploadedAt: doc.uploadedAt,
  };
}

