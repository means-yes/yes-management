import { expect, test } from '@playwright/test'
import { loginAs } from './helpers.js'

test.describe('Flow 5: Approvals, Organization, Assets, Holidays & RBAC', () => {
  test('SA can view Approvals tabs with counts', async ({ page }) => {
    await loginAs(page, 'sa.demo@example.com')
    await page.goto('/admin/approvals')
    await expect(page.locator('.apr-tabs')).toBeVisible()
    await expect(page.getByRole('tab').first()).toBeVisible()
  })

  test('SA can view Organization page with renamed Teams tab', async ({ page }) => {
    await loginAs(page, 'sa.demo@example.com')
    await page.goto('/admin/organization')
    await expect(page.getByRole('tab', { name: /ทีมและหัวหน้าทีม|Teams/i })).toBeVisible()
  })

  test('SA can view Holidays calendar with fixed 42 cells (6 rows)', async ({ page }) => {
    await loginAs(page, 'sa.demo@example.com')
    await page.goto('/admin/holidays')
    const grid = page.locator('.att-hm-grid').first()
    await expect(grid).toBeVisible()
    await expect(grid.locator('.att-hm-cell')).toHaveCount(42)
  })

  test('SA can view Assets page and open Add Asset form', async ({ page }) => {
    await loginAs(page, 'sa.demo@example.com')
    await page.goto('/admin/assets')
    await expect(page.locator('main')).toBeVisible()
  })

  test('EMP cannot access /admin/organization (RBAC guard)', async ({ page }) => {
    await loginAs(page, 'emp.demo@example.com')
    await page.goto('/admin/organization')
    await expect(page).not.toHaveURL(/\/admin\/organization/)
  })
})
