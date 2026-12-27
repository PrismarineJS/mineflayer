/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter, once } = require('events')
const injectEntities = require('../lib/plugins/entities')
const injectPhysics = require('../lib/plugins/physics')

describe('mounted physics', () => {
  let bot
  let packets

  async function teleport (teleportId) {
    const ready = once(bot, 'forcedMove')
    bot._client.emit('position', { x: 0, y: 64, z: 0, yaw: 0, pitch: 0, flags: 0, teleportId })
    await ready
    // Ignore the teleport acknowledgment, which itself contains a position.
    packets.length = 0
  }

  function board (entityId) {
    const Entity = require('prismarine-entity')(bot.version)
    bot.entities[entityId] = new Entity(entityId)
    bot._client.emit('set_passengers', { entityId, passengers: [bot.entity.id] })
  }

  function attach (vehicleId) {
    bot._client.emit('attach_entity', { entityId: bot.entity.id, vehicleId, leash: false })
  }

  async function mount (version) {
    bot = new EventEmitter()
    bot.version = version
    bot.registry = require('prismarine-registry')(version)
    bot.supportFeature = bot.registry.supportFeature
    bot.isAlive = true
    bot.inventory = { slots: [] }
    bot.blockAt = pos => ({ type: 0, shapes: [], position: pos.floored() })
    bot._client = new EventEmitter()
    bot._client.state = 'play'
    packets = []
    bot._client.write = (name, { yaw, x }) => packets.push({ name, yaw, x })
    injectEntities(bot)
    injectPhysics(bot, {})
    bot._client.emit('login', { entityId: 1 })
    bot.emit('login')
    await teleport(1)
    if (version === '1.8.8') attach(9)
    else board(9)
  }

  function mountedTest (version, title, run) {
    it(`${version}v ${title}`, async () => {
      await mount(version)
      await run()
    })
  }

  afterEach(() => { bot.emit('end') })

  async function assertRiding () {
    bot.entity.velocity.x = 0.2
    await bot.waitForTicks(1)
    assert.strictEqual(bot.entity.position.x, 0)
    assert.ok(packets.length > 0)
    assert.ok(packets.every(p => p.name === 'look'))
  }

  async function assertMoving () {
    bot.entity.velocity.x = 0.2
    await bot.waitForTicks(1)
    assert.ok(bot.entity.position.x > 0)
    assert.ok(packets.some(p => (p.name === 'position' || p.name === 'position_look') && p.x > 0))
  }

  mountedTest('1.20.4', 'keeps ticking and sends look without moving the rider', async () => {
    bot.entity.position.x = 5
    bot.entity.velocity.x = 0.2
    const turn = bot.look(bot.entity.yaw + 0.1, 0)
    await bot.waitForTicks(2)
    await turn
    assert.ok(packets.length >= 2)
    assert.ok(packets.every(packet => packet.name === 'look'))
    assert.notStrictEqual(packets[0].yaw, 0)
    assert.strictEqual(bot.entity.position.x, 5)
  })

  for (const [reason, name, packet] of [
    ['the last passenger leaves', 'set_passengers', { entityId: 9, passengers: [] }],
    ['another passenger replaces the bot', 'set_passengers', { entityId: 9, passengers: [2] }],
    ['the vehicle is destroyed', 'entity_destroy', { entityIds: [9] }]
  ]) {
    mountedTest('1.16.5', `resumes movement after ${reason}`, async () => {
      bot._client.emit(name, packet)
      await teleport(2)
      await assertMoving()
    })
  }

  mountedTest('1.16.5', 'resumes movement on passenger removal without a teleport', async () => {
    await assertRiding()
    bot._client.emit('set_passengers', { entityId: 9, passengers: [] })
    await assertMoving()
  })

  mountedTest('1.8.8', 'rides and dismounts using attach_entity', async () => {
    await assertRiding()
    attach(-1)
    await assertMoving()
  })

  mountedTest('1.16.5', 'keeps riding when the previous vehicle loses its passengers and disappears', async () => {
    board(10)
    bot._client.emit('set_passengers', { entityId: 9, passengers: [] })
    bot._client.emit('entity_destroy', { entityIds: [9] })
    await teleport(2)
    await assertRiding()
  })
})
