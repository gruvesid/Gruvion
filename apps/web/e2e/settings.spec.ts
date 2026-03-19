import { test, expect } from "@playwright/test";

test.describe("Settings Pages", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/v1/auth/me", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            id: "test-user-id",
            email: "test@example.com",
            name: "Test User",
            role: "admin",
          },
        }),
      });
    });
  });

  test("should display settings navigation", async ({ page }) => {
    await page.goto("/settings");
    
    await expect(page.getByRole("heading", { name: /settings/i })).toBeVisible({
      timeout: 10000,
    });
  });

  test("should navigate to Go Links settings", async ({ page }) => {
    await page.goto("/settings/go-links");
    
    await expect(page.getByText(/go.*link/i)).toBeVisible({ timeout: 10000 });
  });

  test("should navigate to API Keys settings", async ({ page }) => {
    await page.goto("/settings/api-keys");
    
    await expect(page.getByText(/api.*key/i)).toBeVisible({ timeout: 10000 });
  });

  test("should navigate to Enterprise Graph settings", async ({ page }) => {
    await page.route("**/api/v1/graph/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ persons: [], teams: [], topics: [] }),
      });
    });

    await page.goto("/settings/enterprise-graph");
    
    await expect(page.getByText(/enterprise.*graph/i)).toBeVisible({ timeout: 10000 });
  });

  test("should navigate to Personalization settings", async ({ page }) => {
    await page.goto("/settings/personalization");
    
    await expect(page.getByText(/personalization/i)).toBeVisible({ timeout: 10000 });
  });

  test("should navigate to Activity settings", async ({ page }) => {
    await page.goto("/settings/activity");
    
    await expect(page.getByText(/activity/i)).toBeVisible({ timeout: 10000 });
  });
});
