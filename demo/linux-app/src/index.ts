#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import * as client from "openid-client";

/**
 * Linux 原生 OIDC 示范（RFC 8252 推荐模式）：
 * - 公共客户端，无 Client Secret
 * - 系统浏览器登录，不使用嵌入式 WebView
 * - 固定 loopback redirect + PKCE S256
 * - state / nonce 校验
 * - 登录后通过 UserInfo 获取资料
 */

const issuer = process.env.SPARK_PASS_ISSUER ?? "http://localhost:3000";
const clientId = process.env.DEMO_LINUX_CLIENT_ID ?? "demo-linux";
const port = Number(process.env.DEMO_LINUX_PORT ?? 53682);
const host = "127.0.0.1";
const redirectUri = `http://${host}:${port}/callback`;
const openBrowser = process.env.DEMO_LINUX_OPEN_BROWSER !== "0";
const timeoutMs = Number(process.env.DEMO_LINUX_TIMEOUT_MS ?? 180_000);

const discoveryOptions = issuer.startsWith("http:")
  ? { execute: [client.allowInsecureRequests] }
  : undefined;

const config = await client.discovery(
  new URL(issuer),
  clientId,
  undefined,
  undefined,
  discoveryOptions,
);

if (issuer.startsWith("http:")) {
  client.allowInsecureRequests(config);
}

const codeVerifier = client.randomPKCECodeVerifier();
const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
const state = client.randomState();
const nonce = client.randomNonce();

let resolveCallback!: (url: URL) => void;
let rejectCallback!: (error: Error) => void;
const callbackPromise = new Promise<URL>((resolve, reject) => {
  resolveCallback = resolve;
  rejectCallback = reject;
});

function sendPage(response: ServerResponse, status: number, title: string, message: string): void {
  response.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
  response.end(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;display:grid;place-items:center;min-height:100vh;margin:0}main{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:32px;max-width:420px;text-align:center}p{color:#475569;line-height:1.7}</style>
</head><body><main><h1>${title}</h1><p>${message}</p><p>可以关闭此标签页，返回终端查看结果。</p></main></body></html>`);
}

function handleRequest(request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? "/", `http://${host}:${port}`);

  if (url.pathname !== "/callback") {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  const error = url.searchParams.get("error");
  if (error) {
    sendPage(response, 400, "登录未完成", `Spark Pass 返回：${error}`);
    rejectCallback(new Error(url.searchParams.get("error_description") ?? error));
    return;
  }

  sendPage(response, 200, "登录成功", "已收到 Spark Pass 授权结果。");
  resolveCallback(url);
}

const server = createServer(handleRequest);

server.on("error", (error) => {
  rejectCallback(error instanceof Error ? error : new Error(String(error)));
});

await new Promise<void>((resolve) => {
  server.listen(port, host, resolve);
});

const address = server.address() as AddressInfo;
console.log(`Spark Pass Linux Demo`);
console.log(`Issuer:   ${issuer}`);
console.log(`Client:   ${clientId}`);
console.log(`Callback: http://${host}:${address.port}/callback`);

const authorizationUrl = client.buildAuthorizationUrl(config, {
  redirect_uri: redirectUri,
  scope: "openid profile email",
  code_challenge: codeChallenge,
  code_challenge_method: "S256",
  state,
  nonce,
});

console.log(`\n如果浏览器没有自动打开，请手动访问：\n${authorizationUrl.href}\n`);

if (openBrowser) {
  const command =
    process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args =
    process.platform === "win32"
      ? ["/c", "start", "", authorizationUrl.href]
      : [authorizationUrl.href];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.on("error", () => {
    console.log("无法自动打开浏览器，请手动访问上面的 URL。");
  });
  child.unref();
}

const timeout = setTimeout(() => {
  rejectCallback(new Error("登录超时。"));
}, timeoutMs);

try {
  const callbackUrl = await callbackPromise;
  clearTimeout(timeout);

  const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
    pkceCodeVerifier: codeVerifier,
    expectedState: state,
    expectedNonce: nonce,
  });

  const userinfoResponse = await client.fetchProtectedResource(
    config,
    tokens.access_token,
    new URL(config.serverMetadata().userinfo_endpoint ?? `${issuer}/userinfo`),
    "GET",
  );
  const userinfo = (await userinfoResponse.json()) as Record<string, unknown>;

  console.log("登录成功");
  console.log(`  sub:        ${String(userinfo.sub ?? "")}`);
  console.log(`  用户名:     ${String(userinfo.preferred_username ?? "")}`);
  console.log(`  显示名:     ${String(userinfo.name ?? "")}`);
  console.log(`  邮箱:       ${String(userinfo.email ?? "")}`);
  console.log(`  邮箱验证:   ${userinfo.email_verified ? "是" : "否"}`);
  console.log(`  头像:       ${String(userinfo.picture ?? "无")}`);
  console.log(`\nAccess Token 有效期: ${tokens.expires_in ?? "unknown"} 秒`);
  console.log("Token 仅保存在本进程内存中，未写入磁盘。");
} catch (error) {
  console.error("登录失败：", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  server.close();
}
