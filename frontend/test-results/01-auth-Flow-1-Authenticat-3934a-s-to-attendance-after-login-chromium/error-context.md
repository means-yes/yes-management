# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: 01-auth.spec.js >> Flow 1: Authentication & Language >> EMP role redirects to /attendance after login
- Location: tests\e2e\01-auth.spec.js:18:3

# Error details

```
Test timeout of 30000ms exceeded.
```

```
Error: locator.fill: Target page, context or browser has been closed
Call log:
  - waiting for locator('input[type="email"]')

```

```
Error: browserContext.close: Target page, context or browser has been closed
```