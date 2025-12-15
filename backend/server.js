import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import chatRoutes from "./routes/chatRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import toolRouter from "./routes/toolRouter.js";
import evaluationRoutes from "./routes/evaluationRoutes.js";
import { ensureSessionId } from "./services/sessionStore.js";

dotenv.config();

const app = express();
app.use(
  cors({
    origin: true,
    credentials: true,
  }),
);
app.use(cookieParser());
app.use(express.json({ limit: '50mb' }));  // Increased for file uploads (base64 encoded)
app.use((req, res, next) => {
  ensureSessionId(req, res);
  next();
});

const PORT = process.env.PORT || 4000;

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "chat-backend" });
});

app.use("/api/chat", chatRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/tools", toolRouter);
app.use("/api/evaluation", evaluationRoutes);

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});
