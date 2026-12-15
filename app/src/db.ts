import dotenv from "dotenv";
import path from "path";
import { Pool } from "pg";
import { logger } from "./logger";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// An idle client can lose its connection (database restart, network issue).
// Without this listener the pool emits an unhandled 'error' event and the
// whole process crashes. The broken client is discarded by the pool and
// /health reports the database as disconnected until it is back.
pool.on("error", (err) => {
  logger.error({ err }, "Unexpected error on idle PostgreSQL client");
});
