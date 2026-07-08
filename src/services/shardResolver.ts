import { routerPool } from "../config/router.js";
import { shardPools } from "../config/shards.js";

export async function getShard(workspaceId: string) {
  const result = await routerPool.query(
    `SELECT shard_name
     FROM workspace_shards
     WHERE workspace_id = $1`,
    [workspaceId]
  );

  if (result.rowCount === 0) {
    throw new Error("Workspace not found");
  }

  const shard = result.rows[0].shard_name as keyof typeof shardPools;

  return shardPools[shard];
}