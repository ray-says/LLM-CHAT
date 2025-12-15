import { Router } from "express";
import { chatStream } from "../controller/chatController.js";

const router = Router();

router.get("/stream", chatStream);

export default router;

