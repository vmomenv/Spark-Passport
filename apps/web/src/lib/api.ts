const CSRF_COOKIE = "spark_pass_csrf";

export interface ApiUser {
  id: string;
  username: string;
  displayName: string | null;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  isAdmin: boolean;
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

export interface AdminUserSummary {
  id: string;
  username: string;
  displayName: string | null;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  isAdmin: boolean;
  status: "active" | "suspended" | "deleted";
  createdAt: string;
  updatedAt: string;
  _count: { sessions: number; consents: number };
  externalIdentities: Array<{ provider: string; externalId: string; syncedAt: string }>;
}

export interface AdminUserDetail extends Omit<AdminUserSummary, "_count" | "externalIdentities"> {
  avatarUrl: string | null;
  externalIdentities: Array<{
    id: string;
    provider: string;
    externalId: string;
    externalUsername: string | null;
    syncedAt: string;
  }>;
  sessions: Array<{
    id: string;
    userAgent: string | null;
    createdAt: string;
    lastSeenAt: string;
    idleExpiresAt: string;
    absoluteExpiresAt: string;
    revokedAt: string | null;
    revokeReason: string | null;
  }>;
  consents: Array<{
    id: string;
    scopes: string[];
    grantedAt: string;
    revokedAt: string | null;
    client: { id: string; clientId: string; name: string; isActive: boolean };
  }>;
}

export interface AdminConsent {
  id: string;
  scopes: string[];
  grantedAt: string;
  revokedAt: string | null;
  user: { id: string; username: string; email: string };
  client: { id: string; clientId: string; name: string; isActive: boolean };
}

export interface AdminAuditLog {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; username: string } | null;
}

export interface AdminWebhookEvent {
  id: string;
  eventType: string;
  externalEventId: string;
  status: string;
  attempts: number;
  error: string | null;
  receivedAt: string;
  processedAt: string | null;
}

export interface AdminSigningKey {
  id: string;
  kid: string;
  algorithm: string;
  isActive: boolean;
  createdAt: string;
  expiresAt: string | null;
  retiredAt: string | null;
}

export interface AdminSystemStatus {
  status: string;
  database: boolean;
  redis: boolean;
  issuer: string;
  version: string;
  node: string;
  uptimeSeconds: number;
  counts: {
    users: number;
    activeSessions: number;
    clients: number;
    activeConsents: number;
    failedWebhooks: number;
    activeSigningKeys: number;
  };
  lastWebhook: { receivedAt: string; status: string; eventType: string } | null;
}

export interface AdminClient {
  id: string;
  clientId: string;
  name: string;
  description: string | null;
  clientType: "confidential" | "public";
  allowedScopes: string[];
  redirectUris: string[];
  isActive: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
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

  admin: {
    users(query = ""): Promise<{
      users: AdminUserSummary[];
      total: number;
      page: number;
      pageSize: number;
    }> {
      return request(`/api/admin/users?${query}`);
    },
    user(id: string): Promise<{ user: AdminUserDetail }> {
      return request(`/api/admin/users/${encodeURIComponent(id)}`);
    },
    updateUser(
      id: string,
      input: { isAdmin: boolean },
    ): Promise<{ user: { id: string; username: string; isAdmin: boolean } }> {
      return request(`/api/admin/users/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    revokeUserSessions(id: string): Promise<{ status: string; count: number }> {
      return request(`/api/admin/users/${encodeURIComponent(id)}/revoke-sessions`, {
        method: "POST",
      });
    },
    consents(query = ""): Promise<{
      consents: AdminConsent[];
      total: number;
      page: number;
      pageSize: number;
    }> {
      return request(`/api/admin/consents?${query}`);
    },
    revokeConsent(id: string): Promise<{ status: string }> {
      return request(`/api/admin/consents/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    auditLogs(query = ""): Promise<{
      logs: AdminAuditLog[];
      total: number;
      page: number;
      pageSize: number;
    }> {
      return request(`/api/admin/audit-logs?${query}`);
    },
    loginLogs(query = ""): Promise<{
      logs: AdminAuditLog[];
      total: number;
      page: number;
      pageSize: number;
    }> {
      return request(`/api/admin/login-logs?${query}`);
    },
    webhookEvents(query = ""): Promise<{
      events: AdminWebhookEvent[];
      total: number;
      page: number;
      pageSize: number;
    }> {
      return request(`/api/admin/webhook-events?${query}`);
    },
    webhookEvent(id: string): Promise<{ event: AdminWebhookEvent & { payload: unknown } }> {
      return request(`/api/admin/webhook-events/${encodeURIComponent(id)}`);
    },
    signingKeys(): Promise<{ keys: AdminSigningKey[] }> {
      return request("/api/admin/signing-keys");
    },
    rotateSigningKey(): Promise<{ key: AdminSigningKey }> {
      return request("/api/admin/signing-keys/rotate", { method: "POST" });
    },
    retireSigningKey(id: string): Promise<{ status: string }> {
      return request(`/api/admin/signing-keys/${encodeURIComponent(id)}/retire`, {
        method: "POST",
      });
    },
    systemStatus(): Promise<AdminSystemStatus> {
      return request("/api/admin/system/status");
    },
    clients(query = ""): Promise<{ clients: AdminClient[] }> {
      return request(`/api/admin/clients${query ? `?${query}` : ""}`);
    },
    createClient(input: {
      name: string;
      description?: string | undefined;
      clientType: "confidential" | "public";
      allowedScopes: string[];
      redirectUris: string[];
    }): Promise<{ client: AdminClient; client_secret: string | null }> {
      return request("/api/admin/clients", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    updateClient(
      id: string,
      input: Partial<{
        name: string;
        description: string | null;
        isActive: boolean;
        allowedScopes: string[];
        redirectUris: string[];
      }>,
    ): Promise<{ client: AdminClient }> {
      return request(`/api/admin/clients/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    rotateClientSecret(id: string): Promise<{ client_secret: string }> {
      return request(`/api/admin/clients/${encodeURIComponent(id)}/secret`, {
        method: "POST",
      });
    },
    archiveClient(id: string): Promise<{ status: string }> {
      return request(`/api/admin/clients/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },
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
