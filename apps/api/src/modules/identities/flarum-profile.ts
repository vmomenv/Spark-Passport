import { z } from "zod";

const flarumProfileSchema = z.object({
  externalId: z.string().trim().min(1).max(64).regex(/^\d+$/, "Flarum user id must be numeric"),
  username: z.string().trim().min(1).max(100),
  displayName: z.string().trim().max(255).nullish(),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  emailVerified: z.boolean(),
  avatarUrl: z.string().trim().pipe(z.url()).nullish(),
  status: z.enum(["active", "suspended", "deleted"]),
});

export type FlarumProfile = {
  externalId: string;
  username: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  status: "active" | "suspended" | "deleted";
};

export class InvalidFlarumProfileError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super("The Flarum profile payload is invalid.");
    this.name = "InvalidFlarumProfileError";
    this.issues = issues;
  }
}

/**
 * Validates and normalizes data received from the Flarum bridge before it
 * touches the database. The bridge is the trust boundary, but the API still
 * rejects malformed payloads instead of persisting them.
 */
export function normalizeFlarumProfile(input: unknown): FlarumProfile {
  const result = flarumProfileSchema.safeParse(input);

  if (!result.success) {
    throw new InvalidFlarumProfileError(
      result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    );
  }

  const profile = result.data;

  return {
    externalId: profile.externalId,
    username: profile.username,
    displayName: profile.displayName?.trim() || profile.username,
    email: profile.email,
    emailVerified: profile.emailVerified,
    avatarUrl: profile.avatarUrl ?? null,
    status: profile.status,
  };
}
