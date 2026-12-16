import { expect } from '@playwright/test'

/**
 * ล็อกอินผ่านหน้า /login ด้วยบัญชี Dev Mock (ไม่มีข้อมูลพนักงานจริง)
 */
export async function loginAs(page, email, { remember = false } = {}) {
  await page.goto('/login')
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill('DemoPass123!')
  if (remember) {
    const checkbox = page.locator('input[type="checkbox"]').first()
    if (await checkbox.isVisible()) {
      await checkbox.check()
    }
  }
  await page.locator('button[type="submit"]').click()
  await expect(page).not.toHaveURL(/\/login$/)
}
