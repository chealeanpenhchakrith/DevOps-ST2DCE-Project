import {
  Registry,
  collectDefaultMetrics,
  Counter,
  Histogram,
} from "prom-client";

// Create a dedicated Prometheus registry
export const register = new Registry();

// Automatically collect default Node.js metrics (CPU, memory, event loop...)
collectDefaultMetrics({ register });

// Counter: total number of HTTP requests (Rate & Errors)
export const httpRequestsTotal = new Counter({
  name: "http_requests_total",
  help: "Total number of HTTP requests",
  labelNames: ["method", "route", "status_code"],
  registers: [register],
});

// Histogram: duration of HTTP requests in seconds (Duration / Latency)
export const httpRequestDurationSeconds = new Histogram({
  name: "http_request_duration_seconds",
  help: "Duration of HTTP requests in seconds",
  labelNames: ["method", "route", "status_code"],
  buckets: [0.005, 0.01, 0.05, 0.1, 0.3, 0.5, 1, 2],
  registers: [register],
});
