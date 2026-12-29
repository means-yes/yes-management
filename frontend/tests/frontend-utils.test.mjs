import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ROLES,
  canAccessAdminView,
  getDefaultRouteForRole,
  getGroupedNavItems,
} from '../src/config/navigation.js'
import en from '../src/i18n/en.js'
import { setActiveLang } from '../src/i18n/index.js'
import th from '../src/i18n/th.js'
import { formatDate } from '../src/pages/attendanceFormat.js'
import { getLoginReturnPath } from '../src/utils/loginReturnPath.js'

function collectKeys(obj, prefix = '') {
  const keys = []
  for (const [k, v] of Object.entries(obj || {})) {
    const full = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v, full))
    } else {
      keys.push(full)
    }
  }
  return keys.sort()
}

function flattenNavPaths(groups) {
  return groups.flatMap((g) => g.items.map((item) => item.path))
}

describe('attendanceFormat.formatDate', () => {
  it('formats YYYY-MM-DD as dd/mm/yyyy in en-GB locale', () => {
    setActiveLang('en')
    assert.equal(formatDate('2026-12-15'), '15/12/2026')
    assert.equal(formatDate('2026-01-05'), '05/01/2026')
  })

  it('formats YYYY-MM-DD in th-TH Buddhist Era dd/mm/yyyy', () => {
    setActiveLang('th')
    assert.equal(formatDate('2026-12-15'), '15/12/2569')
    setActiveLang('en')
  })

  it('returns "-" for empty input', () => {
    assert.equal(formatDate(''), '-')
    assert.equal(formatDate(null), '-')
  })
})

describe('loginReturnPath.getLoginReturnPath', () => {
  it('keeps an internal path with its query and hash', () => {
    assert.equal(getLoginReturnPath('/my-assets?asset=AST-0001#x'), '/my-assets?asset=AST-0001#x')
    assert.equal(getLoginReturnPath('/login-history'), '/login-history')
  })

  it('rejects external, malformed and missing targets', () => {
    for (const value of ['//evil.example', '/\\evil.example', 'https://evil.example', 'my-assets', '', null, undefined, {}]) {
      assert.equal(getLoginReturnPath(value), null)
    }
  })

  it('rejects the login page itself', () => {
    for (const value of ['/login', '/login/', '/login?a=1', '/login#a', '/LOGIN']) {
      assert.equal(getLoginReturnPath(value), null)
    }
  })
})

describe('i18n th.js & en.js key parity for core sections', () => {
  const coreSections = ['common', 'nav', 'profile', 'holidays', 'assets']

  for (const section of coreSections) {
    it(`has matching keys in "${section}" section`, () => {
      const thKeys = collectKeys(th[section])
      const enKeys = collectKeys(en[section])
      assert.ok(thKeys.length > 0, `th.${section} should not be empty`)
      assert.deepEqual(thKeys, enKeys)
    })
  }
})

describe('navigation.js RBAC helpers for all 5 roles', () => {
  it('canAccessAdminView returns false only for EMP and true for LEAD, HR, ADMIN, SA', () => {
    assert.equal(canAccessAdminView(ROLES.EMP), false)
    assert.equal(canAccessAdminView(ROLES.LEAD), true)
    assert.equal(canAccessAdminView(ROLES.HR), true)
    assert.equal(canAccessAdminView(ROLES.ADMIN), true)
    assert.equal(canAccessAdminView(ROLES.SA), true)
  })

  it('getDefaultRouteForRole routes EMP to /attendance and LEAD+ to /admin/dashboard', () => {
    assert.equal(getDefaultRouteForRole(ROLES.EMP), '/attendance')
    assert.equal(getDefaultRouteForRole(ROLES.LEAD), '/admin/dashboard')
    assert.equal(getDefaultRouteForRole(ROLES.HR), '/admin/dashboard')
    assert.equal(getDefaultRouteForRole(ROLES.ADMIN), '/admin/dashboard')
    assert.equal(getDefaultRouteForRole(ROLES.SA), '/admin/dashboard')
  })

  it('getGroupedNavItems enforces admin menu RBAC including ADMIN access to /admin/organization', () => {
    const empPaths = flattenNavPaths(getGroupedNavItems(ROLES.EMP, 'admin'))
    assert.ok(empPaths.includes('/attendance'))
    assert.ok(!empPaths.includes('/admin/dashboard'))

    const leadPaths = flattenNavPaths(getGroupedNavItems(ROLES.LEAD, 'admin'))
    assert.ok(leadPaths.includes('/admin/dashboard'))
    assert.ok(leadPaths.includes('/admin/employees'))
    assert.ok(!leadPaths.includes('/admin/organization'))
    assert.ok(!leadPaths.includes('/admin/settings'))

    const hrPaths = flattenNavPaths(getGroupedNavItems(ROLES.HR, 'admin'))
    assert.ok(hrPaths.includes('/admin/assets'))
    assert.ok(hrPaths.includes('/admin/holidays'))
    assert.ok(!hrPaths.includes('/admin/organization'))
    assert.ok(!hrPaths.includes('/admin/settings'))

    const adminPaths = flattenNavPaths(getGroupedNavItems(ROLES.ADMIN, 'admin'))
    assert.ok(adminPaths.includes('/admin/organization'))
    assert.ok(!adminPaths.includes('/admin/settings'))
    assert.ok(!adminPaths.includes('/admin/audit-log'))

    const saPaths = flattenNavPaths(getGroupedNavItems(ROLES.SA, 'admin'))
    assert.ok(saPaths.includes('/admin/organization'))
    assert.ok(saPaths.includes('/admin/settings'))
    assert.ok(saPaths.includes('/admin/audit-log'))
  })
})
