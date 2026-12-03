import "express-session";

declare module "express-session" {
  interface SessionData {
    oidc?: {
      codeVerifier: string;
      state: string;
      nonce: string;
    };
    tokens?: {
      accessToken: string;
      refreshToken?: string | undefined;
      expiresAt?: number | undefined;
    };
  }
}
