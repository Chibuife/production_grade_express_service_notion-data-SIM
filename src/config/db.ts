import dotenv from "dotenv";
import { Pool } from "pg";

dotenv.config();


export const dbPool = new Pool({
    host: process.env.PG_HOST,
    port: Number(process.env.PG_PORT ?? 5432),
    user: process.env.PG_USER,
    password: process.env.PG_PASSWORD,
    database: process.env.PG_DATABASE,
});

export async function getDbClient() {
    return await dbPool.connect();
}
