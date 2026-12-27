/* eslint-env mocha */

const assert = require('assert')
const EventEmitter = require('events')
const inject = require('../lib/plugins/inventory')

describe('mineflayer_internal 1.21.4v heldItemChanged', () => {
  function createBot () {
    const bot = new EventEmitter()
    bot._client = new EventEmitter()
    bot.version = '1.21.4'
    bot.registry = require('prismarine-registry')(bot.version)
    bot.supportFeature = bot.registry.supportFeature
    inject(bot, {})
    require('../lib/plugins/simple_inventory')(bot)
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

  it('finishes consuming when switching between equal stacks', async () => {
    const bot = createBot()
    require('../lib/plugins/sequence')(bot)
    bot._client.write = () => {}
    bot.game = { gameMode: 'survival' }
    bot.entity = { yaw: 0, pitch: 0 }
    const Item = require('prismarine-item')(bot.registry)
    const apple = bot.registry.itemsByName.golden_apple.id
    bot._setSlot(36, new Item(apple, 2))
    bot._setSlot(37, new Item(apple, 2))
    const slots = []
    bot.on('heldItemChanged', item => slots.push(item.slot))

    const eating = bot.consume()
    bot._setSlot(9, new Item(apple, 1))
    bot._setSlot(36, new Item(apple, 2))
    assert.strictEqual(bot.usingHeldItem, true)
    bot.setQuickBarSlot(1)
    await eating
    assert.strictEqual(bot.usingHeldItem, false)
    assert.deepStrictEqual(slots, [37])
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
