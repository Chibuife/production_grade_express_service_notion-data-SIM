import express from "express";
import { createBlock, listBlocks, updateBlock } from "../controller/blockController.js";

export const blockRouter = express.Router();

blockRouter.post("/", createBlock);
blockRouter.get("/:workspaceId/:pageId", listBlocks);
blockRouter.put("/:workspaceId/:pageId/:blockId", updateBlock);
