/* eslint-env mocha */

const EventEmitter = require('events')
const assert = require('assert')
const inject = require('../lib/plugins/digging')

describe('digging plugin digTime enchantments (1.20.4 - 1.21.11)', () => {
  function createBotForVersion (version, { heldItem = null, helmet = null, inWater = false } = {}) {
    const registry = require('prismarine-registry')(version)
    const Block = require('prismarine-block')(version)
    const block = Block.fromStateId(registry.blocksByName.cobblestone.defaultState, 0)
    const eyeBlock = inWater
      ? Block.fromStateId(registry.blocksByName.water.defaultState, 0)
      : Block.fromStateId(registry.blocksByName.air.defaultState, 0)

    const bot = new EventEmitter()
    bot.registry = registry
    bot._client = { write: () => {} }
    bot.entity = {
      position: { x: 0, y: 64, z: 0, offset: () => ({ x: 0, y: 65.62, z: 0 }) },
      onGround: true,
      eyeHeight: 1.62,
      effects: {}
    }
    bot.heldItem = heldItem
    bot.game = { gameMode: 'survival' }
    bot.inventory = { slots: { 5: helmet } }
    bot.getEquipmentDestSlot = (dest) => (dest === 'head' ? 5 : 36)
    bot.blockAt = () => eyeBlock
    bot.swingArm = () => {}
    bot.world = { raycast: () => null }
    inject(bot)
    return { bot, block, registry }
  }

  it('applies Efficiency V and Aqua Affinity from legacy NBT item.enchants on 1.20.4', () => {
    const registry = require('prismarine-registry')('1.20.4')
    const pickaxeId = registry.itemsByName.diamond_pickaxe.id
    const helmetId = registry.itemsByName.diamond_helmet.id

    const plainPick = { type: pickaxeId, enchants: [] }
    const eff5Pick = { type: pickaxeId, enchants: [{ name: 'efficiency', lvl: 5 }] }
    const aquaHelmet = { type: helmetId, enchants: [{ name: 'aqua_affinity', lvl: 1 }] }

    const { bot: botPlain, block } = createBotForVersion('1.20.4', { heldItem: plainPick })
    const { bot: botEff5 } = createBotForVersion('1.20.4', { heldItem: eff5Pick })
    const { bot: botWaterNoAA } = createBotForVersion('1.20.4', { heldItem: plainPick, inWater: true })
    const { bot: botWaterAA } = createBotForVersion('1.20.4', { heldItem: plainPick, helmet: aquaHelmet, inWater: true })

    assert.strictEqual(botPlain.digTime(block), 400)
    assert.strictEqual(botEff5.digTime(block), 100)
    assert(botWaterAA.digTime(block) < botWaterNoAA.digTime(block))
    assert.strictEqual(botWaterAA.digTime(block), botPlain.digTime(block))
  })

  for (const { version, showTooltip } of [
    { version: '1.20.5', showTooltip: true },
    { version: '1.21.4', showTooltip: true },
    { version: '1.21.11', showTooltip: false }
  ]) {
    it(`applies Efficiency V and Aqua Affinity from DataComponents on ${version}`, () => {
      const registry = require('prismarine-registry')(version)
      const pickaxeId = registry.itemsByName.diamond_pickaxe.id
      const helmetId = registry.itemsByName.diamond_helmet.id
      const effId = registry.enchantmentsByName.efficiency.id
      const aaId = registry.enchantmentsByName.aqua_affinity.id

      const makeComponent = (id, level) => {
        const data = { enchantments: [{ id, level }] }
        if (showTooltip) data.showTooltip = true
        return { type: 'enchantments', data }
      }

      const plainPick = {
        type: pickaxeId,
        components: [],
        componentMap: new Map(),
        get enchants () { throw new Error("Don't know how to get the enchants from an item on this mc version") }
      }

      const eff5Component = makeComponent(effId, 5)
      const eff5Pick = {
        type: pickaxeId,
        components: [eff5Component],
        componentMap: new Map([['enchantments', eff5Component]]),
        get enchants () { return this.componentMap.get('enchantments').data }
      }

      // Raw components array only (no componentMap populated)
      const eff5PickArrayOnly = {
        type: pickaxeId,
        components: [eff5Component],
        componentMap: new Map(),
        get enchants () { throw new Error("Don't know how to get the enchants from an item on this mc version") }
      }

      const aaComponent = makeComponent(aaId, 1)
      const aquaHelmet = {
        type: helmetId,
        components: [aaComponent],
        componentMap: new Map([['enchantments', aaComponent]]),
        get enchants () { return this.componentMap.get('enchantments').data }
      }

      const { bot: botPlain, block } = createBotForVersion(version, { heldItem: plainPick })
      const { bot: botEff5 } = createBotForVersion(version, { heldItem: eff5Pick })
      const { bot: botEff5ArrayOnly } = createBotForVersion(version, { heldItem: eff5PickArrayOnly })
      const { bot: botWaterNoAA } = createBotForVersion(version, { heldItem: plainPick, inWater: true })
      const { bot: botWaterAA } = createBotForVersion(version, { heldItem: plainPick, helmet: aquaHelmet, inWater: true })

      assert.strictEqual(botPlain.digTime(block), 400)
      assert.strictEqual(botEff5.digTime(block), 100)
      assert.strictEqual(botEff5ArrayOnly.digTime(block), 100)
      assert(botWaterAA.digTime(block) < botWaterNoAA.digTime(block))
      assert.strictEqual(botWaterAA.digTime(block), botPlain.digTime(block))
    })
  }

  it('normalizes string minecraft:-prefixed enchantment ids in component data', () => {
    const registry = require('prismarine-registry')('1.21.4')
    const pickaxeId = registry.itemsByName.diamond_pickaxe.id
    const eff5Pick = {
      type: pickaxeId,
      get enchants () { return { enchantments: [{ id: 'minecraft:efficiency', level: 5 }] } }
    }
    const { bot, block } = createBotForVersion('1.21.4', { heldItem: eff5Pick })
    assert.strictEqual(bot.digTime(block), 100)
  })
})
