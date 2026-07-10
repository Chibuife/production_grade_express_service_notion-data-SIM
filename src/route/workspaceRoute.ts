
import express from "express";
import { Request, Response } from "express";
import { dbPool } from "../config/db.js";
import { createWorkspace, getPage, addUsersToWorkspace } from "../controller/workspaceController.js";
import { getPool } from "../config/poolManager.js";

export const workspaceRouter = express.Router();

workspaceRouter.post("/", createWorkspace);
workspaceRouter.post("/add_members", addUsersToWorkspace);

workspaceRouter.get("/:workspaceId/pages/:pageId", getPage);

workspaceRouter.get("/", async (_req: Request, res: Response) => {
    const client = await getPool("router_db").connect();

    try {
        const result = await client.query(`
            SELECT *
            FROM workspaces
            ORDER BY created_at DESC
        `);

        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({
            error: "Server Error"
        });
    } finally {
        client.release();
    }
});
