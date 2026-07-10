import { Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";
import { dbPool } from "../config/db.js";
import { getPool } from "../config/poolManager.js";


export async function createUser(req: Request, res: Response) {
    const { email, name,  } = req.body;

    if (!email || !name) {
        return res.status(400).json({ error: "Missing required fields: email and name." });
    }

  

    const userId = uuidv4();
    const client =await getPool("router_db").connect();

    try {
        await client.query("BEGIN");

        const userResult = await client.query(
            `INSERT INTO users (id, email, name) VALUES ($1, $2, $3)
       RETURNING id, email, name`,
            [userId, email, name]
        );

        await client.query("COMMIT");

        res.status(201).json({
            user: userResult.rows[0],
        });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => { });

        const pgError = error as { code?: string; detail?: string };
        if (pgError.code === "23505") {
            if (pgError.detail?.includes("email")) {
                return res.status(409).json({ error: "Email already exists." });
            }
            if (pgError.detail?.includes("slug")) {
                return res.status(409).json({ error: "Workspace slug already exists." });
            }
        }

        console.error("createUser error:", error);
        res.status(500).json({ error: "Unable to create user and workspace." });
    } finally {
        client.release();
    }
}
