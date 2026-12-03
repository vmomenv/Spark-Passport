import { expect, test } from "@playwright/test";

test("two independent OIDC clients complete real login and cross-project SSO", async ({ page }) => {
  await page.goto("http://localhost:4101/");
  await page.getByRole("link", { name: "使用 Spark Pass 登录" }).click();

  await page.waitForURL(/localhost:5173\/login/);
  await page.getByLabel("用户名或邮箱").fill("admin");
  await page.getByLabel("密码").fill("admin_local_password");
  await page.getByRole("button", { name: "登录" }).click();

  await page.waitForURL(/localhost:5173\/authorize\?uid=/);
  await expect(page.getByRole("heading", { name: "授权「Spark Demo Web」" })).toBeVisible();
  await page.getByRole("button", { name: "同意授权" }).click();

  await page.waitForURL(/localhost:4101\//);
  await expect(page.getByText("admin@spark-app.test").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "已通过 Spark Pass 登录" })).toBeVisible();

  await page.goto("http://localhost:4102/");
  await page.getByRole("button", { name: "使用 Spark Pass 登录" }).click();

  await page.waitForURL(/localhost:5173\/authorize\?uid=/);
  await expect(page.getByRole("heading", { name: "授权「Spark Demo SPA」" })).toBeVisible();
  await expect(page.getByLabel("用户名或邮箱")).toHaveCount(0);
  await page.getByRole("button", { name: "同意授权" }).click();

  await page.waitForURL(/localhost:4102\//);
  await expect(page.getByText("admin@spark-app.test").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "已通过 Spark Pass 登录" })).toBeVisible();
});
