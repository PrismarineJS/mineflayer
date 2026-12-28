/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { latestSupportedVersion } = require('../lib/version')
const inject = require('../lib/plugins/bed')

// CI filters by version. Run these plugin tests once, alongside the latest server.
describe(`bot.wake() ${latestSupportedVersion}v`, () => {
  let bot

  beforeEach(() => {
    bot = new EventEmitter()
    bot.entity = { id: 1 }
    bot._client = new EventEmitter()
    bot._client.write = () => {}
    inject(bot)
    bot.emit('entitySleep', bot.entity)
  })

  it('waits for the bot itself to wake up', async () => {
    let settled = false
    const waking = bot.wake().then(() => { settled = true })
    bot.emit('entityWake', { id: 2 })
    await new Promise(resolve => setImmediate(resolve))
    assert.strictEqual(settled, false)

    bot.emit('entityWake', bot.entity)
    await waking
    assert.strictEqual(bot.isSleeping, false)
  })

  it('rejects on disconnect', async () => {
    const waking = bot.wake()
    bot.emit('end', 'disconnect')
    await assert.rejects(waking, /disconnect/i)
  })

  it('removes the wake listener if the write fails', async () => {
    bot._client.write = () => { throw new Error('write failed') }
    await assert.rejects(bot.wake(), /write failed/)
    assert.strictEqual(bot.listenerCount('wake'), 0)
  })

  it('rejects if the server never confirms waking', async function () {
    this.timeout(6000)
    await assert.rejects(bot.wake(), /timeout/i)
    assert.strictEqual(bot.isSleeping, true)
  })
})
