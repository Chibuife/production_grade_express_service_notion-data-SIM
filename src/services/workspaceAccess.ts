import type { Pool } from "pg";

export async function ensureWorkspaceMember(
    db: Pool,
    workspaceId: string,
    userId: string
) {
    const result = await db.query(
        `SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
        [workspaceId, userId]
    );

    return result.rows.length > 0;
}
