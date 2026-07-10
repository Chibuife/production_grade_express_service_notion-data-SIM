import express, { Request, Response } from "express";
import { dbPool } from "../config/db.js";
import { createUser } from "../controller/userController.js";
import { getPool } from "../config/poolManager.js";

export const userRouter = express.Router();

userRouter.post("/", createUser);

userRouter.get("/", async (_req: Request, res: Response) => {
    try {
        const client = await getPool("router_db").connect();

        const result = await client.query("SELECT * FROM users");
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).send("Server Error");
    }
});