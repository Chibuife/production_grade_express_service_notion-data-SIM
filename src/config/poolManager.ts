import { Pool } from "pg";
import dotenv from "dotenv";

dotenv.config();

const pools = new Map<string, Pool>();

export function getPool(database: string): Pool {
    if (!pools.has(database)) {
        pools.set(
            database,
            new Pool({
                host: process.env.PG_HOST,
                port: Number(process.env.PG_PORT),
                user: process.env.PG_USER,
                password: process.env.PG_PASSWORD,
                database, // This is the dynamic database name
            })
        );
    }
    return pools.get(database)!; // Ensure we return the pool
}