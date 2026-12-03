import { UserManager, WebStorageStateStore } from "oidc-client-ts";

const issuer = import.meta.env.VITE_SPARK_PASS_ISSUER ?? "http://localhost:3000";
const clientId = import.meta.env.VITE_DEMO_SPA_CLIENT_ID ?? "demo-spa";

const manager = new UserManager({
  authority: issuer,
  client_id: clientId,
  redirect_uri: `${window.location.origin}/callback`,
  post_logout_redirect_uri: window.location.origin,
  response_type: "code",
  scope: "openid profile email offline_access",
  userStore: new WebStorageStateStore({ store: window.sessionStorage }),
  automaticSilentRenew: false,
  monitorSession: false,
});

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
  throw new Error("Missing #app");
}

const root = app;

root.innerHTML = `
  <style>
    :root { color-scheme: light; }
    body { margin: 0; font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; }
    main { max-width: 720px; margin: 48px auto; padding: 0 20px; }
    .card { background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; }
    h1 { margin-top: 0; font-size: 22px; }
    p { line-height: 1.7; color: #475569; }
    a, button { display: inline-block; margin: 12px 8px 0 0; padding: 10px 16px; border-radius: 8px; background: #0f172a; color: white; text-decoration: none; border: 0; cursor: pointer; font-size: 14px; }
    button.secondary { background: white; color: #0f172a; border: 1px solid #cbd5e1; }
    dl { display: grid; grid-template-columns: 120px 1fr; gap: 8px 16px; font-size: 14px; }
    dt { color: #64748b; } dd { margin: 0; font-weight: 500; }
    code { background: #f1f5f9; padding: 2px 5px; border-radius: 4px; font-size: 12px; }
    .muted { font-size: 12px; color: #64748b; }
  </style>
  <main><div class="card"><p>正在加载…</p></div></main>
`;

async function render(): Promise<void> {
  const card = root.querySelector(".card");
  if (!card) return;

  try {
    if (window.location.pathname === "/callback") {
      await manager.signinRedirectCallback();
      window.history.replaceState({}, "", "/");
    }

    const user = await manager.getUser();

    if (!user) {
      card.innerHTML = `
        <h1>Spark Demo · SPA 公共客户端</h1>
        <p>这是一个纯前端公共客户端，使用 Authorization Code + PKCE，浏览器中不保存 Client Secret。</p>
        <button id="login">使用 Spark Pass 登录</button>
        <a href="http://localhost:4101">打开 Web 服务端 Demo →</a>
        <p class="muted">若已在另一个应用登录，Spark Pass 会复用现有会话，无需再次输入密码。</p>
      `;
      card.querySelector("#login")?.addEventListener("click", () => {
        void manager.signinRedirect();
      });
      return;
    }

    const response = await fetch(`${issuer}/userinfo`, {
      headers: { Authorization: `Bearer ${user.access_token}` },
    });
    const userinfo = (await response.json()) as Record<string, unknown>;

    card.innerHTML = `
      <h1>已通过 Spark Pass 登录</h1>
      <p>当前 SPA 使用公共客户端 + PKCE，Token 保存在浏览器会话存储中。</p>
      <dl>
        <dt>sub</dt><dd><code>${String(userinfo.sub ?? user.profile.sub)}</code></dd>
        <dt>用户名</dt><dd>${String(userinfo.preferred_username ?? "")}</dd>
        <dt>邮箱</dt><dd>${String(userinfo.email ?? "")}</dd>
        <dt>邮箱验证</dt><dd>${userinfo.email_verified ? "是" : "否"}</dd>
      </dl>
      <a href="http://localhost:4101">打开 Web 服务端 Demo →</a>
      <button class="secondary" id="logout">退出本应用</button>
    `;
    card.querySelector("#logout")?.addEventListener("click", () => {
      void manager.removeUser().then(() => render());
    });
  } catch (error) {
    card.innerHTML = `
      <h1>登录失败</h1>
      <p>${error instanceof Error ? error.message : "unknown"}</p>
      <button id="retry">重试</button>
    `;
    card.querySelector("#retry")?.addEventListener("click", () => {
      window.location.assign("/");
    });
  }
}

void render();
