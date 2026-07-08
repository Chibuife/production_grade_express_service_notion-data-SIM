import express from "express";
import { createPage, getPageById, listPages } from "../controller/pageController.js";

export const pageRouter = express.Router();

pageRouter.post("/", createPage);
pageRouter.get("/:workspaceId", listPages);
pageRouter.get("/:workspaceId/:pageId", getPageById);
