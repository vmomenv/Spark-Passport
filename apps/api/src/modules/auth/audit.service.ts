import type { DatabaseClient, Prisma } from "@spark-pass/database";

export class AuditService {
  constructor(private readonly database: DatabaseClient) {}

  async record(input: {
    action: string;
    actorUserId?: string;
    targetType?: string;
    targetId?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.database.auditLog.create({
      data: {
        action: input.action,
        ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}),
        ...(input.targetType ? { targetType: input.targetType } : {}),
        ...(input.targetId ? { targetId: input.targetId } : {}),
        ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
      },
    });
  }
}
