import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

function shouldUseSsl(connectionString: string): boolean {
  try {
    const url = new URL(connectionString);
    const sslMode = url.searchParams.get("sslmode");
    if (sslMode) {
      return sslMode !== "disable";
    }
    return !["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}

const connectionString = process.env.DATABASE_URL;

export const pool = new Pool({
  connectionString,
  // Managed providers (Render, Railway, Neon) require TLS for remote connections.
  ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : undefined,
  keepAlive: true,
});

// Idle database connections can be closed by the provider. Without this handler
// the pool emits an unhandled "error" event and the whole process exits.
pool.on("error", (error) => {
  console.error("PostgreSQL pool error (connection dropped, pool will reconnect):", error.message);
});

export const db = drizzle(pool, { schema });

export * from "./schema";
