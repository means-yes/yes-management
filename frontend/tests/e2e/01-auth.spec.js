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

  test('Remember me fills only the email next time and unticking forgets it', async ({ page }) => {
    const logoutBtn = page.getByRole('button', { name: /ออกจากระบบ|Log ?out|Sign ?out/i }).first()
    const emailInput = page.locator('input[type="email"]')
    const passwordInput = page.locator('#login-password')
    await page.goto('/login')
    await page.evaluate(() => window.localStorage.removeItem('yes.login.rememberedEmail'))
    // Dev Mock เข้าระบบให้อัตโนมัติ (หน้า /login พาไปหน้าแรก) จึงออกจากระบบก่อน
    await expect(emailInput.or(logoutBtn)).toBeVisible()
    if (!(await emailInput.isVisible())) await logoutBtn.click()
    await expect(emailInput).toHaveValue('')

    await emailInput.fill('emp.demo@example.com')
    await page.locator('input[type="password"]').fill('DemoPass123!')
    await page.locator('#login-remember').check()
    await page.locator('button[type="submit"]').click()
    await expect(page).not.toHaveURL(/\/login$/)

    // เก็บเฉพาะอีเมล ไม่มีรหัสผ่านใน localStorage
    const stored = await page.evaluate(() => JSON.stringify(window.localStorage))
    expect(stored).toContain('emp.demo@example.com')
    expect(stored).not.toContain('DemoPass123!')

    // กลับมาหน้า login: เติมอีเมลและติ๊กไว้ ช่องรหัสผ่านว่างให้กรอกเอง
    await logoutBtn.click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(emailInput).toHaveValue('emp.demo@example.com')
    await expect(passwordInput).toHaveValue('')
    await expect(page.locator('#login-remember')).toBeChecked()

    // เอาติ๊กออกแล้วเข้าระบบ: ลืมอีเมลที่เก็บไว้
    await passwordInput.fill('DemoPass123!')
    await page.locator('#login-remember').uncheck()
    await page.locator('button[type="submit"]').click()
    await expect(page).not.toHaveURL(/\/login$/)
    expect(await page.evaluate(() => window.localStorage.getItem('yes.login.rememberedEmail'))).toBeNull()

    await logoutBtn.click()
    await expect(emailInput).toHaveValue('')
    await expect(passwordInput).toHaveValue('')
  })

  test('SA role logs in successfully and can view Dashboard', async ({ page }) => {
    await loginAs(page, 'sa.demo@example.com')
    await page.goto('/admin/dashboard')
    await expect(page.locator('.dash-page')).toBeVisible()
  })
})
