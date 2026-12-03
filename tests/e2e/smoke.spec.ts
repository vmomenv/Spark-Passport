import { expect, test } from "@playwright/test";

test("landing page renders the Spark Pass brand", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle(/Spark Pass/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("一个账号，通行星火生态");
  await expect(page.getByText("星火社区统一身份认证中心")).toBeVisible();
  await expect(page.getByText("工程初始化")).toBeVisible();
});

test("unknown routes render the 404 page", async ({ page }) => {
  await page.goto("/missing-page");

  await expect(page.getByRole("heading", { name: "页面不存在" })).toBeVisible();
});
