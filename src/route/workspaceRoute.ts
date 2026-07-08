
import express from "express";
import { Request, Response } from "express";
import { dbPool } from "../config/db.js";
import { createWorkspace, getPage, addUsersToWorkspace } from "../controller/workspaceController.js";

export const workspaceRouter = express.Router();

workspaceRouter.post("/", createWorkspace);
workspaceRouter.post("/add_members", addUsersToWorkspace);

workspaceRouter.get("/:workspaceId/pages/:pageId", getPage);

workspaceRouter.get("/", async (_req: Request, res: Response) => {
    try {
        const result = await dbPool.query("SELECT * FROM workspaces");
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).send("Server Error");
    }
});
