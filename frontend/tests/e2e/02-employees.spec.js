import { expect, test } from '@playwright/test'
import { loginAs } from './helpers.js'

async function openAddEmployeeForm(page) {
  // Dev Mock อาจล็อกอินให้อัตโนมัติ (หน้า /login พาไปหน้าแรกทันที) จึงล็อกอินเฉพาะเมื่อหน้าล็อกอินแสดงอยู่
  await page.goto('/login')
  await page.waitForLoadState('networkidle')
  if (await page.locator('input[type="email"]').isVisible()) {
    await loginAs(page, 'sa.demo@example.com')
  }
  await page.goto('/admin/employees')
  const addBtn = page.getByRole('button', { name: /เพิ่มพนักงาน|Add Employee/i }).first()
  await expect(addBtn).toBeVisible()
  await addBtn.click()
  // ปุ่มเปิดเมนูเลือกประเภท รายการแรกคือพนักงานประจำ (21 ธ.ค. 2569)
  await page.getByRole('menuitem').first().click()
  const form = page.getByRole('region', { name: /ฟอร์มเพิ่มพนักงานใหม่|Add new employee form/i })
  await expect(form).toBeVisible()
  return form
}

// เปิดหน้าต่างรายละเอียดของพนักงานคนแรกที่มีปุ่มตาม actionName (Super admin และตนเองไม่มีปุ่มลบหรือย้าย)
async function openDetailWithAction(page, actionName) {
  const rows = page.locator('tbody tr').filter({ has: page.locator('.mono') })
  await expect(rows.first()).toBeVisible()
  const count = await rows.count()
  for (let i = 0; i < count; i += 1) {
    const row = rows.nth(i)
    const code = (await row.locator('.mono').first().innerText()).trim()
    await row.getByRole('button', { name: /ดู \/ แก้ไข|ดูข้อมูล|View|Edit/i }).first().click()
    const detail = page.getByRole('dialog')
    await expect(detail).toBeVisible()
    await expect(detail.locator('.data-table__state')).toHaveCount(0)
    // ปุ่มย้ายบริษัท ลาออก และลบถาวร อยู่ในแท็บสถานะพนักงาน (25 ธ.ค. 2569)
    await expect(detail.getByRole('tab').first()).toBeVisible()
    const statusTab = detail.getByRole('tab', { name: /^สถานะพนักงาน$|^Status$/ })
    if (await statusTab.count()) {
      await statusTab.click()
      const button = detail.getByRole('button', { name: actionName })
      if (await button.count()) return { code, button }
    }
    await page.keyboard.press('Escape')
    await expect(detail).toHaveCount(0)
  }
  throw new Error(`ไม่พบพนักงานที่มีปุ่ม ${actionName}`)
}

test.describe('Flow 2: Employees & Add Employee form', () => {
  test('moves through every step without filling any field', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await expect(form.getByLabel(/^อีเมลบริษัท|^Company Email|^Work Email/i)).toBeVisible()
    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await expect(form.getByRole('button', { name: /บันทึกพนักงาน|Save Employee/i })).toBeVisible()
  })

  test('saves a completely blank form without an account or invitation', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await form.getByRole('button', { name: /บันทึกพนักงาน|Save Employee/i }).click()

    // ไม่บังคับกรอกช่องใด: ไม่มีข้อความแจ้งช่องว่าง และ pop up บอกว่าไม่มีอีเมลจึงยังไม่ส่งคำเชิญ
    await expect(form.locator('.form-field__error')).toHaveCount(0)
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'))
    await expect(dialog).toContainText(/ยังไม่ได้ระบุอีเมลบริษัท|No company email has been entered/)
    await dialog.getByRole('button', { name: /^บันทึกพนักงาน$|^Save Employee$/ }).click()

    await expect(form).toBeHidden()
    await expect(page.getByText(/ยังไม่ได้สร้างบัญชีผู้ใช้/)).toBeVisible()
  })

  test('saving a value in the wrong format still returns to that step', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByLabel(/^เลขประจำตัวประชาชน|^National ID/i).fill('12345')
    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await form.getByRole('button', { name: /บันทึกพนักงาน|Save Employee/i }).click()
    await expect(form.getByText(/มีรูปแบบไม่ถูกต้อง|invalid format/i)).toBeVisible()
    await expect(form.getByLabel(/^เลขประจำตัวประชาชน|^National ID/i)).toBeVisible()
  })

  test('paste pop up distributes details to matching fields and lists them under the steps', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByRole('button', { name: /วางข้อมูลรวม|Paste All Details/i }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    // ข้อความที่ไม่มีข้อมูลตรงช่องใด: แจ้งในหน้าต่างและยังไม่ปิด
    await dialog.getByLabel(/ข้อมูลพนักงานทั้งหมด|All employee details/i).fill('สวัสดีครับ')
    await dialog.getByRole('button', { name: /กระจายข้อมูลลงฟอร์ม|Fill the Form/i }).click()
    await expect(dialog.getByRole('status')).toBeVisible()

    await dialog.getByLabel(/ข้อมูลพนักงานทั้งหมด|All employee details/i).fill(
      'ชื่อ-นามสกุล: นาย สมชาย ใจดี\nเลขบัตรประชาชน: 1-2345-67890-12-3\nเบอร์โทร: 081-234-5678',
    )
    await dialog.getByRole('button', { name: /กระจายข้อมูลลงฟอร์ม|Fill the Form/i }).click()
    await expect(dialog).toBeHidden()

    // คำนำหน้า เพศ (จากคำนำหน้า) ชื่อ นามสกุล เลขบัตร เบอร์โทร = 6 ช่อง แจ้งใต้แถบขั้นตอน
    const summary = form.getByRole('status').filter({ hasText: /6/ })
    await expect(summary).toBeVisible()
    await expect(summary).toContainText(/เลขประจำตัวประชาชน|National ID/)
    await expect(summary).toContainText(/เบอร์โทรศัพท์มือถือ|Mobile Phone/)

    await expect(form.getByLabel(/^ชื่อ \(ภาษาไทย\)|^First Name \(Thai\)/i)).toHaveValue('สมชาย')
    await expect(form.getByLabel(/^นามสกุล \(ภาษาไทย\)|^Last Name \(Thai\)/i)).toHaveValue('ใจดี')
    await expect(form.getByLabel(/^เลขประจำตัวประชาชน|^National ID/i)).toHaveValue('1234567890123')
    await expect(form.getByLabel(/^ชื่อ \(ภาษาอังกฤษ\)|^First Name \(English\)/i)).toHaveValue('')

    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await expect(form.getByLabel(/^เบอร์โทรศัพท์มือถือ|^Mobile Phone/i)).toHaveValue('0812345678')
  })

  test('paste pop up accepts details written as sentences', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByRole('button', { name: /วางข้อมูลรวม|Paste All Details/i }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(/ข้อมูลพนักงานทั้งหมด|All employee details/i).fill(
      [
        'นายสมชาย ใจดี (Mr. Somchai Jaidee)',
        'ชื่อเล่นชาย เกิดวันที่ 12/03/2540',
        'เลขบัตรประชาชน 1-2345-67890-12-3',
        'เบอร์ 081-234-5678 อีเมล somchai@gmail.com',
        'ผู้ติดต่อฉุกเฉินคือ นางสมศรี ใจดี (มารดา) เบอร์ 089-876-5432',
      ].join('\n'),
    )
    await dialog.getByRole('button', { name: /กระจายข้อมูลลงฟอร์ม|Fill the Form/i }).click()
    await expect(dialog).toBeHidden()

    await expect(form.getByLabel(/^ชื่อ \(ภาษาไทย\)|^First Name \(Thai\)/i)).toHaveValue('สมชาย')
    await expect(form.getByLabel(/^ชื่อ \(ภาษาอังกฤษ\)|^First Name \(English\)/i)).toHaveValue('Somchai')
    await expect(form.getByLabel(/^ชื่อเล่น \(ภาษาไทย\)|^Nickname \(Thai\)/i)).toHaveValue('ชาย')
    await expect(form.getByLabel(/^เลขประจำตัวประชาชน|^National ID/i)).toHaveValue('1234567890123')

    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await expect(form.getByLabel(/^เบอร์โทรศัพท์มือถือ|^Mobile Phone/i)).toHaveValue('0812345678')
    await expect(form.getByLabel(/^อีเมลส่วนตัว|^Personal Email/i)).toHaveValue('somchai@gmail.com')
    await expect(form.getByLabel(/^ความสัมพันธ์|^Relationship/i)).toHaveValue('มารดา')
    await expect(form.getByLabel(/^เบอร์โทรศัพท์ติดต่อฉุกเฉิน|^Emergency Contact Phone/i)).toHaveValue('0898765432')
  })

  test('paste pop up recognises details without any labels', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByRole('button', { name: /วางข้อมูลรวม|Paste All Details/i }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(/ข้อมูลพนักงานทั้งหมด|All employee details/i).fill(
      [
        'นายสมชาย ใจดี',
        'Mr. Somchai Jaidee',
        'ชาย',
        '12/03/2540',
        '1-2345-67890-12-3',
        '081-234-5678',
        'somchai@gmail.com',
        '99/1 ถ.สุขุมวิท แขวงคลองเตย เขตคลองเตย กรุงเทพฯ 10110',
        'นางสมศรี ใจดี',
        'มารดา',
        '089-876-5432',
      ].join('\n'),
    )
    await dialog.getByRole('button', { name: /กระจายข้อมูลลงฟอร์ม|Fill the Form/i }).click()
    await expect(dialog).toBeHidden()

    // ที่อยู่นับ 5 ช่องย่อย รวมทั้งหมด 19 ช่อง
    const summary = form.getByRole('status').filter({ hasText: /19/ })
    await expect(summary).toBeVisible()
    await expect(summary).toContainText(/ที่อยู่ตามทะเบียนบ้าน|Registered Address/)

    await expect(form.getByLabel(/^ชื่อ \(ภาษาไทย\)|^First Name \(Thai\)/i)).toHaveValue('สมชาย')
    await expect(form.getByLabel(/^ชื่อ \(ภาษาอังกฤษ\)|^First Name \(English\)/i)).toHaveValue('Somchai')
    await expect(form.getByLabel(/^เลขประจำตัวประชาชน|^National ID/i)).toHaveValue('1234567890123')
    // "ชาย" ที่อยู่บรรทัดเดียวเป็นเพศ ไม่ใช่ชื่อเล่น
    await expect(form.getByLabel(/^ชื่อเล่น \(ภาษาไทย\)|^Nickname \(Thai\)/i)).toHaveValue('')

    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await expect(form.getByLabel(/^เบอร์โทรศัพท์มือถือ|^Mobile Phone/i)).toHaveValue('0812345678')
    await expect(form.getByLabel(/^ความสัมพันธ์|^Relationship/i)).toHaveValue('มารดา')
    await expect(form.getByLabel(/^เบอร์โทรศัพท์ติดต่อฉุกเฉิน|^Emergency Contact Phone/i)).toHaveValue('0898765432')
  })

  test('asks for confirmation before saving and sending the invitation', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByRole('button', { name: /วางข้อมูลรวม|Paste All Details/i }).click()
    const pasteDialog = page.getByRole('dialog')
    await pasteDialog.getByLabel(/ข้อมูลพนักงานทั้งหมด|All employee details/i).fill(
      [
        'ชื่อ-นามสกุล: นาย สมชาย ใจดี',
        'Name: Mr. Somchai Jaidee',
        'เลขบัตรประชาชน: 1-2345-67890-12-3',
        'วันเกิด: 12/03/2540',
        'อีเมลบริษัท: somchai.new@example.com',
        'อีเมลส่วนตัว: somchai@gmail.com',
        'เบอร์โทร: 081-234-5678',
        'ที่อยู่: 99/1 ถ.สุขุมวิท แขวงคลองเตย เขตคลองเตย กรุงเทพฯ 10110',
        'ผู้ติดต่อฉุกเฉิน: นางสมศรี ใจดี',
        'ความสัมพันธ์: มารดา',
        'เบอร์ฉุกเฉิน: 089-876-5432',
        'ทีม: ทีม Dev',
        'ตำแหน่ง: Frontend Developer',
        'วันเริ่มงาน: 01/01/2570',
      ].join('\n'),
    )
    await pasteDialog.getByRole('button', { name: /กระจายข้อมูลลงฟอร์ม|Fill the Form/i }).click()
    await expect(pasteDialog).toBeHidden()

    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    await form.getByRole('button', { name: /บันทึกพนักงาน|Save Employee/i }).click()

    const confirm = page.getByRole('dialog')
    await expect(confirm).toBeVisible()
    await expect(confirm).toContainText('somchai.new@example.com')

    // แก้ไขต่อ: ปิดหน้าต่างและยังไม่บันทึก
    await confirm.getByRole('button', { name: /แก้ไขต่อ|Keep Editing/i }).click()
    await expect(confirm).toBeHidden()
    await expect(form.getByRole('button', { name: /บันทึกพนักงาน|Save Employee/i })).toBeVisible()
  })

  test('caps National ID at 13 digits and phone numbers at 10 digits', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    const nationalId = form.getByLabel(/^เลขประจำตัวประชาชน|^National ID/i)
    await nationalId.fill('1-2345-67890-12-3999')
    await expect(nationalId).toHaveValue('1234567890123')

    await form.getByRole('button', { name: /^ถัดไป|^Next/i }).click()
    const phone = form.getByLabel(/^เบอร์โทรศัพท์มือถือ|^Mobile Phone/i)
    await phone.fill('081-234-5678999')
    await expect(phone).toHaveValue('0812345678')
    const emergencyPhone = form.getByLabel(/^เบอร์โทรศัพท์ติดต่อฉุกเฉิน|^Emergency Contact Phone/i)
    await emergencyPhone.fill('0898765432123')
    await expect(emergencyPhone).toHaveValue('0898765432')
  })

  test('warns before leaving a filled form: keep editing or continue', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByLabel(/^ชื่อ \(ภาษาไทย\)|^First Name \(Thai\)/i).fill('ทดสอบ')

    await form.getByRole('button', { name: /กลับไปรายชื่อพนักงาน|Back to Employees/i }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(/ข้อมูลทั้งหมดที่กรอกไว้จะหายไป|will be lost/i)

    // แก้ไขต่อ: อยู่ในฟอร์มเดิม ข้อมูลยังอยู่
    await dialog.getByRole('button', { name: /แก้ไขต่อ|Keep Editing/i }).click()
    await expect(dialog).toBeHidden()
    await expect(form.getByLabel(/^ชื่อ \(ภาษาไทย\)|^First Name \(Thai\)/i)).toHaveValue('ทดสอบ')

    // กดเมนูอื่นในแถบด้านข้างก็ต้องเตือนเช่นกัน
    await page.getByRole('navigation').getByRole('link').first().click()
    await expect(dialog).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/employees/)

    // ดำเนินการต่อ: ออกจากแบบฟอร์มและไปยังเมนูที่กด
    await dialog.getByRole('button', { name: /ดำเนินการต่อ|^Continue$/i }).click()
    await expect(dialog).toBeHidden()
    await expect(form).toBeHidden()
  })

  test('super admin deletes an employee permanently after typing the employee code', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByRole('button', { name: /กลับไปรายชื่อพนักงาน|Back to Employees/i }).click()

    // ปุ่มลบถาวรอยู่ในหน้าต่างรายละเอียดพนักงาน (ย้ายจากแถวในตาราง 17 ธ.ค. 2569)
    const { code, button: deleteBtn } = await openDetailWithAction(page, /^ลบถาวร$|^Delete$/)
    await deleteBtn.click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(/ย้อนกลับไม่ได้|cannot be undone/)
    const confirmBtn = dialog.getByRole('button', { name: /^ลบถาวร$|^Delete Permanently$/ })
    await expect(confirmBtn).toBeDisabled()

    // พิมพ์รหัสผิด ปุ่มยังกดไม่ได้ · พิมพ์ถูกจึงกดได้
    const codeInput = dialog.getByLabel(/พิมพ์รหัสพนักงาน|Type employee code/)
    await codeInput.fill('YES-WRONG')
    await expect(confirmBtn).toBeDisabled()
    await codeInput.fill(code)
    await confirmBtn.click()

    await expect(dialog).toBeHidden()
    await expect(page.getByText(new RegExp(`ลบพนักงาน ${code}`))).toBeVisible()
    await expect(page.locator('.mono', { hasText: new RegExp(`^${code}$`) })).toHaveCount(0)
  })

  test('transfers an employee to another company and keeps tenure (TR1)', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByRole('button', { name: /กลับไปรายชื่อพนักงาน|Back to Employees/i }).click()

    // ปุ่มย้ายบริษัทอยู่ในหน้าต่างรายละเอียดพนักงาน (ย้ายจากแถวในตาราง 17 ธ.ค. 2569)
    const { code, button: transferBtn } = await openDetailWithAction(page, /^ย้ายบริษัท$|^Transfer$/)
    await transferBtn.click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(/นับต่อเนื่อง|continue/)
    const confirmBtn = dialog.getByRole('button', { name: /ยืนยันการย้าย|Confirm Transfer/ })

    // ยังไม่เลือกบริษัท: แจ้งใต้ช่องและยังไม่ย้าย
    await confirmBtn.click()
    await expect(dialog).toContainText(/กรุณาเลือกบริษัทที่จะย้ายไป|select the destination company/)

    await dialog.getByLabel(/บริษัทที่จะย้ายไป|Destination company/).click()
    const options = page.getByRole('option')
    await expect(options.nth(1)).toBeVisible()
    // พนักงานคนแรกที่ย้ายได้ใน Dev Mock สังกัดบริษัทแรก จึงเลือกบริษัทสุดท้ายในรายการเป็นปลายทาง
    await options.last().click()
    await dialog.getByLabel(/หมายเหตุ|Note/).fill('ย้ายตามโครงการ')
    await confirmBtn.click()

    await expect(dialog).toBeHidden()
    await expect(page.getByText(new RegExp(`ย้าย ${code}`))).toBeVisible()
  })

  test('leaves an untouched form without a warning', async ({ page }) => {
    const form = await openAddEmployeeForm(page)
    await form.getByRole('button', { name: /กลับไปรายชื่อพนักงาน|Back to Employees/i }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(form).toBeHidden()
  })
})
