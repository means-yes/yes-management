import { expect, test } from '@playwright/test'
import { loginAs } from './helpers.js'

test.describe('Flow 1: Authentication & Language', () => {
  test('Login page renders Remember me and allows switching TH/EN', async ({ page }) => {
    await page.goto('/login')
    await expect(page.locator('input[type="email"]')).toBeVisible()
    await expect(page.locator('input[type="password"]')).toBeVisible()
    await expect(page.locator('input[type="checkbox"]').first()).toBeVisible()

    const langBtn = page.getByRole('button', { name: /EN|TH/i }).first()
    if (await langBtn.isVisible()) {
      await langBtn.click()
      await expect(page.locator('input[type="email"]')).toBeVisible()
    }
  })

  test('EMP role redirects to /attendance after login', async ({ page }) => {
    await loginAs(page, 'emp.demo@example.com', { remember: true })
    await expect(page).toHaveURL(/\/attendance/)
  })

  test('SA role logs in successfully and can view Dashboard', async ({ page }) => {
    await loginAs(page, 'sa.demo@example.com')
    await page.goto('/admin/dashboard')
    await expect(page.locator('.dash-page')).toBeVisible()
  })
})
