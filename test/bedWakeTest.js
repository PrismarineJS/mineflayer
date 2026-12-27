/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const inject = require('../lib/plugins/bed')

function sleepingBot () {
  const bot = new EventEmitter()
  bot.entity = { id: 1 }
  bot._client = new EventEmitter()
  bot._client.write = () => {}
  inject(bot)
  bot.emit('entitySleep', bot.entity)
  return bot
}

describe('bot.wake()', () => {
  it('stays pending until the bot itself wakes up', async () => {
    const bot = sleepingBot()
    let settled = false
    const waking = bot.wake().then(() => { settled = true })
    bot.emit('entityWake', { id: 2 })
    await new Promise(resolve => setImmediate(resolve))
    assert.strictEqual(settled, false)
    assert.strictEqual(bot.isSleeping, true)
    bot.emit('entityWake', bot.entity)
    await waking
    assert.strictEqual(bot.isSleeping, false)
    assert.strictEqual(bot.listenerCount('wake'), 0)
    assert.strictEqual(bot.listenerCount('end'), 0)
  })

  it('handles a wake event during the write', async () => {
    const bot = sleepingBot()
    bot._client.write = () => bot.emit('entityWake', bot.entity)
    await bot.wake()
    assert.strictEqual(bot.isSleeping, false)
  })

  it('rejects on disconnect and removes the wake listener', async () => {
    const bot = sleepingBot()
    const waking = bot.wake()
    bot.emit('end', 'disconnect')
    await assert.rejects(waking, /disconnect/i)
    assert.strictEqual(bot.listenerCount('wake'), 0)
  })

  it('cleans up if writing fails', async () => {
    const bot = sleepingBot()
    bot._client.write = () => { throw new Error('write failed') }
    await assert.rejects(bot.wake(), /write failed/)
    assert.strictEqual(bot.listenerCount('wake'), 0)
    assert.strictEqual(bot.listenerCount('end'), 0)
  })

  it('rejects if the server never confirms waking', async function () {
    this.timeout(6000)
    const bot = sleepingBot()
    await assert.rejects(bot.wake(), /timeout/i)
    assert.strictEqual(bot.isSleeping, true)
    assert.strictEqual(bot.listenerCount('wake'), 0)
    assert.strictEqual(bot.listenerCount('end'), 0)
  })
})
