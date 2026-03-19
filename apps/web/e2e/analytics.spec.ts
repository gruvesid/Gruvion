import { test, expect } from "@playwright/test";

test.describe("Analytics & Cost Tracking", () => {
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

    await page.route("**/api/v1/analytics/**", async (route) => {
      const url = route.request().url();
      
      if (url.includes("costs/org")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            totalCost: 1250.45,
            breakdown: {
              llm: 850.30,
              embedding: 250.15,
              storage: 150.00,
            },
            period: "current_month",
          }),
        });
      } else if (url.includes("usage")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            usage: [
              { date: "2024-01-01", queries: 1500, cost: 45.20 },
              { date: "2024-01-02", queries: 1750, cost: 52.10 },
            ],
          }),
        });
      } else {
        await route.continue();
      }
    });
  });

  test("should display analytics page", async ({ page }) => {
    await page.goto("/analytics");
    
    await expect(page.getByText(/analytics|usage|cost/i)).toBeVisible({ timeout: 10000 });
  });

  test("should display LLM usage page", async ({ page }) => {
    await page.goto("/llm-usage");
    
    await expect(page.getByText(/llm|usage|model/i)).toBeVisible({ timeout: 10000 });
  });

  test("analytics should show cost breakdown", async ({ page }) => {
    await page.goto("/analytics");
    
    const costElement = page.getByText(/\$|cost|total/i);
    await expect(costElement).toBeVisible({ timeout: 10000 });
  });
});

test.describe("Security Page", () => {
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

  test("should display security page", async ({ page }) => {
    await page.goto("/security");
    
    await expect(page.getByText(/security/i)).toBeVisible({ timeout: 10000 });
  });
});
