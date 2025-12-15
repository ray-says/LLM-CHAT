import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
  throw new Error("GEMINI_API_KEY is not set in environment");
}

// Singleton client to reuse connection/config.
const aiClient = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

export function getClient() {
  return aiClient;
}

