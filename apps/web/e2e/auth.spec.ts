import { test, expect } from "@playwright/test";

test.describe("Authentication", () => {
  test("should display login page", async ({ page }) => {
    await page.goto("/login");
    
    await expect(page).toHaveTitle(/Gruveon|Login/i);
    await expect(page.getByRole("heading", { name: /sign in|log in/i })).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/password/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /sign in|log in/i })).toBeVisible();
  });

  test("should show validation errors for empty form", async ({ page }) => {
    await page.goto("/login");
    
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    
    await expect(page.getByText(/email.*required|enter.*email/i)).toBeVisible();
  });

  test("should show validation error for invalid email", async ({ page }) => {
    await page.goto("/login");
    
    await page.getByLabel(/email/i).fill("invalid-email");
    await page.getByLabel(/password/i).fill("password123");
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    
    await expect(page.getByText(/valid email|invalid email/i)).toBeVisible();
  });

  test("should navigate to signup page", async ({ page }) => {
    await page.goto("/login");
    
    const signupLink = page.getByRole("link", { name: /sign up|create account|register/i });
    await expect(signupLink).toBeVisible();
    await signupLink.click();
    
    await expect(page).toHaveURL(/signup/);
  });

  test("should navigate to forgot password page", async ({ page }) => {
    await page.goto("/login");
    
    const forgotLink = page.getByRole("link", { name: /forgot.*password|reset.*password/i });
    await expect(forgotLink).toBeVisible();
    await forgotLink.click();
    
    await expect(page).toHaveURL(/forgot-password/);
  });

  test("signup page should display registration form", async ({ page }) => {
    await page.goto("/signup");
    
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/password/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /sign up|register|create/i })).toBeVisible();
  });

  test("forgot password page should display email input", async ({ page }) => {
    await page.goto("/forgot-password");
    
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /reset|send|submit/i })).toBeVisible();
  });
});
