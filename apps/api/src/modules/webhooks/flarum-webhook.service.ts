import type { DatabaseClient, Prisma, User } from "@spark-pass/database";

import { AuditService } from "../auth/audit.service.js";
import { revokeOidcArtifactsForAccount } from "../oidc/revoke.js";
import { SessionService } from "../auth/session.service.js";
import { ExternalIdentityService } from "../identities/external-identity.service.js";
import {
  flarumWebhookSchema,
  WebhookAuthError,
  WebhookValidationError,
  verifyWebhookHeaders,
  verifyWebhookTimestampAndSignature,
  type FlarumWebhookPayload,
} from "./flarum-webhook.js";

export type WebhookReceiveResult =
  { status: "processed"; eventId: string } | { status: "duplicate"; eventId: string };

export interface WebhookRequestInput {
  secret: string;
  rawBody: Buffer;
  body: unknown;
  headers: {
    event: string;
    eventId: string;
    timestamp: string;
    signature: string;
  };
}

export class FlarumWebhookService {
  private readonly identities: ExternalIdentityService;
  private readonly sessions: SessionService;
  private readonly audit: AuditService;

  constructor(
    private readonly database: DatabaseClient,
    private readonly secret: string,
  ) {
    this.identities = new ExternalIdentityService(database);
    this.sessions = new SessionService(database);
    this.audit = new AuditService(database);
  }

  async receive(input: WebhookRequestInput): Promise<WebhookReceiveResult> {
    // Authenticate before parsing so unsigned requests never reach validation.
    verifyWebhookTimestampAndSignature({
      secret: input.secret,
      rawBody: input.rawBody,
      timestamp: input.headers.timestamp,
      signature: input.headers.signature,
    });

    const parsed = flarumWebhookSchema.safeParse(input.body);

    if (!parsed.success) {
      throw new WebhookValidationError();
    }

    const payload = parsed.data;

    verifyWebhookHeaders({
      secret: input.secret,
      rawBody: input.rawBody,
      timestamp: input.headers.timestamp,
      signature: input.headers.signature,
      event: input.headers.event,
      eventId: input.headers.eventId,
      payload,
    });

    const existing = await this.findEvent(payload.event_id);

    if (existing) {
      return this.handleExistingEvent(existing, payload);
    }

    try {
      await this.database.webhookEvent.create({
        data: {
          provider: "flarum",
          eventType: payload.event,
          externalEventId: payload.event_id,
          status: "received",
          payload: payload as Prisma.InputJsonValue,
          signature: input.headers.signature,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const raced = await this.findEvent(payload.event_id);
        if (raced) {
          return this.handleExistingEvent(raced, payload);
        }
      }
      throw error;
    }

    return this.processEvent(payload, input.headers.signature);
  }

  private async handleExistingEvent(
    existing: {
      id: string;
      status: string;
      payload: unknown;
      signature: string | null;
    },
    payload: FlarumWebhookPayload,
  ): Promise<WebhookReceiveResult> {
    if (existing.status === "processed" || existing.status === "ignored") {
      return { status: "duplicate", eventId: payload.event_id };
    }

    // A previous attempt failed; retry processing the same event id.
    return this.processEvent(payload, existing.signature);
  }

  private async processEvent(
    payload: FlarumWebhookPayload,
    signature: string | null,
  ): Promise<WebhookReceiveResult> {
    try {
      const affectedUser = await this.applyEvent(payload);

      if (
        affectedUser &&
        (payload.event === "user.suspended" || payload.event === "user.deleted")
      ) {
        await this.sessions.revokeAll(affectedUser.id, payload.event);
        await revokeOidcArtifactsForAccount(this.database, affectedUser.id);
        await this.audit.record({
          action: "session.revoked_by_ban",
          targetType: "user",
          targetId: affectedUser.id,
          metadata: { reason: payload.event },
        });
      }

      await this.database.webhookEvent.update({
        where: {
          provider_externalEventId: {
            provider: "flarum",
            externalEventId: payload.event_id,
          },
        },
        data: {
          status: "processed",
          processedAt: new Date(),
          attempts: { increment: 1 },
          error: null,
        },
      });

      return { status: "processed", eventId: payload.event_id };
    } catch (error) {
      await this.database.webhookEvent.update({
        where: {
          provider_externalEventId: {
            provider: "flarum",
            externalEventId: payload.event_id,
          },
        },
        data: {
          status: "failed",
          attempts: { increment: 1 },
          error: error instanceof Error ? error.message.slice(0, 500) : "Unknown error",
          signature,
        },
      });

      throw error;
    }
  }

  private async applyEvent(payload: FlarumWebhookPayload): Promise<User | null> {
    const user = payload.data.user;

    if (payload.event === "user.deleted") {
      return this.identities.markDeletedByExternalIdentity(user.id);
    }

    const resolved = await this.identities.resolveFlarumUser({
      externalId: user.id,
      username: user.username,
      email: user.email,
      emailVerified: user.email_verified,
      avatarUrl: user.avatar,
      status: user.status,
    });

    return resolved.user;
  }

  private async findEvent(eventId: string) {
    return this.database.webhookEvent.findUnique({
      where: {
        provider_externalEventId: {
          provider: "flarum",
          externalEventId: eventId,
        },
      },
      select: {
        id: true,
        status: true,
        payload: true,
        signature: true,
      },
    });
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export { WebhookAuthError, WebhookValidationError };
