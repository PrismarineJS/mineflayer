/* eslint-env mocha */

const EventEmitter = require('events')
const assert = require('assert')
const { Vec3 } = require('vec3')
const blocksPlugin = require('../lib/plugins/blocks')

describe('blocks plugin respawn copyMetadata guard', () => {
  function createMockBot (version) {
    const registry = require('prismarine-registry')(version)
    const bot = new EventEmitter()
    bot.version = version
    bot.registry = registry
    bot.supportFeature = registry.supportFeature.bind(registry)
    bot._client = new EventEmitter()
    bot.game = { minY: -64, height: 384 }
    bot.entity = { position: new Vec3(0, 64, 0) }
    blocksPlugin(bot, { version, hideErrors: false })
    return bot
  }

  for (const version of ['1.20.5', '1.21.4']) {
    it(`preserves loaded chunks on ${version} when u8 copyMetadata is non-zero`, () => {
      const bot = createMockBot(version)
      const Chunk = require('prismarine-chunk')(bot.registry)
      bot._client.emit('login', {
        worldState: { dimension: 'minecraft:overworld', name: 'minecraft:overworld' }
      })
      bot.world.setColumn(0, 0, new Chunk({ minY: -64, worldHeight: 384 }))

      for (const copyMetadata of [1, 2, 3]) {
        bot._client.emit('respawn', {
          worldState: { dimension: 'minecraft:nether', name: 'minecraft:overworld' },
          copyMetadata
        })
        assert.ok(bot.world.getColumn(0, 0) !== undefined, `expected chunk preserved for copyMetadata=${copyMetadata}`)
      }
    })

    it(`unloads chunks on ${version} when u8 copyMetadata is 0`, () => {
      const bot = createMockBot(version)
      const Chunk = require('prismarine-chunk')(bot.registry)
      bot._client.emit('login', {
        worldState: { dimension: 'minecraft:overworld', name: 'minecraft:overworld' }
      })
      bot.world.setColumn(0, 0, new Chunk({ minY: -64, worldHeight: 384 }))

      bot._client.emit('respawn', {
        worldState: { dimension: 'minecraft:nether', name: 'minecraft:overworld' },
        copyMetadata: 0
      })
      assert.strictEqual(bot.world.getColumn(0, 0), undefined)
    })
  }

  it('preserves boolean copyMetadata handling on 1.20.3', () => {
    const bot = createMockBot('1.20.3')
    const Chunk = require('prismarine-chunk')(bot.registry)
    bot._client.emit('login', {
      dimension: 'minecraft:overworld',
      worldName: 'minecraft:overworld'
    })
    bot.world.setColumn(0, 0, new Chunk({ minY: -64, worldHeight: 384 }))

    bot._client.emit('respawn', {
      dimension: 'minecraft:nether',
      worldName: 'minecraft:overworld',
      copyMetadata: true
    })
    assert.ok(bot.world.getColumn(0, 0) !== undefined)

    bot._client.emit('respawn', {
      dimension: 'minecraft:nether',
      worldName: 'minecraft:overworld',
      copyMetadata: false
    })
    assert.strictEqual(bot.world.getColumn(0, 0), undefined)
  })
})
