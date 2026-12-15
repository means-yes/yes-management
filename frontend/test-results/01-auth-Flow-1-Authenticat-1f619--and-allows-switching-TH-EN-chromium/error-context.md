# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: 01-auth.spec.js >> Flow 1: Authentication & Language >> Login page renders Remember me and allows switching TH/EN
- Location: tests\e2e\01-auth.spec.js:5:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('input[type="email"]')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('input[type="email"]') with timeout 5000ms
  - waiting for locator('input[type="email"]')

```

```yaml
- link "Skip to main content":
  - /url: "#main-content"
- complementary "Main navigation":
  - link "Yes Web Yes Web Management":
    - /url: /admin/dashboard
    - img "Yes Web"
    - text: Yes Web Management
  - group "Switch view mode":
    - button "Personal"
    - button "Admin" [pressed]
  - navigation:
    - text: Overview
    - list:
      - listitem:
        - link "Dashboard":
          - /url: /admin/dashboard
    - text: Management
    - list:
      - listitem:
        - link "Approvals 6":
          - /url: /admin/approvals
      - listitem:
        - link "Employees":
          - /url: /admin/employees
      - listitem:
        - link "Employee Attendance":
          - /url: /admin/attendance
      - listitem:
        - link "Probation 4":
          - /url: /admin/probation
      - listitem:
        - link "Assets":
          - /url: /admin/assets
      - listitem:
        - link "Holidays":
          - /url: /admin/holidays
      - listitem:
        - link "Monthly Reports":
          - /url: /admin/reports
      - listitem:
        - link "User Accounts & Roles":
          - /url: /admin/users
      - listitem:
        - link "Organization":
          - /url: /admin/organization
    - text: System
    - list:
      - listitem:
        - link "Notifications":
          - /url: /admin/notifications
      - listitem:
        - link "System Settings CEO":
          - /url: /admin/settings
      - listitem:
        - link "Audit Log CEO":
          - /url: /admin/audit-log
  - button "Log out"
- main:
  - heading "Dashboard" [level=1]
  - text: Workforce overview, attendance, leave summary, and quota tracking
  - group "Language switcher":
    - button "EN" [pressed]
    - button "TH"
  - text: สมชาย บริหาร (ตัวอย่าง)
  - status:
    - paragraph: Data as of 10/12/2026
    - paragraph: Updated 09:21:00
  - text: View Date
  - textbox "View Date":
    - /placeholder: dd/mm/yyyy
    - text: 10/12/2026
  - button "เลือกวันที่"
  - 'button "Company: All Companies"': All Companies
  - region "Action Required Today":
    - heading "Action Required Today" [level=2]
    - paragraph: Urgent daily items within your permission scope
    - link "Go to Approvals":
      - /url: /admin/approvals
    - link "Leave & Time Correction Requests Pending Leave 4 · Time corrections 2 · Must be fully approved before the monthly report 6 request(s)":
      - /url: /admin/approvals
    - 'link "Probation Ending Soon 15-day round: 1 people · 119-day round: 1 people 4 people"':
      - /url: /admin/probation
    - 'link "บัญชีรอยืนยันอีเมลและวันเกิดใกล้ถึง ยังไม่ยืนยันอีเมล 1 บัญชี · วันเกิดในอีก 2 วัน: 1 คน 4 รายการ"':
      - /url: /admin/users
  - region "Team Status (Today)":
    - button "On Time 40 / 50 Check-in ≤ 09:30"
    - button "Late (Today) 3 Within late window"
    - button "Half-day Absent 1 Check-in ≥ 09:40"
    - button "On Leave (Today) 4 Approved (Full/Half day)"
    - button "Not Checked In / Absent 2 Awaiting check-in or end of day"
  - region "Team Status (Today)":
    - heading "Team Status (Today)" [level=2]
    - paragraph: Click any KPI card above to filter teams and employees
    - text: "On Time Late Half-day Leave Not In Showing: All"
    - table:
      - rowgroup:
        - row "Team / Lead Status Breakdown Summary Total":
          - columnheader "Team / Lead"
          - columnheader "Status Breakdown"
          - columnheader "Summary"
          - columnheader "Total"
      - rowgroup:
        - 'row "ทีม Dev กิตติพงษ์ รุ่งเรือง ทีม Dev · On Time: 9 (75%) ทีม Dev · Late: 1 (8%) ทีม Dev · Half-day: 1 (8%) ทีม Dev · Leave: 1 (8%) On Time 9 Late 1 Half-day 1 Leave 1 12 people"':
          - cell "ทีม Dev กิตติพงษ์ รุ่งเรือง":
            - strong: ทีม Dev
            - text: กิตติพงษ์ รุ่งเรือง
          - 'cell "ทีม Dev · On Time: 9 (75%) ทีม Dev · Late: 1 (8%) ทีม Dev · Half-day: 1 (8%) ทีม Dev · Leave: 1 (8%)"'
          - cell "On Time 9 Late 1 Half-day 1 Leave 1"
          - cell "12 people":
            - strong: 12 people
        - 'row "ทีม Design นภาพร แสงใส ทีม Design · On Time: 6 (75%) ทีม Design · Late: 1 (13%) ทีม Design · Leave: 1 (13%) On Time 6 Late 1 Leave 1 8 people"':
          - cell "ทีม Design นภาพร แสงใส":
            - strong: ทีม Design
            - text: นภาพร แสงใส
          - 'cell "ทีม Design · On Time: 6 (75%) ทีม Design · Late: 1 (13%) ทีม Design · Leave: 1 (13%)"'
          - cell "On Time 6 Late 1 Leave 1"
          - cell "8 people":
            - strong: 8 people
        - 'row "ทีม Marketing ชนาธิป สร้างสรรค์ ทีม Marketing · On Time: 5 (71%) ทีม Marketing · Leave: 1 (14%) ทีม Marketing · Not In: 1 (14%) On Time 5 Leave 1 Not In 1 7 people"':
          - cell "ทีม Marketing ชนาธิป สร้างสรรค์":
            - strong: ทีม Marketing
            - text: ชนาธิป สร้างสรรค์
          - 'cell "ทีม Marketing · On Time: 5 (71%) ทีม Marketing · Leave: 1 (14%) ทีม Marketing · Not In: 1 (14%)"'
          - cell "On Time 5 Leave 1 Not In 1"
          - cell "7 people":
            - strong: 7 people
        - 'row "ทีม HR & Admin สมหญิง ใจดี ทีม HR & Admin · On Time: 5 (100%) On Time 5 5 people"':
          - cell "ทีม HR & Admin สมหญิง ใจดี":
            - strong: ทีม HR & Admin
            - text: สมหญิง ใจดี
          - 'cell "ทีม HR & Admin · On Time: 5 (100%)"'
          - cell "On Time 5"
          - cell "5 people":
            - strong: 5 people
        - 'row "ทีม Dev ปิยะวัฒน์ เจริญศรี ทีม Dev · On Time: 8 (80%) ทีม Dev · Late: 1 (10%) ทีม Dev · Leave: 1 (10%) On Time 8 Late 1 Leave 1 10 people"':
          - cell "ทีม Dev ปิยะวัฒน์ เจริญศรี":
            - strong: ทีม Dev
            - text: ปิยะวัฒน์ เจริญศรี
          - 'cell "ทีม Dev · On Time: 8 (80%) ทีม Dev · Late: 1 (10%) ทีม Dev · Leave: 1 (10%)"'
          - cell "On Time 8 Late 1 Leave 1"
          - cell "10 people":
            - strong: 10 people
        - 'row "ทีม Marketing สุธิดา พัฒนา ทีม Marketing · On Time: 7 (88%) ทีม Marketing · Not In: 1 (13%) On Time 7 Not In 1 8 people"':
          - cell "ทีม Marketing สุธิดา พัฒนา":
            - strong: ทีม Marketing
            - text: สุธิดา พัฒนา
          - 'cell "ทีม Marketing · On Time: 7 (88%) ทีม Marketing · Not In: 1 (13%)"'
          - cell "On Time 7 Not In 1"
          - cell "8 people":
            - strong: 8 people
    - heading "Attendance Ranking Summary" [level=3]
    - paragraph: Top cumulative early check-ins and late arrivals by period
    - group "Attendance Ranking Summary":
      - button "Weekly" [pressed]
      - button "Monthly"
    - heading "Most Cumulative Early Check-ins Weekly" [level=4]
    - list:
      - listitem: 1 กิตติพงษ์ รุ่งเรือง YES104 · ทีม Dev · 09:05 5 times
      - listitem: 2 ปิยะวัฒน์ เจริญศรี YES701 · ทีม Dev · 09:12 4 times
      - listitem: 3 นภาพร แสงใส YES309 · ทีม Design · 09:16 4 times
    - heading "Most Cumulative Late Arrivals Weekly" [level=4]
    - list:
      - listitem: 1 สมชาย ตัวอย่าง YES218 · ทีม Dev · 09:36 3 times
      - listitem: 2 มณี ทดสอบ YES521 · ทีม Design · 09:35 2 times
  - region "Monthly Attendance Rate (%)":
    - heading "Monthly Attendance Rate (%)" [level=2]
    - paragraph: Past 6 months · Excluding resigned employees (Default)
    - text: View
    - combobox "View":
      - option "Company-wide" [selected]
      - option "By Team"
      - option "Individual"
    - checkbox "Include resigned"
    - text: Include resigned
    - group "Monthly Attendance Rate (%)":
      - button "3M"
      - button "6M" [pressed]
      - button "9M"
      - button "12M"
    - text: 93% ก.ค. 95% ส.ค. 92% ก.ย. 94% ต.ค. 96% พ.ย. 93% ธ.ค.
    - heading "Late Watchlist" [level=2]
    - paragraph: Every 3 accumulated lates count as 1 half-day absence
    - text: 4 people
    - table:
      - rowgroup:
        - row "Employee Team Accumulated Action":
          - columnheader "Employee"
          - columnheader "Team"
          - columnheader "Accumulated"
          - columnheader "Action"
      - rowgroup:
        - row "สมชาย ตัวอย่าง ทีม Dev 3 · 1 absent Inspect":
          - cell "สมชาย ตัวอย่าง":
            - strong: สมชาย ตัวอย่าง
          - cell "ทีม Dev"
          - cell "3 · 1 absent"
          - cell "Inspect":
            - button "Inspect"
        - row "พิมพ์ชนก ดีงาม ทีม Marketing 2 · 0 absent Inspect":
          - cell "พิมพ์ชนก ดีงาม":
            - strong: พิมพ์ชนก ดีงาม
          - cell "ทีม Marketing"
          - cell "2 · 0 absent"
          - cell "Inspect":
            - button "Inspect"
        - row "มณี ทดสอบ ทีม Design 2 · 0 absent Inspect":
          - cell "มณี ทดสอบ":
            - strong: มณี ทดสอบ
          - cell "ทีม Design"
          - cell "2 · 0 absent"
          - cell "Inspect":
            - button "Inspect"
        - row "อรอนงค์ มั่นคง ทีม Marketing 2 · 0 absent Inspect":
          - cell "อรอนงค์ มั่นคง":
            - strong: อรอนงค์ มั่นคง
          - cell "ทีม Marketing"
          - cell "2 · 0 absent"
          - cell "Inspect":
            - button "Inspect"
    - text: Upcoming Events
    - list:
      - listitem: "วันหยุดถัดไป: 10 ธ.ค. 2569 วันรัฐธรรมนูญ"
      - listitem: "วันเกิดใกล้ถึง: นภาพร แสงใส (อีก 2 วัน)"
  - region "Leave Quotas":
    - heading "Leave Quotas" [level=2]
    - paragraph: Filtered by your current role scope
    - link "Leave Policy":
      - /url: /leave
    - text: Search name or employee code...
    - searchbox "Search name or employee code..."
    - text: Team
    - combobox "Team":
      - option "All Teams" [selected]
      - option "ทีม Design"
      - option "ทีม Dev"
      - option "ทีม HR & Admin"
      - option "ทีม Marketing"
      - option "ผู้บริหาร"
    - text: Role
    - combobox "Role":
      - option "All Roles" [selected]
      - option "Admin · Director"
      - option "Employee"
      - option "HR · Manager"
      - option "Lead · Team Lead"
      - option "Super Admin · CEO"
    - text: Eligibility
    - combobox "Eligibility":
      - option "All Eligibility" [selected]
      - option "Standard"
      - option "Pre-Probation (15d)"
      - option "Probation (119d)"
    - table:
      - rowgroup:
        - row "Code / Employee Team · Role Annual (Paid Left) Personal (Paid Left) Sick (Paid Left) Maternity (Paid Left) Eligibility Action":
          - columnheader "Code / Employee"
          - columnheader "Team · Role"
          - columnheader "Annual (Paid Left)"
          - columnheader "Personal (Paid Left)"
          - columnheader "Sick (Paid Left)"
          - columnheader "Maternity (Paid Left)"
          - columnheader "Eligibility"
          - columnheader "Action"
      - rowgroup:
        - row "ธนพล วงศ์ใหญ่ YES001 ผู้บริหาร SA 5 / 6 3 / 3 29 / 30 - 0 Standard Adjust":
          - cell "ธนพล วงศ์ใหญ่ YES001":
            - link "ธนพล วงศ์ใหญ่":
              - /url: /admin/employees?q=YES001
            - text: YES001
          - cell "ผู้บริหาร SA"
          - cell "5 / 6":
            - strong: "5"
            - text: / 6
          - cell "3 / 3":
            - strong: "3"
            - text: / 3
          - cell "29 / 30":
            - strong: "29"
            - text: / 30
          - cell "- 0"
          - cell "Standard"
          - cell "Adjust":
            - link "Adjust":
              - /url: /admin/employees?q=YES001
        - row "วิภาดา สุขสันต์ YES005 ผู้บริหาร ADMIN 4 / 6 2 / 3 30 / 30 120 / 120 Standard Adjust":
          - cell "วิภาดา สุขสันต์ YES005":
            - link "วิภาดา สุขสันต์":
              - /url: /admin/employees?q=YES005
            - text: YES005
          - cell "ผู้บริหาร ADMIN"
          - cell "4 / 6":
            - strong: "4"
            - text: / 6
          - cell "2 / 3":
            - strong: "2"
            - text: / 3
          - cell "30 / 30":
            - strong: "30"
            - text: / 30
          - cell "120 / 120":
            - strong: "120"
            - text: / 120
          - cell "Standard"
          - cell "Adjust":
            - link "Adjust":
              - /url: /admin/employees?q=YES005
        - row "สมหญิง ใจดี YES012 ทีม HR & Admin HR 4.5 / 6 2 / 3 28 / 30 120 / 120 Standard Adjust":
          - cell "สมหญิง ใจดี YES012":
            - link "สมหญิง ใจดี":
              - /url: /admin/employees?q=YES012
            - text: YES012
          - cell "ทีม HR & Admin HR"
          - cell "4.5 / 6":
            - strong: "4.5"
            - text: / 6
          - cell "2 / 3":
            - strong: "2"
            - text: / 3
          - cell "28 / 30":
            - strong: "28"
            - text: / 30
          - cell "120 / 120":
            - strong: "120"
            - text: / 120
          - cell "Standard"
          - cell "Adjust":
            - link "Adjust":
              - /url: /admin/employees?q=YES012
        - row "กิตติพงษ์ รุ่งเรือง YES104 ทีม Dev LEAD 4 / 6 2.5 / 3 29 / 30 - 0 Standard Adjust":
          - cell "กิตติพงษ์ รุ่งเรือง YES104":
            - link "กิตติพงษ์ รุ่งเรือง":
              - /url: /admin/employees?q=YES104
            - text: YES104
          - cell "ทีม Dev LEAD"
          - cell "4 / 6":
            - strong: "4"
            - text: / 6
          - cell "2.5 / 3":
            - strong: "2.5"
            - text: / 3
          - cell "29 / 30":
            - strong: "29"
            - text: / 30
          - cell "- 0"
          - cell "Standard"
          - cell "Adjust":
            - link "Adjust":
              - /url: /admin/employees?q=YES104
        - row "สมชาย ตัวอย่าง YES218 ทีม Dev EMP 6 / 6 2 / 3 26 / 30 - 0 Standard Adjust":
          - cell "สมชาย ตัวอย่าง YES218":
            - link "สมชาย ตัวอย่าง":
              - /url: /admin/employees?q=YES218
            - text: YES218
          - cell "ทีม Dev EMP"
          - cell "6 / 6":
            - strong: "6"
            - text: / 6
          - cell "2 / 3":
            - strong: "2"
            - text: / 3
          - cell "26 / 30":
            - strong: "26"
            - text: / 30
          - cell "- 0"
          - cell "Standard"
          - cell "Adjust":
            - link "Adjust":
              - /url: /admin/employees?q=YES218
    - text: Page 1 of 3 (11 total)
    - button "Previous" [disabled]
    - button "Next"
  - region "Workforce Overview":
    - heading "Workforce Overview" [level=2]
    - paragraph: Excludes resigned employees by default
    - text: Active 50
    - 'img "Active: 50"'
    - text: 50 Active Permanent
    - strong: "40"
    - text: 80% Probation
    - strong: "5"
    - text: 10% Contract / Part-time / Intern
    - strong: "5"
    - text: "10% Nationality: Thai 44 · Foreign 6 Resigned 6"
    - heading "Company Assets Overview" [level=2]
    - paragraph: Summary by usage status
    - link "View All":
      - /url: /admin/assets
    - 'img "Total Items: 74"'
    - text: 74 Total Items In Use
    - strong: "50"
    - text: 68% Available
    - strong: "18"
    - text: 24% Under Repair
    - strong: "4"
    - text: 5% Retired
    - strong: "2"
    - text: 3% Warranty expiring within 30 days
    - strong: 3 items
```

# Test source

```ts
  1  | import { expect, test } from '@playwright/test'
  2  | import { loginAs } from './helpers.js'
  3  | 
  4  | test.describe('Flow 1: Authentication & Language', () => {
  5  |   test('Login page renders Remember me and allows switching TH/EN', async ({ page }) => {
  6  |     await page.goto('/login')
> 7  |     await expect(page.locator('input[type="email"]')).toBeVisible()
     |                                                       ^ Error: expect(locator).toBeVisible() failed
  8  |     await expect(page.locator('input[type="password"]')).toBeVisible()
  9  |     await expect(page.locator('input[type="checkbox"]').first()).toBeVisible()
  10 | 
  11 |     const langBtn = page.getByRole('button', { name: /EN|TH/i }).first()
  12 |     if (await langBtn.isVisible()) {
  13 |       await langBtn.click()
  14 |       await expect(page.locator('input[type="email"]')).toBeVisible()
  15 |     }
  16 |   })
  17 | 
  18 |   test('EMP role redirects to /attendance after login', async ({ page }) => {
  19 |     await loginAs(page, 'emp.demo@example.com', { remember: true })
  20 |     await expect(page).toHaveURL(/\/attendance/)
  21 |   })
  22 | 
  23 |   test('SA role logs in successfully and can view Dashboard', async ({ page }) => {
  24 |     await loginAs(page, 'sa.demo@example.com')
  25 |     await page.goto('/admin/dashboard')
  26 |     await expect(page.locator('.dash-page')).toBeVisible()
  27 |   })
  28 | })
  29 | 
```