import type { Adapter, AdapterPayload } from "oidc-provider";

import type { DatabaseClient, Prisma } from "@spark-pass/database";

function payloadKey(model: string, id: string): string {
  return `${model}:${id}`;
}

/**
 * PostgreSQL-backed oidc-provider adapter.
 *
 * Every model is stored in `oidc_payloads` with explicit grant, uid and
 * userCode indexes. Expiry, single-use consumption and grant revocation are
 * enforced by this adapter, not by process memory.
 */
export class PostgresOidcAdapter implements Adapter {
  constructor(
    private readonly database: DatabaseClient,
    private readonly model: string,
  ) {}

  async upsert(id: string, payload: AdapterPayload, expiresIn?: number): Promise<void> {
    const key = payloadKey(this.model, id);
    const expiresAt =
      typeof expiresIn === "number" ? new Date(Date.now() + expiresIn * 1000) : null;
    const data = {
      model: this.model,
      payload: payload as Prisma.InputJsonValue,
      grantId: typeof payload.grantId === "string" ? payload.grantId : null,
      uid: typeof payload.uid === "string" ? payload.uid : null,
      userCode: typeof payload.userCode === "string" ? payload.userCode : null,
      expiresAt,
    };

    if (this.model === "ReplayDetection") {
      try {
        await this.database.oidcPayload.create({
          data: { id: key, ...data },
        });
      } catch (error) {
        if (!isUniqueViolation(error)) {
          throw error;
        }

        const existing = await this.database.oidcPayload.findUnique({ where: { id: key } });

        if (existing?.expiresAt && existing.expiresAt.getTime() <= Date.now()) {
          await this.database.oidcPayload.delete({ where: { id: key } });
          await this.database.oidcPayload.create({ data: { id: key, ...data } });
          return;
        }

        throw new Error("Replay detected.", { cause: error });
      }
      return;
    }

    await this.database.oidcPayload.upsert({
      where: { id: key },
      create: { id: key, ...data },
      update: data,
    });
  }

  async find(id: string): Promise<AdapterPayload | undefined> {
    const row = await this.database.oidcPayload.findUnique({
      where: { id: payloadKey(this.model, id) },
    });

    if (!row) {
      return undefined;
    }

    if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
      await this.database.oidcPayload.delete({ where: { id: row.id } }).catch(() => undefined);
      return undefined;
    }

    return row.payload as AdapterPayload;
  }

  async findByUid(uid: string): Promise<AdapterPayload | undefined> {
    return this.findByColumn("uid", uid);
  }

  async findByUserCode(userCode: string): Promise<AdapterPayload | undefined> {
    return this.findByColumn("userCode", userCode);
  }

  async consume(id: string): Promise<void> {
    const key = payloadKey(this.model, id);
    const affected = await this.database.$executeRaw`
      UPDATE "oidc_payloads"
      SET "consumed_at" = NOW(),
          "payload" = jsonb_set(
            "payload",
            '{consumed}',
            to_jsonb(floor(extract(epoch from now()))::bigint)
          )
      WHERE "id" = ${key} AND "consumed_at" IS NULL
    `;

    if (affected === 0) {
      throw new Error("Token has already been consumed.");
    }
  }

  async destroy(id: string): Promise<void> {
    await this.database.oidcPayload.deleteMany({
      where: { id: payloadKey(this.model, id) },
    });
  }

  async revokeByGrantId(grantId: string): Promise<void> {
    await this.database.oidcPayload.deleteMany({ where: { grantId } });
  }

  private async findByColumn(
    column: "uid" | "userCode",
    value: string,
  ): Promise<AdapterPayload | undefined> {
    const now = new Date();
    const row = await this.database.oidcPayload.findFirst({
      where: {
        model: this.model,
        [column]: value,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: "desc" },
    });

    return row ? (row.payload as AdapterPayload) : undefined;
  }
}

export function createPostgresOidcAdapter(database: DatabaseClient): (model: string) => Adapter {
  return (model: string) => new PostgresOidcAdapter(database, model);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}
