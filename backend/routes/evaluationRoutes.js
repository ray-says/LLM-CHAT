import { Router } from "express";
import {
  loadTestCases,
  runEvaluation,
  setLastResults,
  getLastResults,
} from "../services/evaluationService.js";

const router = Router();

// Get all test cases
router.get("/cases", (req, res) => {
  try {
    const cases = loadTestCases();
    res.json({ cases, total: cases.length });
  } catch (err) {
    console.error("[evaluation] load error:", err);
    res.status(500).json({ error: "Failed to load test cases" });
  }
});

// Run full evaluation
router.post("/run", async (req, res) => {
  try {
    console.log("[evaluation] Starting evaluation run...");
    const results = await runEvaluation();
    setLastResults(results);
    console.log("[evaluation] Complete:", results.metrics);
    res.json(results);
  } catch (err) {
    console.error("[evaluation] run error:", err);
    res.status(500).json({ error: "Evaluation failed", message: err.message });
  }
});

// Get last evaluation results
router.get("/results", (req, res) => {
  const results = getLastResults();
  if (!results) {
    return res.status(404).json({ error: "No evaluation results yet" });
  }
  res.json(results);
});

export default router;

