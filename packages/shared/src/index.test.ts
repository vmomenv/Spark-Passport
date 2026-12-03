import { describe, expect, it } from "vitest";

import { SESSION_TTL_SECONDS, SUPPORTED_SCOPES, TOKEN_TTL_SECONDS } from "./index.js";

describe("shared protocol constants", () => {
  it("only enables the first-release scopes", () => {
    expect(SUPPORTED_SCOPES).toEqual(["openid", "profile", "email"]);
  });

  it("keeps token lifetimes aligned with AGENTS.md", () => {
    expect(TOKEN_TTL_SECONDS.accessToken).toBe(900);
    expect(TOKEN_TTL_SECONDS.authorizationCode).toBe(60);
    expect(TOKEN_TTL_SECONDS.refreshToken).toBe(2_592_000);
  });

  it("keeps session lifetimes aligned with AGENTS.md", () => {
    expect(SESSION_TTL_SECONDS.idle).toBe(604_800);
    expect(SESSION_TTL_SECONDS.absolute).toBe(2_592_000);
  });
});
