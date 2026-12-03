const CSRF_COOKIE = "spark_pass_csrf";

export interface ApiUser {
  id: string;
  username: string;
  displayName: string | null;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  status: "active" | "suspended" | "deleted";
  createdAt: string;
}

export interface ApiSession {
  id: string;
  userAgent: string | null;
  current: boolean;
  createdAt: string;
  lastSeenAt: string;
  idleExpiresAt: string;
}

export interface InteractionDetails {
  uid: string;
  clientId: string;
  client: { name: string; description: string | null } | null;
  scopes: string[];
  prompt: string;
  promptReasons: string[];
  accountId: string | null;
  sessionAccountId: string | null;
}

export interface AuthorizedApplication {
  id: string;
  clientId: string;
  name: string;
  description: string | null;
  scopes: string[];
  grantedAt: string;
  clientActive: boolean;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = "ApiError";
  }
}

function readCookie(name: string): string | undefined {
  const prefix = `${encodeURIComponent(name)}=`;
  const entry = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));

  return entry ? decodeURIComponent(entry.slice(prefix.length)) : undefined;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);

  headers.set("Accept", "application/json");

  if (init.body) {
    headers.set("Content-Type", "application/json");
  }

  if (method !== "GET" && method !== "HEAD") {
    const csrfToken = readCookie(CSRF_COOKIE);

    if (csrfToken) {
      headers.set("X-CSRF-Token", csrfToken);
    }
  }

  const response = await fetch(path, {
    ...init,
    method,
    headers,
    credentials: "include",
  });

  if (!response.ok) {
    let code = "request_failed";

    try {
      const body = (await response.json()) as { error?: string };
      code = body.error ?? code;
    } catch {
      // Keep the generic code when the response is not JSON.
    }

    throw new ApiError(response.status, code);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const api = {
  getCsrf(): Promise<{ csrfToken: string }> {
    return request("/api/auth/csrf");
  },

  login(input: { identification: string; password: string }): Promise<{
    user: ApiUser;
    csrfToken: string;
  }> {
    return request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  logout(): Promise<{ status: string }> {
    return request("/api/auth/logout", { method: "POST" });
  },

  me(): Promise<{ user: ApiUser }> {
    return request("/api/me");
  },

  interaction(uid: string): Promise<InteractionDetails> {
    return request(`/interaction/${encodeURIComponent(uid)}`);
  },

  completeInteraction(uid: string): Promise<{ redirectTo: string }> {
    return request(`/interaction/${encodeURIComponent(uid)}/complete`, {
      method: "POST",
      headers: { "X-Spark-Pass-Response": "json" },
      body: JSON.stringify({}),
    });
  },

  denyInteraction(uid: string): Promise<{ redirectTo: string }> {
    return request(`/interaction/${encodeURIComponent(uid)}/deny`, {
      method: "POST",
      headers: { "X-Spark-Pass-Response": "json" },
      body: JSON.stringify({}),
    });
  },

  applications(): Promise<{ applications: AuthorizedApplication[] }> {
    return request("/api/me/applications");
  },

  revokeApplication(id: string): Promise<{ status: string }> {
    return request(`/api/me/applications/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  sessions(): Promise<{ sessions: ApiSession[] }> {
    return request("/api/me/sessions");
  },

  revokeSession(id: string): Promise<{ status: string }> {
    return request(`/api/me/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  revokeAllSessions(): Promise<{ status: string; count: number }> {
    return request("/api/me/sessions/revoke-all", { method: "POST" });
  },
};

export function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "invalid_credentials":
        return "用户名/邮箱或密码错误。";
      case "account_suspended":
        return "该账户已被封禁，请联系社区管理员。";
      case "rate_limited":
        return "尝试次数过多，请稍后再试。";
      case "flarum_unavailable":
        return "暂时无法连接星火论坛，请稍后重试。";
      case "invalid_csrf":
        return "页面已过期，请刷新后重试。";
      default:
        return "登录失败，请稍后重试。";
    }
  }

  return "无法连接服务器，请稍后重试。";
}
