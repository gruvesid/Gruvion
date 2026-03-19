import { test as base, expect as baseExpect, Page } from "@playwright/test";

export interface TestUser {
  id: string;
  email: string;
  name: string;
  role: "user" | "admin" | "superadmin";
}

export const mockUser: TestUser = {
  id: "test-user-id",
  email: "test@example.com",
  name: "Test User",
  role: "admin",
};

export async function mockAuthenticatedUser(page: Page, user: TestUser = mockUser) {
  await page.route("**/api/v1/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user }),
    });
  });
}

export async function mockApiResponse(
  page: Page,
  pattern: string | RegExp,
  response: object,
  status: number = 200
) {
  await page.route(pattern, async (route) => {
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(response),
    });
  });
}

export async function mockApiError(
  page: Page,
  pattern: string | RegExp,
  message: string,
  status: number = 400
) {
  await page.route(pattern, async (route) => {
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify({ error: message }),
    });
  });
}

export async function waitForNetworkIdle(page: Page, timeout: number = 5000) {
  await page.waitForLoadState("networkidle", { timeout });
}

export function generateTestId(prefix: string = "test"): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

export const test = base.extend<{ authenticatedPage: Page }>({
  authenticatedPage: async ({ page }, use) => {
    await mockAuthenticatedUser(page);
    await use(page);
  },
});

export const expect = baseExpect;

export const testData = {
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
  
  goLinks: [
    {
      id: "gl-1",
      alias: "docs",
      targetUrl: "https://docs.example.com",
      clicks: 150,
    },
    {
      id: "gl-2",
      alias: "wiki",
      targetUrl: "https://wiki.example.com",
      clicks: 89,
    },
  ],
  
  persons: [
    {
      id: "p-1",
      email: "john@example.com",
      name: "John Smith",
      slackId: "U123",
      googleId: null,
      msGraphId: null,
    },
    {
      id: "p-2",
      email: "sarah@example.com",
      name: "Sarah Johnson",
      slackId: null,
      googleId: "G456",
      msGraphId: "M789",
    },
  ],
};
