import { expect, test } from '@playwright/test'
import { loginAs } from './helpers.js'

// ตัวกรองแท็บทีมและแท็บตำแหน่งในหน้าโครงสร้างองค์กร (17 ธ.ค. 2569)
// ใช้ข้อมูลสมมติของ Dev Mock ใน src/api/organization.js

async function openOrganization(page) {
  // Dev Mock อาจล็อกอินให้อัตโนมัติ จึงล็อกอินเฉพาะเมื่อหน้าล็อกอินแสดงอยู่ (แบบเดียวกับ 02-employees)
  await page.goto('/login')
  await page.waitForLoadState('networkidle')
  if (await page.locator('input[type="email"]').isVisible()) {
    await loginAs(page, 'sa.demo@example.com')
  }
  await page.goto('/admin/organization')
  await expect(page.getByRole('tab').first()).toBeVisible()
}

const filters = (page) => page.getByRole('search', { name: /ตัวกรองข้อมูลในแท็บนี้|Filters for this tab/ })
const tableRows = (page) => page.locator('.data-table__row')

// ช่องเลือกในแถบตัวกรองตั้งชื่อตามหัวข้อ (aria-label คงที่) จึงหาจากชื่อช่องได้เสมอไม่ว่าเลือกค่าใดอยู่
async function pickFilter(page, selectName, optionName) {
  await filters(page).getByRole('button', { name: selectName }).click()
  await page.getByRole('option', { name: optionName }).click()
}

async function pickCompany(page, optionName) {
  await page.getByRole('button', { name: /^บริษัท$|^Company$/ }).click()
  await page.getByRole('option', { name: optionName }).click()
}

test.describe('Flow 6: Organization tab filters', () => {
  test('companies and check-in tabs have no tab filter bar', async ({ page }) => {
    await openOrganization(page)
    await expect(tableRows(page)).toHaveCount(3)
    await expect(filters(page)).toHaveCount(0)
    await page.getByRole('tab', { name: /จุด Check-in|Check-in Points/ }).click()
    await expect(page.locator('.loc-item')).toHaveCount(3)
    await expect(filters(page)).toHaveCount(0)
  })

  test('filters teams by lead, members and text, in the same row as the add button', async ({ page }) => {
    await openOrganization(page)
    await page.getByRole('tab', { name: /ทีมและหัวหน้าทีม|Teams & Team Leads/ }).click()
    await expect(tableRows(page)).toHaveCount(6)

    // แถบตัวกรองอยู่ในกลุ่มเดียวกับปุ่มเพิ่มทีม
    const headActions = page.locator('.card-head .org-head-actions')
    await expect(headActions.getByRole('search')).toBeVisible()
    await expect(headActions.getByRole('button', { name: /เพิ่มทีม|Add Team/i })).toBeVisible()

    const leadSelect = /^หัวหน้าทีม \(Team Lead|^Team Lead \(Same Company\)$/
    await pickFilter(page, leadSelect, /ยังไม่มีหัวหน้าทีม|No team lead yet/)
    await expect(tableRows(page)).toHaveCount(1)
    await expect(tableRows(page).first()).toContainText('ทีม QA')
    await expect(page.getByRole('tab', { selected: true })).toContainText('1')

    await pickFilter(page, leadSelect, /^มีหัวหน้าทีม$|^Has a team lead$/)
    await pickFilter(page, /^จำนวนสมาชิก$|^Members$/, /^มีสมาชิก$|^Has members$/)
    await filters(page).getByRole('searchbox').fill('dev')
    await expect(tableRows(page)).toHaveCount(2)

    // ค้นหาด้วยชื่อหัวหน้าทีม
    await filters(page).getByRole('searchbox').fill('นภา')
    await expect(tableRows(page)).toHaveCount(1)
    await expect(tableRows(page).first()).toContainText('ทีม Design')

    // ตัวกรองคงอยู่เมื่อสลับแท็บไปแล้วกลับมา
    await page.getByRole('tab', { name: /บริษัทและสาขา|Companies & Branches/ }).click()
    await page.getByRole('tab', { name: /ทีมและหัวหน้าทีม|Teams & Team Leads/ }).click()
    await expect(filters(page).getByRole('searchbox')).toHaveValue('นภา')
    await expect(tableRows(page)).toHaveCount(1)

    await filters(page).getByRole('button', { name: /ล้างตัวกรอง|Clear filters/ }).click()
    await expect(tableRows(page)).toHaveCount(6)
  })

  test('filters positions by usage together with the company filter', async ({ page }) => {
    await openOrganization(page)
    await page.getByRole('tab', { name: /^ตำแหน่งงาน|^Positions/ }).click()
    await expect(tableRows(page)).toHaveCount(8)

    const usageSelect = /^พนักงานที่ใช้อยู่$|^Employees$/
    await pickFilter(page, usageSelect, /ยังไม่มีพนักงานใช้|Not used yet/)
    await expect(tableRows(page)).toHaveCount(1)
    await expect(tableRows(page).first()).toContainText('Product Owner')

    await pickFilter(page, usageSelect, /มีพนักงานใช้อยู่|In use/)
    await pickCompany(page, /สำนักงานใหญ่ \(อโศก\)/)
    await expect(tableRows(page)).toHaveCount(2)

    await filters(page).getByRole('searchbox').fill('ไม่มีตำแหน่งนี้')
    await expect(page.getByText(/ไม่พบรายการที่ตรงกับตัวกรอง|No items match the filters/)).toBeVisible()
  })
})
