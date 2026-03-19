import { test, expect } from "@playwright/test";

test.describe("Dashboard", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("should redirect to login when not authenticated", async ({ page }) => {
    await expect(page).toHaveURL(/login/);
  });

  test("landing page should have navigation elements", async ({ page }) => {
    await page.goto("/");
    
    const logo = page.locator('[data-testid="logo"], .logo, [class*="logo"]');
    await expect(logo.or(page.getByRole("link", { name: /gruveon|home/i }))).toBeVisible();
  });
});

test.describe("Dashboard (Authenticated)", () => {
  test.use({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://localhost:3001",
          localStorage: [
            { name: "auth-token", value: "test-token" },
          ],
        },
      ],
    },
  });

  test("should display dashboard when authenticated", async ({ page }) => {
    await page.route("**/api/v1/auth/me", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            id: "test-user-id",
            email: "test@example.com",
            name: "Test User",
            role: "user",
          },
        }),
      });
    });

    await page.goto("/dashboard");
    
    await expect(page.getByText(/dashboard|welcome|overview/i)).toBeVisible({
      timeout: 10000,
    });
  });
});
