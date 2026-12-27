/* eslint-env mocha */

const assert = require('assert')
const EventEmitter = require('events')
const inject = require('../lib/plugins/inventory')

describe('heldItemChanged', () => {
  function createBot () {
    const bot = new EventEmitter()
    bot._client = new EventEmitter()
    bot.version = '1.21.4'
    bot.registry = require('prismarine-registry')(bot.version)
    bot.supportFeature = bot.registry.supportFeature
    bot.QUICK_BAR_START = 36
    inject(bot, {})
    bot.quickBarSlot = 0
    return bot
  }

  it('emits once per change and ignores unrelated or repeated slot writes', () => {
    const bot = createBot()
    const Item = require('prismarine-item')(bot.registry)
    const counts = []
    bot.on('heldItemChanged', item => counts.push(item?.count))
    bot._setSlot(36, new Item(1, 1))
    bot.usingHeldItem = true
    bot._setSlot(9, new Item(2, 1))
    bot._setSlot(36, new Item(1, 1))
    assert.strictEqual(bot.usingHeldItem, true)
    bot._setSlot(36, new Item(1, 2))
    assert.strictEqual(bot.usingHeldItem, false)
    bot.inventory.updateSlot(36, null)
    assert.deepStrictEqual(counts, [1, 2, undefined])
  })

  it('detects in-place stack changes and component updates', () => {
    const bot = createBot()
    const Item = require('prismarine-item')(bot.registry)
    const stack = new Item(1, 2)
    bot._setSlot(36, stack)
    let changes = 0
    bot.on('heldItemChanged', () => changes++)
    stack.count--
    bot.updateHeldItem()
    const renamed = new Item(1, 1)
    renamed.components = [{ type: 'custom_name', data: 'Stone' }]
    bot._setSlot(36, renamed)
    assert.strictEqual(changes, 2)
  })
})
