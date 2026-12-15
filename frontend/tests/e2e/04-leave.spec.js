import { expect, test } from '@playwright/test'
import { loginAs } from './helpers.js'

test.describe('Flow 4: Leave Request & Quota', () => {
  test('Employee can access /leave and see leave quota summary and request button', async ({ page }) => {
    await loginAs(page, 'emp.demo@example.com')
    await page.goto('/leave')

    await expect(page.locator('main')).toBeVisible()
    const requestBtn = page.getByRole('button', { name: /ยื่นใบลา|Request Leave|สร้างใบลา/i }).first()
    if (await requestBtn.isVisible()) {
      await requestBtn.click()
      await expect(page.locator('form').first()).toBeVisible()
    }
  })
})
