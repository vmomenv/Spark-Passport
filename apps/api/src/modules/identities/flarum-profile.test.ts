import { describe, expect, it } from "vitest";

import { InvalidFlarumProfileError, normalizeFlarumProfile } from "./flarum-profile.js";

describe("normalizeFlarumProfile", () => {
  it("trims identifiers and lowercases the email", () => {
    const profile = normalizeFlarumProfile({
      externalId: " 1024 ",
      username: " Spark_User ",
      displayName: " Spark User ",
      email: " User@Example.COM ",
      emailVerified: true,
      avatarUrl: null,
      status: "active",
    });

    expect(profile).toEqual({
      externalId: "1024",
      username: "Spark_User",
      displayName: "Spark User",
      email: "user@example.com",
      emailVerified: true,
      avatarUrl: null,
      status: "active",
    });
  });

  it("falls back to the username when display name is missing", () => {
    const profile = normalizeFlarumProfile({
      externalId: "7",
      username: "alice",
      displayName: "   ",
      email: "alice@example.com",
      emailVerified: false,
      avatarUrl: undefined,
      status: "active",
    });

    expect(profile.displayName).toBe("alice");
    expect(profile.avatarUrl).toBeNull();
  });

  it("rejects an invalid email address", () => {
    expect(() =>
      normalizeFlarumProfile({
        externalId: "7",
        username: "alice",
        email: "not-an-email",
        emailVerified: true,
        status: "active",
      }),
    ).toThrow(InvalidFlarumProfileError);
  });

  it("rejects an empty username", () => {
    expect(() =>
      normalizeFlarumProfile({
        externalId: "7",
        username: "   ",
        email: "alice@example.com",
        emailVerified: true,
        status: "active",
      }),
    ).toThrow(InvalidFlarumProfileError);
  });

  it("rejects a non numeric Flarum user id", () => {
    expect(() =>
      normalizeFlarumProfile({
        externalId: "user-7",
        username: "alice",
        email: "alice@example.com",
        emailVerified: true,
        status: "active",
      }),
    ).toThrow(InvalidFlarumProfileError);
  });

  it("rejects an unknown account status", () => {
    expect(() =>
      normalizeFlarumProfile({
        externalId: "7",
        username: "alice",
        email: "alice@example.com",
        emailVerified: true,
        status: "banned",
      }),
    ).toThrow(InvalidFlarumProfileError);
  });
});
