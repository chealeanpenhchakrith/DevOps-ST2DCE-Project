import { describe, it, expect } from "vitest";
import { pool } from "./db";

describe("database pool", () => {
  it("handles errors emitted by idle clients instead of crashing", () => {
    expect(pool.listenerCount("error")).toBeGreaterThan(0);
    expect(() =>
      pool.emit("error", new Error("terminating connection")),
    ).not.toThrow();
  });
});
