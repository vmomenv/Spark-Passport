import { createHash, createHmac, randomUUID } from "node:crypto";

import { z } from "zod";

const bridgeUserSchema = z.object({
  id: z.string().regex(/^\d+$/),
  username: z.string().min(1),
  email: z.string().pipe(z.email()),
  email_verified: z.boolean(),
  avatar: z.string().pipe(z.url()).nullable(),
  status: z.enum(["active", "suspended", "deleted"]),
});

export type BridgeUser = z.infer<typeof bridgeUserSchema>;

export type BridgeAuthResult =
  { status: "ok"; user: BridgeUser } | { status: "invalid" } | { status: "suspended" };

export class FlarumBridgeError extends Error {
  readonly bridgeStatus: number | undefined;

  constructor(message: string, bridgeStatus?: number) {
    super(message);
    this.name = "FlarumBridgeError";
    this.bridgeStatus = bridgeStatus;
  }
}

export function createBridgeRequestSignature(input: {
  secret: string;
  timestamp: string;
  requestId: string;
  method: string;
  path: string;
  body: string;
}): string {
  const canonical = [
    input.timestamp,
    input.requestId,
    input.method.toUpperCase(),
    input.path,
    createHash("sha256").update(input.body).digest("hex"),
  ].join("\n");

  return createHmac("sha256", input.secret).update(canonical).digest("hex");
}

export class FlarumBridgeClient {
  constructor(
    private readonly baseUrl: string,
    private readonly secret: string,
  ) {}

  async authenticate(identification: string, password: string): Promise<BridgeAuthResult> {
    const path = "/api/spark-pass/authenticate";
    const body = JSON.stringify({ identification, password });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const requestId = randomUUID();
    const signature = createBridgeRequestSignature({
      secret: this.secret,
      timestamp,
      requestId,
      method: "POST",
      path,
      body,
    });

    let response: Response;

    try {
      response = await fetch(`${this.baseUrl.replace(/\/$/, "")}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Spark-Pass-Timestamp": timestamp,
          "X-Spark-Pass-Request-Id": requestId,
          "X-Spark-Pass-Signature": signature,
        },
        body,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new FlarumBridgeError("Flarum bridge is unreachable.", undefined);
    }

    if (response.status === 401) {
      return { status: "invalid" };
    }

    if (response.status === 403) {
      return { status: "suspended" };
    }

    if (!response.ok) {
      throw new FlarumBridgeError("Flarum bridge returned an error.", response.status);
    }

    let json: unknown;

    try {
      json = await response.json();
    } catch {
      throw new FlarumBridgeError("Flarum bridge returned invalid JSON.", response.status);
    }

    const parsed = z.object({ success: z.literal(true), user: bridgeUserSchema }).safeParse(json);

    if (!parsed.success) {
      throw new FlarumBridgeError("Flarum bridge returned an unexpected payload.", response.status);
    }

    return { status: "ok", user: parsed.data.user };
  }
}
