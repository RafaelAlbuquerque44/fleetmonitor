import { describe, expect, test } from "bun:test";
import { canWriteToFleet } from "./middleware/auth";
import { databaseConnectionOptions } from "./db/connection-options";

process.env.DATABASE_URL =
  "postgres://fleetmonitor:fleetmonitor@localhost:5432/fleetmonitor_test";
process.env.CORS_ORIGINS = "http://localhost:5173,https://fleetmonitor.test";

const { default: app } = await import("./app");
const { default: vercelApp } = await import("./vercel");

describe("API", () => {
  test("configures verified TLS and disables prepared statements for the pooler", () => {
    expect(databaseConnectionOptions({
      DATABASE_SSL_CA: "test certificate",
      DATABASE_PREPARE: "false",
    })).toEqual({
      ssl: { ca: "test certificate", rejectUnauthorized: true },
      prepare: false,
    });
    expect(() => databaseConnectionOptions({ DATABASE_PREPARE: "no" })).toThrow();
    expect(() => databaseConnectionOptions({ DATABASE_SSL_CA: " " })).toThrow();
  });

  test("read-only demo users cannot change fleet data", () => {
    expect(canWriteToFleet({ readOnly: true })).toBe(false);
    expect(canWriteToFleet({ readOnly: false })).toBe(true);
  });

  test("health endpoint reports the service status", async () => {
    const response = await app.fetch(new Request("http://localhost/health"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, service: "api" });
    expect(response.headers.get("X-Request-ID")).toBeString();
  });

  test("Vercel routes preserve the API prefix without exposing unprefixed routes", async () => {
    const health = await vercelApp.fetch(new Request("http://localhost/api/health"));
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, service: "api" });

    const protectedRoute = await vercelApp.fetch(new Request("http://localhost/api/vehicles"));
    expect(protectedRoute.status).toBe(401);

    const unprefixed = await vercelApp.fetch(new Request("http://localhost/health"));
    expect(unprefixed.status).toBe(404);
  });

  test("allows credentialed PUT preflight from configured origins", async () => {
    const response = await app.fetch(
      new Request("http://localhost/vehicles/1", {
        method: "OPTIONS",
        headers: {
          Origin: "https://fleetmonitor.test",
          "Access-Control-Request-Method": "PUT",
          "Access-Control-Request-Headers": "content-type",
        },
      }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://fleetmonitor.test",
    );
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("PUT");
  });

  test("does not grant CORS access to unconfigured origins", async () => {
    const response = await app.fetch(
      new Request("http://localhost/vehicles", {
        method: "OPTIONS",
        headers: {
          Origin: "https://untrusted.test",
          "Access-Control-Request-Method": "GET",
        },
      }),
    );

    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  test("requires authentication before accessing vehicle routes", async () => {
    const requests = [
      new Request("http://localhost/vehicles"),
      new Request("http://localhost/vehicles/summary"),
      new Request("http://localhost/vehicles/1"),
      new Request("http://localhost/vehicles", { method: "POST" }),
      new Request("http://localhost/vehicles/1", { method: "PUT" }),
      new Request("http://localhost/vehicles/1", { method: "DELETE" }),
      new Request("http://localhost/exports/vehicles"),
      new Request("http://localhost/fuel-records"),
      new Request("http://localhost/maintenance-records"),
      new Request("http://localhost/maintenance-preventive"),
      new Request("http://localhost/maintenance-preventive/plans", { method: "POST" }),
      new Request("http://localhost/maintenance-preventive/readings", { method: "POST" }),
      new Request("http://localhost/maintenance-preventive/services", { method: "POST" }),
      new Request("http://localhost/tires"),
      new Request("http://localhost/ai/sessions"),
      new Request("http://localhost/ai/sessions", { method: "POST" }),
      new Request("http://localhost/ai/sessions/1"),
      new Request("http://localhost/ai/sessions/1", { method: "DELETE" }),
      new Request("http://localhost/ai/sessions/1/messages", { method: "POST" }),
    ];

    for (const request of requests) {
      const response = await app.fetch(request);

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Autenticação necessária." });
    }
  });

  test("does not expose removed operations endpoints", async () => {
    for (const path of ["/maintenance", "/costs", "/preventive/plans", "/preventive/alerts"]) {
      const response = await app.fetch(new Request(`http://localhost${path}`));
      expect(response.status).toBe(404);
    }
  });

  test("requires authentication before accessing driver routes", async () => {
    const requests = [
      new Request("http://localhost/drivers"),
      new Request("http://localhost/drivers/alerts"),
      new Request("http://localhost/fuel-records"),
      new Request("http://localhost/fuel-records", { method: "POST" }),
      new Request("http://localhost/maintenance-records", { method: "POST" }),
      new Request("http://localhost/maintenance-records/1", { method: "PUT" }),
      new Request("http://localhost/tires"),
      new Request("http://localhost/tires", { method: "POST" }),
      new Request("http://localhost/tires/1/events", { method: "POST" }),
      new Request("http://localhost/ai/sessions"),
      new Request("http://localhost/drivers/1"),
      new Request("http://localhost/drivers", { method: "POST" }),
      new Request("http://localhost/drivers/1", { method: "PUT" }),
      new Request("http://localhost/drivers/1", { method: "DELETE" }),
    ];

    for (const request of requests) {
      const response = await app.fetch(request);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Autenticação necessária." });
    }
  });

  test("rejects malformed and invalid login payloads without database access", async () => {
    const malformed = await app.fetch(
      new Request("http://localhost/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
      }),
    );
    expect(malformed.status).toBe(400);

    const invalid = await app.fetch(
      new Request("http://localhost/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "invalid", password: "" }),
      }),
    );
    expect(invalid.status).toBe(400);
  });

  test("accepts contact requests without requiring a session and validates their payload", async () => {
    const response = await app.fetch(
      new Request("http://localhost/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "", email: "invalid", message: "" }),
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toHaveProperty("error");
  });
});
