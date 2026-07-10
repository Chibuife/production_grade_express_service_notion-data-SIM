import { Request, Response } from "express";
import { getShard } from "../services/shardResolver.js";
import { ensureWorkspaceMember } from "../services/workspaceAccess.js";
import { getPool } from "../config/poolManager.js";
import { Pool } from "pg";

export async function createPage(req: Request, res: Response) {
    const { workspaceId, title, parent_page_id, authorId } = req.body;
    if (!workspaceId || !title || !authorId) {
        return res.status(400).json({ error: "Missing required fields: workspaceId, title, and authorId." });
    }

    const db = await getShard(workspaceId as string);
    const routerClient = await getPool("router_db").connect();

    try {
        const isMember = await ensureWorkspaceMember(routerClient, workspaceId as string, authorId as string);

        if (!isMember) {
            return res.status(403).json({ error: "User is not a member of the workspace." });
        }

        const result = await db.query(
            `INSERT INTO pages (workspace_id,parent_page_id, title, created_by)
             VALUES ($1, $2, $3, $4)
             RETURNING id, workspace_id, title, created_by, created_at, updated_at`,
            [workspaceId, parent_page_id, title, authorId]
        );
        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error("createPage error:", error);
        res.status(500).json({ error: "Unable to create page." });
    }
}

export async function listPages(req: Request, res: Response) {
    const { workspaceId } = req.params;

    if (!workspaceId) {
        return res.status(400).json({ error: "workspaceId is required." });
    }

    try {
        const db = await getShard(workspaceId as string);
        const result = await db.query(
            `SELECT id, workspace_id, title, created_by, created_at, updated_at
             FROM pages
             WHERE workspace_id = $1
             ORDER BY created_at DESC`,
            [workspaceId]
        );

        res.json(result.rows);
    } catch (error) {
        console.error("listPages error:", error);
        res.status(500).json({ error: "Unable to list pages." });
    }
}

export async function getPageById(req: Request, res: Response) {
    const { workspaceId, pageId } = req.params;

    if (!workspaceId || !pageId) {
        return res.status(400).json({ error: "workspaceId and pageId are required." });
    }

    try {
        const db = await getShard(workspaceId as string);
        const result = await db.query(
            `SELECT id, workspace_id, title, created_by, created_at, updated_at
             FROM pages
             WHERE id = $1 AND workspace_id = $2`,
            [pageId, workspaceId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: "Page not found." });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error("getPageById error:", error);
        res.status(500).json({ error: "Unable to fetch page." });
    }
}