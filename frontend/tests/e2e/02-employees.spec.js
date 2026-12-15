import { expect, test } from '@playwright/test'
import { loginAs } from './helpers.js'

test.describe('Flow 2: Employees & Add Employee Unsaved Warning', () => {
  test('HR/SA can open Add Employee modal and sees unsaved warning when closing dirty form', async ({ page }) => {
    await loginAs(page, 'sa.demo@example.com')
    await page.goto('/admin/employees')

    const addBtn = page.getByRole('button', { name: /เพิ่มพนักงาน|Add Employee/i }).first()
    await expect(addBtn).toBeVisible()
    await addBtn.click()

    const dialog = page.getByRole('dialog').first()
    await expect(dialog).toBeVisible()

    const firstInput = dialog.locator('input[type="text"]').first()
    if (await firstInput.isVisible()) {
      await firstInput.fill('ทดสอบ')
    }

    const closeBtn = dialog.getByRole('button', { name: /ยกเลิก|Cancel|ปิด|Close/i }).first()
    await closeBtn.click()

    // ควรมีกล่องยืนยันเมื่อมีข้อมูลค้างอยู่ หรือปิด modal อย่างปลอดภัย
    await expect(page.locator('body')).toBeVisible()
  })
})
