import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "./app.js";

describe("HTTP application", () => {
  const app = createApp();

  it("serves the health endpoint", async () => {
    const response = await request(app).get("/api/health");

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: "ok",
      service: "spark-pass-api",
    });
    expect(typeof response.body.timestamp).toBe("string");
  });

  it("returns a JSON 404 for unknown routes", async () => {
    const response = await request(app).get("/api/does-not-exist");

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ error: "not_found" });
  });

  it("does not expose the Express fingerprint", async () => {
    const response = await request(app).get("/api/health");

    expect(response.headers["x-powered-by"]).toBeUndefined();
  });
});
