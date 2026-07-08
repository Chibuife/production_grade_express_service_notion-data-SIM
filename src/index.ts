import express from "express";
import dotenv from "dotenv";
import { userRouter } from "./route/userRoute.js";
import { workspaceRouter } from "./route/workspaceRoute.js";
import { pageRouter } from "./route/pageRoute.js";
import { blockRouter } from "./route/blockRoute.js";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT ?? 5000);

app.use(express.json());
app.use("/users", userRouter);
app.use("/workspaces", workspaceRouter);
app.use("/pages", pageRouter);
app.use("/blocks", blockRouter);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
