import { Request, Response } from "express";
import { getShard } from "../services/shardResolver.js";
import { ensureWorkspaceMember } from "../services/workspaceAccess.js";
import { getPool } from "../config/poolManager.js";

export async function createBlock(req: Request, res: Response) {
    const { workspaceId, pageId,parent_block_id, content, authorId, type } = req.body;
    if (!workspaceId || !pageId || !authorId) {
        return res.status(400).json({ error: "Missing required fields: workspaceId, pageId, and authorId." });
    }

    const db = await getShard(workspaceId as string);
    const routerClient = await getPool("router_db").connect();

    try {
        const isMember = await ensureWorkspaceMember(routerClient, workspaceId as string, authorId as string);

        if (!isMember) {
            return res.status(403).json({ error: "User is not a member of the workspace." });
        }

        const { rows } = await db.query(
            `SELECT COALESCE(MAX(position), 0) AS max_position
             FROM blocks
             WHERE page_id = $1
               AND parent_block_id IS NULL`,
            [pageId]
        );

        const position = Number(rows[0].max_position) + 1000;

        const result = await db.query(
            `INSERT INTO blocks (
                workspace_id,
                page_id,
                parent_block_id,
                content,
                created_by,
                type,
                position
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING id, workspace_id, parent_block_id,page_id, content, created_by, type, position, created_at, updated_at`,
            [workspaceId, pageId, parent_block_id, content ?? {}, authorId, type ?? "paragraph", position]
        );

        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error("createBlock error:", error);
        res.status(500).json({ error: "Unable to create block." });
    }
}

export async function listBlocks(req: Request, res: Response) {
    const { workspaceId, pageId } = req.params;

    if (!workspaceId || !pageId) {
        return res.status(400).json({ error: "workspaceId and pageId are required." });
    }

    try {
        const db = await getShard(workspaceId as string);
        const result = await db.query(
            `SELECT id, workspace_id, page_id,parent_block_id, content, created_by, type, position, created_at, updated_at
             FROM blocks
             WHERE workspace_id = $1 AND page_id = $2
             ORDER BY position ASC`,
            [workspaceId, pageId]
        );

        res.json(result.rows);
    } catch (error) {
        console.error("listBlocks error:", error);
        res.status(500).json({ error: "Unable to list blocks." });
    }
}

export async function updateBlock(req: Request, res: Response) {
    const { workspaceId, pageId, blockId } = req.params;
    const { content, authorId, type, position } = req.body;

    if (!workspaceId || !pageId || !blockId || !authorId) {
        return res.status(400).json({ error: "workspaceId, pageId, blockId, and authorId are required." });
    }

    try {
        const db = await getShard(workspaceId as string);
        const routerClient = await getPool("router_db").connect();
        const isMember = await ensureWorkspaceMember(routerClient, workspaceId as string, authorId as string);

        if (!isMember) {
            return res.status(403).json({ error: "User is not a member of the workspace." });
        }

        const result = await db.query(
            `UPDATE blocks
             SET content = COALESCE($1, content),
                 type = COALESCE($2, type),
                 position = COALESCE($3, position),
                 updated_at = NOW()
             WHERE id = $4 AND page_id = $5 AND workspace_id = $6
             RETURNING id, workspace_id, page_id, parent_block_id, content, created_by, type, position, created_at, updated_at`,
            [content ?? null, type ?? null, position ?? null, blockId, pageId, workspaceId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: "Block not found." });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error("updateBlock error:", error);
        res.status(500).json({ error: "Unable to update block." });
    }
}