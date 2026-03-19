# E2E Testing with Playwright

This directory contains end-to-end tests for the Gruveon web application using [Playwright](https://playwright.dev/).

## Getting Started

### Prerequisites

1. Install Playwright browsers (one-time setup):
   ```bash
   pnpm exec playwright install
   ```

### Running Tests

```bash
# Run all tests
pnpm test:e2e

# Run tests with UI mode (recommended for debugging)
pnpm test:e2e:ui

# Run tests in headed mode (see the browser)
pnpm test:e2e:headed

# Run tests in debug mode
pnpm test:e2e:debug

# View the test report
pnpm test:e2e:report
```

## Test Structure

```
e2e/
├── fixtures/
│   └── test-utils.ts    # Shared test utilities and helpers
├── auth.spec.ts         # Authentication tests (login, signup, password reset)
├── dashboard.spec.ts    # Dashboard tests
├── settings.spec.ts     # Settings pages tests
├── workflows.spec.ts    # Workflow management tests
├── connectors.spec.ts   # Connectors and collections tests
├── analytics.spec.ts    # Analytics and cost tracking tests
└── README.md            # This file
```

## Writing Tests

### Basic Test Structure

```typescript
import { test, expect } from "@playwright/test";

test.describe("Feature Name", () => {
  test.beforeEach(async ({ page }) => {
    // Setup before each test
  });

  test("should do something", async ({ page }) => {
    await page.goto("/some-page");
    await expect(page.getByRole("button")).toBeVisible();
  });
});
```

### Using Test Utilities

```typescript
import { test, expect, mockAuthenticatedUser, mockApiResponse } from "./fixtures/test-utils";

test("authenticated test", async ({ page }) => {
  await mockAuthenticatedUser(page);
  await mockApiResponse(page, "**/api/v1/data", { data: [] });
  
  await page.goto("/dashboard");
  // ...
});
```

### API Mocking

Tests mock API responses to run independently of the backend:

```typescript
await page.route("**/api/v1/workflows", async (route) => {
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ workflows: [] }),
  });
});
```

## Configuration

Playwright is configured in `playwright.config.ts`:

- **Test directory**: `./e2e`
- **Base URL**: `http://localhost:3001`
- **Browsers**: Chromium, Firefox, WebKit, Mobile Chrome, Mobile Safari
- **Reports**: HTML report in `playwright-report/`
- **Screenshots**: On failure only
- **Videos**: Retained on failure
- **Traces**: On first retry

## CI/CD Integration

For CI environments, tests run with:
- Single worker
- 2 retries on failure
- Strict mode (forbid `.only`)

Set `PLAYWRIGHT_BASE_URL` environment variable if the app runs on a different URL.

## Debugging Tips

1. **Use UI mode** for interactive debugging:
   ```bash
   pnpm test:e2e:ui
   ```

2. **Use debug mode** for step-by-step execution:
   ```bash
   pnpm test:e2e:debug
   ```

3. **Check traces** in the HTML report for failed tests

4. **Use `page.pause()`** to pause execution:
   ```typescript
   await page.pause(); // Opens Playwright Inspector
   ```

5. **Use `--headed`** to see the browser during tests

## Best Practices

1. **Use role selectors** when possible:
   ```typescript
   page.getByRole("button", { name: /submit/i })
   ```

2. **Use test IDs** for complex components:
   ```typescript
   page.getByTestId("workflow-canvas")
   ```

3. **Mock external dependencies** to make tests deterministic

4. **Keep tests independent** - each test should work in isolation

5. **Use meaningful test names** that describe the expected behavior
