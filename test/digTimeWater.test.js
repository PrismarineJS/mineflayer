/* eslint-env mocha */

const EventEmitter = require('events')
const assert = require('assert')
const { Vec3 } = require('vec3')
const registry = require('prismarine-registry')('1.21.1')
const Block = require('prismarine-block')(registry)
const inject = require('../lib/plugins/digging')

function blockNamed (name, stateId) {
  const block = registry.blocksByName[name]
  assert.ok(block, `${name} is missing from the registry`)
  return Block.fromStateId(stateId ?? block.defaultState, 0)
}

// A waterlogged block reached through one of its waterlogged states.
function waterloggedBlock () {
  const block = registry.blocksByName.oak_fence
  for (let stateId = block.minStateId; stateId <= block.maxStateId; stateId++) {
    const candidate = Block.fromStateId(stateId, 0)
    if (candidate.isWaterlogged === true) return candidate
  }
  throw new Error('no waterlogged oak_fence state in the registry')
}

function createMockBot (eyeBlock) {
  const bot = new EventEmitter()
  bot.targetDigBlock = null
  bot.targetDigFace = null
  bot.lastDigTime = null
  bot._client = { write: () => {} }
  bot.entity = {
    position: new Vec3(0, 64, 0),
    eyeHeight: 1.62,
    onGround: true,
    isInWater: false,
    effects: {}
  }
  bot.heldItem = null
  bot.game = { gameMode: 'survival' }
  bot.inventory = { slots: [] }
  bot.getEquipmentDestSlot = () => 5
  bot.swingArm = () => {}
  bot.world = { raycast: () => null }
  // Block at the eyes only; everything else is the block being dug.
  bot.blockAt = (position) => position.y >= 65 && position.y < 66 ? eyeBlock : blockNamed('dirt')
  inject(bot)
  return bot
}

describe('digTime under water', () => {
  const dirt = blockNamed('dirt')
  const dryTime = dirt.digTime(null, false, false, false, [], {})
  const submergedTime = dirt.digTime(null, false, true, false, [], {})

  it('makes the 5x submerged debuff apply to dirt dug by hand', () => {
    assert.notStrictEqual(dryTime, submergedTime)
  })

  const wetBlocks = [
    'water',
    'kelp',
    'kelp_plant',
    'seagrass',
    'tall_seagrass',
    'bubble_column'
  ]

  for (const name of wetBlocks) {
    it(`counts the eyes inside ${name} as under water`, () => {
      assert.strictEqual(createMockBot(blockNamed(name)).digTime(dirt), submergedTime)
    })
  }

  it('counts the eyes inside a waterlogged block as under water', () => {
    assert.strictEqual(createMockBot(waterloggedBlock()).digTime(dirt), submergedTime)
  })

  it('leaves the eyes in air or in a dry block out of the water', () => {
    assert.strictEqual(createMockBot(blockNamed('air')).digTime(dirt), dryTime)
    assert.strictEqual(createMockBot(blockNamed('oak_fence')).digTime(dirt), dryTime)
  })
})
