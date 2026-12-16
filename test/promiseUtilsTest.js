/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter, getEventListeners } = require('events')
const { setImmediate } = require('timers/promises')
const { once, onceWithCleanup, withTimeout } = require('../lib/promise_utils')

describe('promise utilities', () => {
  it('releases deadlines when waits settle early', async () => {
    // Let Mocha start its own timeout, then settle all waits in the same turn.
    await setImmediate()
    const timers = () => process.getActiveResourcesInfo().filter(type => type === 'Timeout').length
    const before = timers()
    const emitter = new EventEmitter()
    const controller = new AbortController()
    const error = new Error('cancelled')

    const success = once(emitter, 'success')
    const aborted = onceWithCleanup(emitter, 'abort', { timeout: 20000, signal: controller.signal })
    const failed = onceWithCleanup(emitter, 'failed', { timeout: 20000, checkCondition: () => { throw error } })
    emitter.emit('success', 42)
    controller.abort(error)
    emitter.emit('failed')

    assert.deepStrictEqual(await success, [42])
    await assert.rejects(aborted, err => err === error)
    await assert.rejects(failed, err => err === error)
    assert.strictEqual(await withTimeout(Promise.resolve(42), 20000), 42)
    await assert.rejects(withTimeout(Promise.reject(error), 20000), err => err === error)
    assert.strictEqual(timers(), before)
  })

  it('stops checking conditions after a match and cleans up before await resumes', async () => {
    const emitter = new EventEmitter()
    const controller = new AbortController()
    const seen = []
    const result = onceWithCleanup(emitter, 'data', {
      signal: controller.signal,
      checkCondition: value => { seen.push(value); return value > 0 }
    })
    emitter.emit('data', 0)
    emitter.emit('data', 1)
    emitter.emit('data', 2)
    assert.deepStrictEqual(await result, [1])
    assert.deepStrictEqual(seen, [0, 1])
    assert.strictEqual(emitter.listenerCount('data'), 0)
    assert.strictEqual(getEventListeners(controller.signal, 'abort').length, 0)
  })

  it('still rejects when the deadline wins', async () => {
    const emitter = new EventEmitter()
    await assert.rejects(once(emitter, 'late', 1), /Event late did not fire within timeout of 1ms/)
    assert.strictEqual(emitter.listenerCount('late'), 0)
    await assert.rejects(withTimeout(new Promise(() => {}), 1), /Promise timed out\./)
  })
})
