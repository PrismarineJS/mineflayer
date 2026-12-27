/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { mock } = require('node:test')
const { testedVersions } = require('../lib/version')
const injectEntities = require('../lib/plugins/entities')
const injectBed = require('../lib/plugins/bed')

for (const version of testedVersions) {
  describe(`bot.wake() ${version}v`, () => wakeTests(version))
}

function wakeTests (version) {
  function sleepingBot () {
    const bot = new EventEmitter()
    bot.version = version
    bot.registry = require('prismarine-registry')(version)
    bot.supportFeature = bot.registry.supportFeature
    bot._client = new EventEmitter()
    bot._client.write = () => {}
    injectEntities(bot)
    injectBed(bot)
    bot.entity = { id: 1 }
    bot.entities[bot.entity.id] = bot.entity
    bot.emit('entitySleep', bot.entity)
    return bot
  }

  it('stays pending until the bot itself wakes up', async () => {
    const bot = sleepingBot()
    let settled = false
    const waking = bot.wake().then(() => { settled = true })
    bot._client.emit('animation', { entityId: 2, animation: 2 })
    await new Promise(resolve => setImmediate(resolve))
    assert.strictEqual(settled, false)
    assert.strictEqual(bot.isSleeping, true)
    bot._client.emit('animation', { entityId: bot.entity.id, animation: 2 })
    await waking
    assert.strictEqual(bot.isSleeping, false)
    assert.strictEqual(bot.listenerCount('wake'), 0)
    assert.strictEqual(bot.listenerCount('end'), 0)
  })

  it('handles a wake event during the write', async () => {
    const bot = sleepingBot()
    bot._client.write = () => bot._client.emit('animation', { entityId: bot.entity.id, animation: 2 })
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

  it('rejects if the server never confirms waking', async () => {
    const bot = sleepingBot()
    mock.timers.enable({ apis: ['setTimeout'] })
    try {
      const waking = bot.wake()
      mock.timers.runAll()
      await assert.rejects(waking, /timeout/i)
    } finally {
      mock.timers.reset()
    }
    assert.strictEqual(bot.isSleeping, true)
    assert.strictEqual(bot.listenerCount('wake'), 0)
    assert.strictEqual(bot.listenerCount('end'), 0)
  })
}
