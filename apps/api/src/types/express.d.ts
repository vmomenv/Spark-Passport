import type { LoginSession, User } from "@spark-pass/database";

declare global {
  namespace Express {
    interface Request {
      auth?: {
        session: LoginSession;
        user: User;
      };
      rawBody?: Buffer;
    }
  }
}

export {};
