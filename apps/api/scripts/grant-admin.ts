import "./load-env.js";

import { createDatabaseClient } from "@spark-pass/database";

const identification = process.argv[2] ?? process.env.ADMIN_IDENTIFICATION;

if (!identification) {
  throw new Error("Usage: pnpm admin:grant <username-or-email>");
}

const database = createDatabaseClient();
const normalized = identification.trim();

const user = await database.user.findFirst({
  where: {
    OR: [{ username: normalized }, { email: normalized.toLowerCase() }],
  },
});

if (!user) {
  console.error(`No Spark Pass user found for ${normalized}. Log in once first.`);
  await database.$disconnect();
  process.exit(1);
}

await database.user.update({
  where: { id: user.id },
  data: { isAdmin: true },
});

console.log(
  JSON.stringify({ status: "granted", userId: user.id, username: user.username }, null, 2),
);

await database.$disconnect();
