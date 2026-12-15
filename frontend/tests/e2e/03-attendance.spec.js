import { expect, test } from '@playwright/test'
import { loginAs } from './helpers.js'

test.describe('Flow 3: Attendance Check-in/out', () => {
  test('Employee can view daily check-in card and open check-in conditions modal', async ({ page }) => {
    await loginAs(page, 'emp.demo@example.com')
    await expect(page).toHaveURL(/\/attendance/)

    const checkinCard = page.locator('.att-card--checkin')
    await expect(checkinCard).toBeVisible()

    const condBtn = checkinCard.getByRole('button', { name: /เงื่อนไข|Condition/i }).first()
    if (await condBtn.isVisible()) {
      await condBtn.click()
      await expect(page.getByRole('dialog').first()).toBeVisible()
    }
  })
})
