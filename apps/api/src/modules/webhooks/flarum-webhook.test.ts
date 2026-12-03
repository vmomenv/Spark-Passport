import { describe, expect, it } from "vitest";

import {
  computeWebhookSignature,
  WebhookAuthError,
  verifyWebhookHeaders,
  verifyWebhookSignature,
  type FlarumWebhookPayload,
} from "./flarum-webhook.js";

const SECRET = "0123456789abcdef0123456789abcdef";
const TIMESTAMP = "1700000000";
const BODY = Buffer.from('{"identification":"alice","password":"correct horse"}', "utf8");

const payload: FlarumWebhookPayload = {
  event: "user.updated",
  event_id: "event-123",
  occurred_at: "2026-01-01T00:00:00+00:00",
  data: {
    user: {
      id: "1024",
      username: "alice",
      email: "alice@example.com",
      email_verified: true,
      avatar: null,
      status: "active",
    },
  },
};

describe("Flarum webhook signatures", () => {
  it("matches the PHP bridge webhook signature vector", () => {
    expect(computeWebhookSignature(SECRET, TIMESTAMP, BODY)).toBe(
      "eec876ab8dab803ef09b3cc9925c5a1c043482e78686dc4bc3d528c73412230b",
    );
  });

  it("accepts a valid signature", () => {
    const signature = computeWebhookSignature(SECRET, TIMESTAMP, BODY);

    expect(verifyWebhookSignature(SECRET, TIMESTAMP, BODY, signature)).toBe(true);
  });

  it("rejects a signature for different content", () => {
    const signature = computeWebhookSignature(SECRET, TIMESTAMP, Buffer.from("{}", "utf8"));

    expect(verifyWebhookSignature(SECRET, TIMESTAMP, BODY, signature)).toBe(false);
  });
});

describe("verifyWebhookHeaders", () => {
  const signature = computeWebhookSignature(SECRET, TIMESTAMP, BODY);

  function verify(overrides: Partial<Parameters<typeof verifyWebhookHeaders>[0]> = {}) {
    verifyWebhookHeaders({
      secret: SECRET,
      rawBody: BODY,
      timestamp: TIMESTAMP,
      signature,
      event: "user.updated",
      eventId: "event-123",
      payload,
      nowSeconds: Number(TIMESTAMP),
      ...overrides,
    });
  }

  it("accepts valid headers", () => {
    expect(() => verify()).not.toThrow();
  });

  it("rejects a stale timestamp", () => {
    expect(() => verify({ nowSeconds: Number(TIMESTAMP) + 301 })).toThrow(WebhookAuthError);
  });

  it("rejects a mismatched event header", () => {
    expect(() => verify({ event: "user.created" })).toThrow(WebhookAuthError);
  });

  it("rejects a mismatched request id", () => {
    expect(() => verify({ eventId: "event-other" })).toThrow(WebhookAuthError);
  });

  it("rejects a malformed signature", () => {
    expect(() => verify({ signature: "not-a-signature" })).toThrow(WebhookAuthError);
  });
});
