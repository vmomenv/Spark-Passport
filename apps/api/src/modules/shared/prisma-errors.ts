interface PrismaErrorLike {
  code: string;
  meta?: {
    target?: unknown;
  };
}

function isPrismaErrorLike(error: unknown): error is PrismaErrorLike {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
  );
}

/**
 * Checks whether an error is Prisma P2002 for one of the given columns.
 * Prisma reports either column names (`email`) or a constraint name
 * (`users_email_key`) depending on the connector, so both are accepted.
 */
export function isUniqueConstraintError(error: unknown, fields: readonly string[]): boolean {
  if (!isPrismaErrorLike(error) || error.code !== "P2002") {
    return false;
  }

  const target = error.meta?.target;
  const targets = Array.isArray(target)
    ? target.filter((value): value is string => typeof value === "string")
    : typeof target === "string"
      ? [target]
      : [];
  const joined = targets.join(",");

  return fields.every((field) => joined.includes(field));
}
