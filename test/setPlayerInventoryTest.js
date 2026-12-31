/* eslint-env mocha */

const EventEmitter = require('events')
const assert = require('assert')
const inventoryPlugin = require('../lib/plugins/inventory')

describe('inventory plugin set_player_inventory handler', () => {
  function createMockBot (version = '1.21.4') {
    const registry = require('prismarine-registry')(version)
    const bot = new EventEmitter()
    bot.version = version
    bot.registry = registry
    bot.supportFeature = registry.supportFeature.bind(registry)
    bot._client = new EventEmitter()
    bot._client.write = () => {}
    bot.entity = { id: 1 }
    bot.game = { gameMode: 'survival' }
    bot.food = 20
    bot.QUICK_BAR_START = 36
    inventoryPlugin(bot, { hideErrors: false })
    return bot
  }

  it('keeps an open container player-inventory section in sync when set_player_inventory arrives', () => {
    const bot = createMockBot('1.21.4')
    const windows = require('prismarine-windows')('1.21.4')
    const itemId = bot.registry.itemsByName.diamond.id
    const notchDiamond = { itemId, itemCount: 5, addedComponentCount: 0, removedComponentCount: 0, components: [], removeComponents: [] }

    const furnace = windows.createWindow(1, 'minecraft:furnace', 'Furnace', 3)
    bot.currentWindow = furnace

    // slotId 0 = hotbar slot 0 -> window-0 slot 36 -> furnace slot 30 (3 + 36 - 9)
    bot._client.emit('set_player_inventory', { slotId: 0, contents: notchDiamond })

    assert.strictEqual(bot.inventory.slots[36]?.name, 'diamond')
    assert.strictEqual(bot.inventory.slots[36]?.count, 5)
    assert.strictEqual(bot.inventory.slots[36]?.slot, 36)
    assert.strictEqual(furnace.slots[30]?.name, 'diamond')
    assert.strictEqual(furnace.slots[30]?.count, 5)
    assert.strictEqual(furnace.slots[30]?.slot, 30)

    // Closing the furnace must not wipe out the updated player slot
    bot.closeWindow(furnace)
    assert.strictEqual(bot.inventory.slots[36]?.name, 'diamond')
    assert.strictEqual(bot.inventory.slots[36]?.count, 5)
  })

  it('keeps the updated item when a heldItemChanged listener closes the open container', () => {
    const bot = createMockBot('1.21.4')
    const windows = require('prismarine-windows')('1.21.4')
    const Item = require('prismarine-item')('1.21.4')
    const stoneId = bot.registry.itemsByName.stone.id
    const diamondId = bot.registry.itemsByName.diamond.id
    const notchDiamond = { itemId: diamondId, itemCount: 5, addedComponentCount: 0, removedComponentCount: 0, components: [], removeComponents: [] }

    const furnace = windows.createWindow(1, 'minecraft:furnace', 'Furnace', 3)
    bot.quickBarSlot = 0
    bot.inventory.updateSlot(36, new Item(stoneId, 2))
    furnace.updateSlot(30, new Item(stoneId, 2))
    bot.currentWindow = furnace

    let seenItem = null
    bot.once('heldItemChanged', (item) => {
      seenItem = item
      bot.closeWindow(furnace)
    })

    bot._client.emit('set_player_inventory', { slotId: 0, contents: notchDiamond })

    assert.strictEqual(seenItem?.name, 'diamond')
    assert.strictEqual(seenItem?.count, 5)
    assert.strictEqual(bot.inventory.slots[36]?.name, 'diamond')
    assert.strictEqual(bot.inventory.slots[36]?.count, 5)
  })

  it('ignores out-of-range player inventory slot indices', () => {
    const bot = createMockBot('1.21.4')
    const itemId = bot.registry.itemsByName.dirt.id
    const notchDirt = { itemId, itemCount: 1, addedComponentCount: 0, removedComponentCount: 0, components: [], removeComponents: [] }

    bot._client.emit('set_player_inventory', { slotId: -1, contents: notchDirt })
    bot._client.emit('set_player_inventory', { slotId: 41, contents: notchDirt })

    assert.ok(bot.inventory.slots.every(slot => slot == null))
  })
})
