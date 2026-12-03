import type { PrismaClient, User } from "@spark-pass/database";
import { z } from "zod";

import { isUniqueConstraintError } from "../shared/prisma-errors.js";

const createUserSchema = z.object({
  username: z.string().trim().min(1).max(100),
  displayName: z.string().trim().max(255).nullish(),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  emailVerified: z.boolean().default(false),
  avatarUrl: z.string().trim().pipe(z.url()).nullish(),
  status: z.enum(["active", "suspended", "deleted"]).default("active"),
});

export type CreateLocalUserInput = z.input<typeof createUserSchema>;

export class UserConflictError extends Error {
  constructor(message = "The user conflicts with an existing account.", options?: ErrorOptions) {
    super(message, options);
    this.name = "UserConflictError";
  }
}

export class UserService {
  constructor(private readonly database: PrismaClient) {}

  async findById(id: string): Promise<User | null> {
    if (!z.uuid().safeParse(id).success) {
      return null;
    }

    return this.database.user.findUnique({ where: { id } });
  }

  async findByEmail(email: string): Promise<User | null> {
    const result = z.string().trim().toLowerCase().pipe(z.email()).safeParse(email);

    if (!result.success) {
      return null;
    }

    return this.database.user.findUnique({ where: { email: result.data } });
  }

  async createLocalUser(input: CreateLocalUserInput): Promise<User> {
    const parsed = createUserSchema.safeParse(input);

    if (!parsed.success) {
      throw new UserConflictError("The user input is invalid.");
    }

    const data = parsed.data;

    try {
      return await this.database.user.create({
        data: {
          username: data.username,
          displayName: data.displayName?.trim() || data.username,
          email: data.email,
          emailVerified: data.emailVerified,
          avatarUrl: data.avatarUrl ?? null,
          status: data.status,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error, ["email"])) {
        throw new UserConflictError("This email is already registered.", { cause: error });
      }
      if (isUniqueConstraintError(error, ["username"])) {
        throw new UserConflictError("This username is already taken.", { cause: error });
      }
      throw error;
    }
  }
}
