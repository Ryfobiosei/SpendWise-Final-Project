import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasRecoverySession, passwordChecks, recoveryMarker } from '../passwordRecovery.js'

test('a recovery marker cannot authorize a different account or outlive its reset window', () => {
  const marker = recoveryMarker('owner-a', 1000)
  assert.equal(hasRecoverySession(marker, 'owner-a', 1001), true)
  assert.equal(hasRecoverySession(marker, 'owner-b', 1001), false)
  assert.equal(hasRecoverySession(marker, undefined, 1001), false)
  assert.equal(hasRecoverySession(marker, 'owner-a', marker.expiresAt), false)
  assert.equal(
    hasRecoverySession({ userId: 'owner-a', expiresAt: 'invalid' }, 'owner-a', 1001),
    false,
  )
})

test('password confirmation requires both the minimum length and an exact nonempty match', () => {
  assert.deepEqual(passwordChecks('', ''), { length: false, matches: false })
  assert.deepEqual(passwordChecks('short', 'short'), { length: false, matches: true })
  assert.deepEqual(passwordChecks('example-123', 'different'), { length: true, matches: false })
  assert.deepEqual(passwordChecks('example-123', 'example-123 '), { length: true, matches: false })
  assert.deepEqual(passwordChecks('example-123', 'example-123'), { length: true, matches: true })
})
