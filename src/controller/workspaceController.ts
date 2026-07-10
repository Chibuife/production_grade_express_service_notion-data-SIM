import { dbPool } from "../config/db.js";
import { getShard } from "../services/shardResolver.js";
import { v4 as uuidv4 } from "uuid";
import { Request, Response } from "express";
import { getPool } from "../config/poolManager.js";


function createSlug(value: string) {
    return value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "")
        .slice(0, 100);
}
const MAX_WORKSPACES_PER_SHARD = 1; // Define your capacity threshold

export async function createWorkspace(req: Request, res: Response) {
    const { name, description, slug, owner_id, icon_url, banner_url } = req.body;
    if (!name || !owner_id) {
        return res.status(400).json({ error: "Missing required fields." });
    }

    const workspaceId = uuidv4();
    const workspaceSlug = slug ? slug.trim() : createSlug(name);

    const routerClient = await getPool("router_db").connect();

    try {
        await routerClient.query("SELECT pg_advisory_lock(12345)");
        const capacityCheck = await routerClient.query(`
            SELECT shard_name, COUNT(workspace_id) as count 
            FROM workspace_shards 
            GROUP BY shard_name 
            HAVING COUNT(workspace_id) < $1
            LIMIT 1
        `, [MAX_WORKSPACES_PER_SHARD]);

        let targetShard: string;
        let isNewShard = false;


        if ((capacityCheck?.rowCount ?? 0) > 0) {
            // Found an existing shard with room!
            targetShard = capacityCheck.rows[0].shard_name;
        } else {
            // All existing shards are full (or this is the first workspace ever). Scale up!
            targetShard = `shard_${uuidv4().replace(/-/g, "_")}`;
            isNewShard = true;

            // Provision the physical DB outside of any router transaction
            await createShard(targetShard);
        }

        // 2. Log metadata in router_db
        await routerClient.query("BEGIN");

        const workspaceResult = await routerClient.query(
            `INSERT INTO workspaces (id, name, description, slug, owner_id, icon_url, banner_url)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id, name, description, slug, owner_id, icon_url, banner_url`,
            [workspaceId, name, description ?? null, workspaceSlug, owner_id, icon_url ?? null, banner_url ?? null]
        );

        await routerClient.query(
            `INSERT INTO workspace_members (workspace_id, user_id, role)
             VALUES ($1, $2, $3)`,
            [workspaceId, owner_id, "owner"]
        );

        // Map this workspace to the chosen shard (whether old or new)
        await routerClient.query(
            `INSERT INTO workspace_shards (workspace_id, shard_name)
             VALUES ($1, $2)`,
            [workspaceId, targetShard]
        );

        await routerClient.query("COMMIT");

        return res.status(201).json({
            workspace: workspaceResult.rows[0],
            shard: targetShard,
            provisionedNewDatabase: isNewShard
        });

    } catch (error) {
        await routerClient.query("ROLLBACK").catch(() => { });
        console.error("createWorkspace error:", error);
        return res.status(500).json({ error: "Failed to create workspace." });
    } finally {
        routerClient.release();
    }
}

async function createShard(shardName: string): Promise<void> {
    // 1. Connect to the default management database
    const adminPool = getPool("postgres");
    const adminClient = await adminPool.connect();

    try {
        // NOTE: Database names cannot be parameterized via standard SQL bindings ($1)
        // We ensure safety here since shardName is derived strictly from a system generated UUID
        await adminClient.query(`CREATE DATABASE ${shardName}`);
        console.log(`Database ${shardName} successfully created.`);
    } finally {
        adminClient.release();
    }

    // 2. Connect directly to the newly born shard to seed its tables
    const shardPool = getPool(shardName);
    const shardClient = await shardPool.connect();

    console.log("Seeding schema for new shard:", shardName);
    try {
        await shardClient.query("BEGIN");

        // Build out the specific schema required for Notion's block architecture
        await shardClient.query(`
   CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS pages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    workspace_id UUID NOT NULL,

    title VARCHAR(255) NOT NULL,

    parent_page_id UUID REFERENCES pages(id),

    created_by UUID NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    workspace_id UUID NOT NULL,

    page_id UUID NOT NULL REFERENCES pages(id) ON DELETE CASCADE,

    parent_block_id UUID REFERENCES blocks(id) ON DELETE CASCADE,

    created_by UUID NOT NULL,

    type VARCHAR(50) NOT NULL,

    position NUMERIC(20,10) NOT NULL,

    content JSONB NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
        `);
        console.log(`Schema successfully deployed to ${shardName}.`);
        await shardClient.query("COMMIT");
    } catch (error) {
        await shardClient.query("ROLLBACK").catch(() => { });
        console.error(`Failed to seed schema for shard ${shardName}:`, error);
        throw error; // Propagate the error to the caller
    } finally {
        shardClient.release();
    }
}

// // Helper to destroy database if the meta-router transaction fails
// async function dropShard(shardName: string): Promise<void> {
//     const adminPool = getPool("postgres");
//     const adminClient = await adminPool.connect();
//     try {
//         await adminClient.query(`DROP DATABASE IF EXISTS ${shardName}`);
//         console.log(`Cleaned up/dropped database ${shardName} due to router registration failure.`);
//     } catch (err) {
//         console.error(`Failed to cleanup database ${shardName}:`, err);
//     } finally {
//         adminClient.release();
//     }
// }

export async function getPage(req: Request, res: Response) {
    const workspaceId = req.params.workspaceId;
    const pageId = req.params.pageId;

    const db = await getShard(workspaceId as string);

    const page = await db.query(
        `SELECT *
     FROM pages
     WHERE id = $1`,
        [pageId]
    );

    res.json(page.rows[0]);
}

// export async function createWorkspace(req: Request, res: Response) {
//     const { name, description, slug, owner_id, icon_url, banner_url } = req.body;
//     if (!name || !owner_id) {
//         return res.status(400).json({ error: "Missing required fields: name and owner_id." });
//     }
//     const workspaceSlug = slug ? slug.trim() : createSlug(name);
//     const client = await dbPool.connect();

//     try {

//         const workspaceResult = await client.query(
//             `INSERT INTO workspaces (name, description, slug, owner_id, icon_url, banner_url)
//        VALUES ($1, $2, $3, $4, $5, $6)
//        RETURNING id, name, description, slug, owner_id, icon_url, banner_url, is_archived, created_at, updated_at`,
//             [
//                 name,
//                 description ?? null,
//                 workspaceSlug || null,
//                 owner_id,
//                 icon_url ?? null,
//                 banner_url ?? null,
//             ]
//         );

//         const workspaceId = workspaceResult.rows[0].id;

//         await client.query(
//             `INSERT INTO workspace_members (workspace_id, user_id, role)
//        VALUES ($1, $2, $3)`,
//             [workspaceId, owner_id, "owner"]
//         );
//         await client.query("COMMIT");
//         res.status(201).json({
//             workspace: workspaceResult.rows[0],
//         });
//     } catch (error) {
//         await client.query("ROLLBACK").catch(() => { });
//         console.error("createWorkspace error:", error);
//         res.status(500).json({ error: "Unable to create workspace." });
//     }
// }

export async function addUsersToWorkspace(req: Request, res: Response) {
    const { userIds, workspaceId } = req.body;

    if (!workspaceId || !userIds || !Array.isArray(userIds)) {
        return res.status(400).json({ error: "Missing required fields: workspaceId and userIds (array)." });
    }

    const client = await dbPool.connect();

    try {
        await client.query("BEGIN");
        const insertPromises = userIds.map((userId: string) =>
            client.query(
                `INSERT INTO workspace_members (workspace_id, user_id, role)
         VALUES ($1, $2, $3)`,
                [workspaceId, userId, "member"]
            )
        );
        await Promise.all(insertPromises);
        await client.query("COMMIT");
        res.status(201).json({ message: "Users added to workspace successfully." });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => { });
        console.error("addUsersToWorkspace error:", error);
        res.status(500).json({ error: "Unable to add users to workspace." });
    } finally {
        client.release();
    }
}