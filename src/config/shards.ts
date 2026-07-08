import { Pool } from "pg";

export const shardPools = {
  shard_1: new Pool({
    host: process.env.SHARD1_DB_HOST,
    port: Number(process.env.SHARD1_DB_PORT),
    user: process.env.SHARD1_DB_USER,
    password: process.env.SHARD1_DB_PASSWORD,
    database: process.env.SHARD1_DB_NAME,
  }),

  shard_2: new Pool({
    host: process.env.SHARD2_DB_HOST,
    port: Number(process.env.SHARD2_DB_PORT),
    user: process.env.SHARD2_DB_USER,
    password: process.env.SHARD2_DB_PASSWORD,
    database: process.env.SHARD2_DB_NAME,
  }),
};