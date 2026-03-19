import { test, expect } from "@playwright/test";

test.describe("Connectors", () => {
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

  test("should display connectors page", async ({ page }) => {
    await page.goto("/connectors");
    
    await expect(page.getByText(/connector/i)).toBeVisible({ timeout: 10000 });
  });

  test("should display connector marketplace", async ({ page }) => {
    await page.goto("/connectors/marketplace");
    
    await expect(page.getByText(/marketplace|available|integrations/i)).toBeVisible({
      timeout: 10000,
    });
  });

  test("should display collections page", async ({ page }) => {
    await page.route("**/api/v1/orbit/collections", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          collections: [
            { name: "confluence_org1", documentCount: 150 },
            { name: "gdrive_org1", documentCount: 320 },
          ],
        }),
      });
    });

    await page.goto("/connectors/collections");
    
    await expect(page.getByText(/collection/i)).toBeVisible({ timeout: 10000 });
  });
});
