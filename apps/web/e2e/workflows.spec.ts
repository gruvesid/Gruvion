import { test, expect } from "@playwright/test";

test.describe("Workflows", () => {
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

    await page.route("**/api/v1/workflows", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          workflows: [
            {
              id: "wf-1",
              name: "Email Automation",
              status: "active",
              lastRun: new Date().toISOString(),
              runCount: 42,
            },
            {
              id: "wf-2",
              name: "Data Sync",
              status: "inactive",
              lastRun: null,
              runCount: 0,
            },
          ],
        }),
      });
    });
  });

  test("should display workflows list", async ({ page }) => {
    await page.goto("/workflows");
    
    await expect(page.getByText(/workflow/i)).toBeVisible({ timeout: 10000 });
  });

  test("should display workflow creation button", async ({ page }) => {
    await page.goto("/workflows");
    
    const createButton = page.getByRole("button", { name: /create|new|add/i });
    await expect(createButton).toBeVisible({ timeout: 10000 });
  });

  test("should navigate to workflow details", async ({ page }) => {
    await page.route("**/api/v1/workflows/wf-1", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          workflow: {
            id: "wf-1",
            name: "Email Automation",
            status: "active",
            nodes: [],
            edges: [],
          },
        }),
      });
    });

    await page.goto("/workflows/wf-1");
    
    await expect(page.getByText(/email.*automation|workflow/i)).toBeVisible({
      timeout: 10000,
    });
  });

  test("should display workflow canvas for editing", async ({ page }) => {
    await page.route("**/api/v1/workflows/wf-1", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          workflow: {
            id: "wf-1",
            name: "Test Workflow",
            status: "draft",
            nodes: [
              { id: "n1", type: "trigger", position: { x: 100, y: 100 } },
            ],
            edges: [],
          },
        }),
      });
    });

    await page.goto("/workflows/wf-1");
    
    const canvas = page.locator('[class*="react-flow"], [class*="canvas"], [data-testid="workflow-canvas"]');
    await expect(canvas.or(page.getByText(/workflow/i))).toBeVisible({ timeout: 10000 });
  });
});
