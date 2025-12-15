import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { getClient } from "../config/gemini.js";
import { getRouterPrompt } from "../prompts/routerPrompt.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_CASES_PATH = path.join(__dirname, "../data/testCases.json");

// Load test cases from JSON
export function loadTestCases() {
  const raw = fs.readFileSync(TEST_CASES_PATH, "utf-8");
  return JSON.parse(raw).testCases;
}

// Run single test case through router (without API calls)
async function evaluateSingleCase(testCase, connectedTools) {
  const ai = getClient();
  
  // For document test cases, simulate that a document is uploaded
  const documentInfo = testCase.category === "document" 
    ? { name: "test-document.pdf", mimeType: "application/pdf" }
    : null;
  
  const systemPrompt = getRouterPrompt("America/Denver", connectedTools, documentInfo);
  const prompt = `${systemPrompt}\n\nUser message: "${testCase.input}"`;

  const startTime = Date.now();
  
  try {
    const resp = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
    });

    const text = resp.text ?? "";
    const latency = Date.now() - startTime;

    // Parse JSON response
    const jsonStart = text.indexOf("{");
    const jsonEnd = text.lastIndexOf("}");
    if (jsonStart === -1 || jsonEnd === -1) {
      return {
        ...testCase,
        actualTool: "parse_error",
        actualIntent: "unknown",
        passed: false,
        latency,
        rawResponse: text.slice(0, 200),
      };
    }

    const parsed = JSON.parse(text.slice(jsonStart, jsonEnd + 1));
    const actualTool = parsed.tool || "unknown";
    const actualIntent = parsed.intent || "unknown";

    // Check if tool matches
    const toolMatch = actualTool === testCase.expectedTool;
    // Intent match is secondary - we primarily care about tool routing
    const intentMatch = actualIntent === testCase.expectedIntent || 
                        actualIntent.includes(testCase.expectedIntent) ||
                        testCase.expectedIntent.includes(actualIntent);

    return {
      ...testCase,
      actualTool,
      actualIntent,
      passed: toolMatch,
      intentPassed: intentMatch,
      latency,
      confidence: parsed.confidence,
    };
  } catch (err) {
    return {
      ...testCase,
      actualTool: "error",
      actualIntent: "error",
      passed: false,
      latency: Date.now() - startTime,
      error: err.message,
    };
  }
}

// Run all test cases
export async function runEvaluation() {
  const testCases = loadTestCases();
  
  const results = [];
  const startTime = Date.now();

  console.log(`[evaluation] Running ${testCases.length} test cases...`);

  for (const testCase of testCases) {
    console.log(`[evaluation] Testing: ${testCase.id}`);
    
    // For document tests, include "document" in connected tools
    const connectedTools = testCase.category === "document"
      ? ["calendar", "gmail", "document"]
      : ["calendar", "gmail"];
    
    const result = await evaluateSingleCase(testCase, connectedTools);
    results.push(result);
    // Small delay to avoid rate limiting
    await new Promise((r) => setTimeout(r, 200));
  }

  const totalTime = Date.now() - startTime;

  // Calculate metrics
  const metrics = calculateMetrics(results, totalTime);

  return { results, metrics, timestamp: new Date().toISOString() };
}

// Calculate evaluation metrics
function calculateMetrics(results, totalTime) {
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;

  // Category breakdown
  const categories = {};
  for (const r of results) {
    if (!categories[r.category]) {
      categories[r.category] = { total: 0, passed: 0 };
    }
    categories[r.category].total++;
    if (r.passed) categories[r.category].passed++;
  }

  // Calculate accuracy per category
  const categoryAccuracy = {};
  for (const [cat, data] of Object.entries(categories)) {
    categoryAccuracy[cat] = {
      accuracy: Math.round((data.passed / data.total) * 100),
      passed: data.passed,
      total: data.total,
    };
  }

  // Average latency
  const avgLatency = Math.round(
    results.reduce((sum, r) => sum + (r.latency || 0), 0) / total
  );

  return {
    overallAccuracy: Math.round((passed / total) * 100),
    totalTests: total,
    passed,
    failed: total - passed,
    categoryAccuracy,
    avgLatency,
    totalTime,
  };
}

// Store last results in memory
let lastEvaluationResults = null;

export function setLastResults(results) {
  lastEvaluationResults = results;
}

export function getLastResults() {
  return lastEvaluationResults;
}

