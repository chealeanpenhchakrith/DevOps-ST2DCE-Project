import booksController from "./controller/books.controller";
import express from "express";
import pinoHttp from "pino-http";
import { logger } from "./logger";
import { Request, Response } from "express";
import { pool } from "./db";

const app = express();

const port = process.env.PORT;

app.use(express.json());

app.use(pinoHttp({ logger }));

app.get("/health", async (_req: Request, res: Response) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ok", database: "connected" });
  } catch (error) {
    logger.error({ err: error }, "Health check failed");
    res.status(503).json({ status: "error", database: "disconnected" });
  }
});

app.use("/books", booksController);

app.listen(port, () => {
  console.log(`Server is running on http://localhost:${port}`);
  logger.info({ port }, "API server started");
});
