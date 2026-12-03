import { expect, test } from "@playwright/test";

test("landing page renders the Spark Pass brand", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle(/Spark Pass/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("一个账号，通行星火生态");
  await expect(page.getByText("星火社区统一身份认证中心")).toBeVisible();
  await expect(page.getByRole("link", { name: "登录" })).toBeVisible();
});

test("login page renders the Flarum login form", async ({ page }) => {
  await page.goto("/login");

  await expect(page.getByRole("heading", { name: "登录星火通行证" })).toBeVisible();
  await expect(page.getByLabel("用户名或邮箱")).toBeVisible();
  await expect(page.getByLabel("密码")).toBeVisible();
  await expect(page.getByRole("button", { name: "登录" })).toBeVisible();
});

test("authorization page renders an invalid request state without a uid", async ({ page }) => {
  await page.goto("/authorize");

  await expect(page.getByRole("heading", { name: "授权请求无效" })).toBeVisible();
  await expect(page.getByRole("link", { name: "返回账户中心" })).toBeVisible();
});

test("logout page asks for confirmation", async ({ page }) => {
  await page.goto("/logout");

  await expect(page.getByRole("heading", { name: "退出 Spark Pass？" })).toBeVisible();
  await expect(page.getByRole("button", { name: "确认退出" })).toBeVisible();
});

test("unknown routes render the 404 page", async ({ page }) => {
  await page.goto("/missing-page");

  await expect(page.getByRole("heading", { name: "页面不存在" })).toBeVisible();
});
