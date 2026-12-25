/* eslint-env mocha */

const EventEmitter = require('events')
const assert = require('assert')
const physicsPlugin = require('../lib/plugins/physics')

describe('physics plugin sneak packet selection', () => {
  function createMockBot (version) {
    const registry = require('prismarine-registry')(version)
    const bot = new EventEmitter()
    const packets = []
    bot.version = version
    bot.registry = registry
    bot.supportFeature = registry.supportFeature.bind(registry)
    bot.entity = { id: 7 }
    bot.blockAt = () => null
    bot._client = new EventEmitter()
    bot._client.write = (name, params) => { packets.push({ name, params }) }
    physicsPlugin(bot, { physicsEnabled: false })
    return { bot, packets }
  }

  for (const version of ['1.21.1', '1.21.3', '1.21.4', '1.21.5']) {
    it(`uses entity_action for sneak on ${version}`, () => {
      const { bot, packets } = createMockBot(version)
      bot.setControlState('sneak', true)
      bot.setControlState('sneak', false)
      assert.deepStrictEqual(packets, [
        { name: 'entity_action', params: { entityId: 7, actionId: 'start_sneaking', jumpBoost: 0 } },
        { name: 'entity_action', params: { entityId: 7, actionId: 'stop_sneaking', jumpBoost: 0 } }
      ])
    })
  }

  for (const version of ['1.21.6', '1.21.11']) {
    it(`uses player_input for sneak on ${version}`, () => {
      const { bot, packets } = createMockBot(version)
      bot.setControlState('sneak', true)
      bot.setControlState('sneak', false)
      assert.deepStrictEqual(packets, [
        { name: 'player_input', params: { inputs: { shift: true } } },
        { name: 'player_input', params: { inputs: { shift: false } } }
      ])
    })
  }
})
