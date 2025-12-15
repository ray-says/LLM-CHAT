import { Router } from "express";
import { allScopes, createOAuthClient } from "../config/googleOAuth.js";
import { ensureSessionId, setTokens, hasTokens, getConnectedTools } from "../services/sessionStore.js";

const router = Router();

// Determine which tools are available based on granted scopes
function detectConnectedTools(scopes) {
  const tools = [];
  if (scopes?.includes("calendar")) tools.push("calendar");
  if (scopes?.includes("gmail")) tools.push("gmail");
  return tools;
}

router.get("/google", (req, res) => {
  const sid = ensureSessionId(req, res);
  const oAuth2Client = createOAuthClient();
  const authUrl = oAuth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: allScopes,
    state: sid,
  });
  return res.redirect(authUrl);
});

router.get("/google/callback", async (req, res) => {
  const { code, state } = req.query;
  const sid = state || ensureSessionId(req, res);
  if (!code) {
    return res.status(400).send("Missing code");
  }
  try {
    const oAuth2Client = createOAuthClient();
    const { tokens } = await oAuth2Client.getToken(code);
    
    // Detect which tools are available from the scope
    const scopeStr = tokens.scope || "";
    const connectedTools = [];
    if (scopeStr.includes("calendar")) connectedTools.push("calendar");
    if (scopeStr.includes("gmail")) connectedTools.push("gmail");
    
    setTokens(sid, tokens, connectedTools);
    console.log("[auth/callback] Connected tools:", connectedTools);
    
    return res.send(
      `<html><body><script>window.close();</script><p>Connected! You can close this window.</p></body></html>`,
    );
  } catch (err) {
    console.error("OAuth callback error:", err);
    return res.status(500).send("Auth failed");
  }
});

router.get("/status", (req, res) => {
  const sid = ensureSessionId(req, res);
  const connected = hasTokens(sid);
  const tools = getConnectedTools(sid);
  console.log("[auth/status] sid:", sid, "connected:", connected, "tools:", tools);
  res.json({ connected, tools });
});

export default router;

