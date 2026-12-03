import express from "express";
import session from "express-session";
import * as client from "openid-client";

const port = Number(process.env.DEMO_WEB_PORT ?? 4101);
const issuer = process.env.SPARK_PASS_ISSUER ?? "http://localhost:3000";
const clientId = process.env.DEMO_WEB_CLIENT_ID ?? "demo-web";
const clientSecret = process.env.DEMO_WEB_CLIENT_SECRET;
const publicUrl = process.env.DEMO_WEB_PUBLIC_URL ?? `http://localhost:${port}`;
const redirectUri = `${publicUrl}/callback`;
const secureCookies = publicUrl.startsWith("https://");

if (!clientSecret) {
  throw new Error("DEMO_WEB_CLIENT_SECRET is required.");
}

const config = await client.discovery(
  new URL(issuer),
  clientId,
  clientSecret,
  undefined,
  issuer.startsWith("http:") ? { execute: [client.allowInsecureRequests] } : undefined,
);

if (issuer.startsWith("http:")) {
  client.allowInsecureRequests(config);
}

const app = express();
app.use(
  session({
    name: "demo_web_sid",
    secret: process.env.DEMO_WEB_SESSION_SECRET ?? "demo-web-session-secret-change-me",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookies,
      maxAge: 60 * 60 * 1000,
    },
  }),
);

const page = (body: string) => `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Spark Demo · Web 服务端应用</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; }
    main { max-width: 720px; margin: 48px auto; padding: 0 20px; }
    .card { background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; }
    h1 { margin-top: 0; font-size: 22px; }
    p { line-height: 1.7; color: #475569; }
    a, button { display: inline-block; margin-top: 12px; padding: 10px 16px; border-radius: 8px; background: #0f172a; color: white; text-decoration: none; border: 0; cursor: pointer; font-size: 14px; }
    dl { display: grid; grid-template-columns: 120px 1fr; gap: 8px 16px; font-size: 14px; }
    dt { color: #64748b; } dd { margin: 0; font-weight: 500; }
    code { background: #f1f5f9; padding: 2px 5px; border-radius: 4px; font-size: 12px; }
  </style>
</head>
<body><main><div class="card">${body}</div></main></body>
</html>`;

app.get("/", async (request, response) => {
  const tokens = request.session.tokens;

  if (!tokens) {
    response.send(
      page(`
        <h1>Spark Demo · Web 服务端应用</h1>
        <p>这是一个独立的 OIDC 服务端应用。登录只通过 Spark Pass 完成，不调用 Flarum 登录接口。</p>
        <a href="/login">使用 Spark Pass 登录</a>
        <p><a href="http://localhost:4102">打开 SPA Demo →</a></p>
      `),
    );
    return;
  }

  try {
    const userinfoResponse = await client.fetchProtectedResource(
      config,
      tokens.accessToken,
      new URL(config.serverMetadata().userinfo_endpoint ?? `${issuer}/userinfo`),
      "GET",
    );
    const userinfo = (await userinfoResponse.json()) as Record<string, unknown>;

    response.send(
      page(`
        <h1>已通过 Spark Pass 登录</h1>
        <dl>
          <dt>sub</dt><dd><code>${String(userinfo.sub ?? "")}</code></dd>
          <dt>用户名</dt><dd>${String(userinfo.preferred_username ?? "")}</dd>
          <dt>邮箱</dt><dd>${String(userinfo.email ?? "")}</dd>
          <dt>邮箱验证</dt><dd>${userinfo.email_verified ? "是" : "否"}</dd>
        </dl>
        <p>当前应用持有独立的服务端 Session 和 Access Token。</p>
        <a href="http://localhost:4102">打开第二个应用（SPA）验证 SSO →</a>
        <a href="/logout">退出本应用</a>
      `),
    );
  } catch (error) {
    response
      .status(502)
      .send(
        page(
          `<h1>无法读取 UserInfo</h1><p>${error instanceof Error ? error.message : "unknown"}</p>`,
        ),
      );
  }
});

app.get("/login", async (request, response) => {
  const codeVerifier = client.randomPKCECodeVerifier();
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
  const state = client.randomState();
  const nonce = client.randomNonce();

  request.session.oidc = { codeVerifier, state, nonce };

  const authorizationUrl = client.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: "openid profile email offline_access",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state,
    nonce,
    prompt: "consent",
  });

  response.redirect(authorizationUrl.href);
});

app.get("/callback", async (request, response) => {
  const oidc = request.session.oidc;

  if (!oidc) {
    response.status(400).send(page("<h1>登录会话已过期</h1><a href='/login'>重新登录</a>"));
    return;
  }

  try {
    const currentUrl = new URL(`${publicUrl}${request.originalUrl}`);
    const tokens = await client.authorizationCodeGrant(config, currentUrl, {
      pkceCodeVerifier: oidc.codeVerifier,
      expectedState: oidc.state,
      expectedNonce: oidc.nonce,
    });

    request.session.tokens = {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : undefined,
    };
    delete request.session.oidc;

    response.redirect("/");
  } catch (error) {
    response
      .status(400)
      .send(
        page(
          `<h1>登录失败</h1><p>${error instanceof Error ? error.message : "unknown"}</p><a href="/login">重试</a>`,
        ),
      );
  }
});

app.get("/logout", (request, response) => {
  request.session.destroy(() => {
    response.clearCookie("demo_web_sid");
    response.redirect("/");
  });
});

app.get("/health", (_request, response) => {
  response.json({ status: "ok", service: "demo-web-app" });
});

app.listen(port, () => {
  console.log(`Demo web app listening on ${publicUrl}`);
});
