import "dotenv/config";
import booksController from "./controller/books.controller";
import express from "express";
import pinoHttp from "pino-http";
import { logger } from "./logger";
import { Request, Response, NextFunction } from "express";
import { pool } from "./db";
import {
  register,
  httpRequestsTotal,
  httpRequestDurationSeconds,
} from "./metrics";

const app = express();

const port = process.env.PORT || 3000;

app.use(express.json());

app.use(pinoHttp({ logger }));

app.use((req: Request, res: Response, next: NextFunction) => {
  const endTimer = httpRequestDurationSeconds.startTimer();

  res.on("finish", () => {
    const route = req.route ? `${req.baseUrl}${req.route.path}` : req.path;
    const labels = {
      method: req.method,
      route,
      status_code: String(res.statusCode),
    };

    httpRequestsTotal.inc(labels);
    endTimer(labels);
  });

  next();
});

app.get("/health", async (_req: Request, res: Response) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ok", database: "connected" });
  } catch (error) {
    logger.error({ err: error }, "Health check failed");
    res.status(503).json({ status: "error", database: "disconnected" });
  }
});

app.get("/metrics", async (_req: Request, res: Response) => {
  res.set("Content-Type", register.contentType);
  res.end(await register.metrics());
});

app.use("/books", booksController);

app.listen(port, () => {
  console.log(`Server is running on http://localhost:${port}`);
  logger.info({ port }, "API server started");
});
