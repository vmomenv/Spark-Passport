import { describe, expect, it } from "vitest";

import { createBridgeRequestSignature } from "./flarum-bridge-client.js";

const SECRET = "0123456789abcdef0123456789abcdef";
const BODY = '{"identification":"alice","password":"correct horse"}';

describe("createBridgeRequestSignature", () => {
  it("matches the PHP bridge request signature vector", () => {
    expect(
      createBridgeRequestSignature({
        secret: SECRET,
        timestamp: "1700000000",
        requestId: "req-12345678",
        method: "POST",
        path: "/api/spark-pass/authenticate",
        body: BODY,
      }),
    ).toBe("e4be4440a1712f81dff157532473db00ef57e79b650232fc6c9e4310346d3115");
  });

  it("binds the signature to the path", () => {
    const common = {
      secret: SECRET,
      timestamp: "1700000000",
      requestId: "req-12345678",
      method: "POST",
      body: BODY,
    };

    expect(createBridgeRequestSignature({ ...common, path: "/api/spark-pass/users/1" })).not.toBe(
      createBridgeRequestSignature({ ...common, path: "/api/spark-pass/authenticate" }),
    );
  });
});
