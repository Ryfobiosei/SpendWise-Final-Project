import { test } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { createServer } from 'vite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('reset page renders verification, authenticated form, and expired-link recovery without changing credentials', async () => {
  const server = await createServer({
    cacheDir: join(tmpdir(), 'spendwise-reset-tests-vite'),
    server: { middlewareMode: true, hmr: false, watch: null },
    logLevel: 'silent',
  })
  const previousWindow = globalThis.window
  try {
    const { default: Page } = await server.ssrLoadModule('/src/pages/auth/ResetPassword.jsx')
    const { AuthContext } = await server.ssrLoadModule('/src/context/authContextValue.js')
    let mutations = 0
    const context = {
      user: { id: 'test-owner' },
      loading: false,
      passwordRecovery: true,
      isConfigured: true,
      updatePassword: () => {
        mutations++
      },
      resetPassword: () => {
        mutations++
      },
      signOut: () => {
        mutations++
      },
    }
    const render = (values = {}, hash = '') => {
      globalThis.window = { location: new URL(`https://spendwise.example/reset-password${hash}`) }
      return renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(
            AuthContext.Provider,
            { value: { ...context, ...values } },
            React.createElement(Page),
          ),
        ),
      )
    }
    const ready = render()
    assert.match(ready, /Link verified/)
    assert.equal((ready.match(/type="password"/g) || []).length, 2)
    assert.equal((ready.match(/autoComplete="new-password"/g) || []).length, 2)
    assert.match(ready, /Show new password/)
    assert.match(ready, /disabled=""[^>]*>Save new password/)
    const loading = render({ loading: true })
    assert.match(loading, /Verifying reset link/)
    assert.doesNotMatch(loading, /type="password"/)
    const signedOut = render({ user: null, passwordRecovery: false })
    assert.match(signedOut, /Send a new reset link/)
    assert.doesNotMatch(signedOut, /type="password"/)
    const expired = render({}, '#error_code=otp_expired')
    assert.match(expired, /This link has expired/)
    assert.doesNotMatch(expired, /type="password"/)
    const ordinarySession = render({ passwordRecovery: false })
    assert.doesNotMatch(ordinarySession, /type="password"/)
    assert.equal(mutations, 0)
  } finally {
    globalThis.window = previousWindow
    await server.close()
  }
})
