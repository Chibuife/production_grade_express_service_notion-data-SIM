import { getPool } from "./poolManager.js";


export const shardPools = (db: string) => getPool(db);