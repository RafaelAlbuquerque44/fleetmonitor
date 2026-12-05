import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { databaseConnectionOptions } from "./connection-options";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const configuredPoolMax = Number(process.env.DATABASE_POOL_MAX ?? 10);
if (!Number.isSafeInteger(configuredPoolMax) || configuredPoolMax < 1) {
  throw new Error("DATABASE_POOL_MAX must be a positive integer");
}

const client = postgres(databaseUrl, {
  ...databaseConnectionOptions(),
  max: configuredPoolMax,
  connect_timeout: Number(process.env.DATABASE_CONNECT_TIMEOUT ?? 2),
});

export const db = drizzle(client, { schema });

let lastDbFailureTime = 0;
const DB_RETRY_COOLDOWN_MS = 10_000;

export function isDbAvailable(): boolean {
  if (lastDbFailureTime > 0 && Date.now() - lastDbFailureTime < DB_RETRY_COOLDOWN_MS) {
    return false;
  }
  return true;
}

export function recordDbFailure() {
  lastDbFailureTime = Date.now();
}

export function recordDbSuccess() {
  lastDbFailureTime = 0;
}
