/* eslint-env mocha */

const mineflayer = require('../')
const mc = require('minecraft-protocol')
const assert = require('assert')
const { once } = require('../lib/promise_utils')
const { getPort } = require('./common/util')

for (const supportedVersion of mineflayer.testedVersions) {
  describe(`set_passengers detach removed passengers ${supportedVersion}v`, function () {
    this.timeout(10 * 1000)
    let bot
    let server

    beforeEach(async function () {
      const PORT = await getPort()
      server = mc.createServer({
        'online-mode': false,
        version: supportedVersion,
        port: PORT
      })
      await once(server, 'listening')
      bot = mineflayer.createBot({
        username: 'player',
        version: supportedVersion,
        port: PORT
      })
      await once(bot, 'inject_allowed')
      // The handler under test reads bot.entity.id, which is only set by the
      // login packet; give the bot a player entity without a full login.
      const Entity = require('prismarine-entity')(supportedVersion)
      bot.entity = new Entity(0)
      bot.entities[0] = bot.entity
    })

    afterEach((done) => {
      if (bot._client.ended) done()
      else bot.on('end', () => done())
      server.close()
    })

    // The vehicle must already exist in bot.entities, as it would after a
    // real spawn_entity packet; set_passengers only looks it up.
    function seedVehicle (id) {
      const Entity = require('prismarine-entity')(supportedVersion)
      bot.entities[id] = new Entity(id)
      return bot.entities[id]
    }

    it("emits 'dismount' and clears bot.vehicle when the server drops the bot from the passenger list (#4250)", function () {
      const mounts = []
      const dismounts = []
      bot.on('mount', () => mounts.push(bot.vehicle))
      bot.on('dismount', (vehicle) => dismounts.push(vehicle))

      seedVehicle(100)
      bot._client.emit('set_passengers', { entityId: 100, passengers: [0] })
      assert.strictEqual(mounts.length, 1)
      assert.strictEqual(bot.vehicle.id, 100)
      assert.strictEqual(bot.entity.vehicle.id, 100)
      const vehicle = bot.vehicle
      assert.deepStrictEqual(vehicle.passengers.map((e) => e.id), [0])

      // The server dismounts the bot by sending the vehicle with the bot
      // missing from the passenger list (no entityId === -1 packet).
      bot._client.emit('set_passengers', { entityId: 100, passengers: [] })
      assert.strictEqual(dismounts.length, 1, 'dismount should fire once')
      assert.strictEqual(dismounts[0], vehicle)
      assert.strictEqual(bot.vehicle, null)
      assert.strictEqual(bot.entity.vehicle, null)
      assert.deepStrictEqual(vehicle.passengers, [])
    })

    it('detaches a non-bot passenger dropped from the list while the bot keeps riding (#4250)', function () {
      const dismounts = []
      bot.on('dismount', (vehicle) => dismounts.push(vehicle))

      seedVehicle(100)
      bot._client.emit('set_passengers', { entityId: 100, passengers: [0, 7] })
      assert.strictEqual(bot.vehicle.id, 100)
      const vehicle = bot.vehicle
      const other = bot.entities[7]
      assert.strictEqual(other.vehicle, vehicle)
      assert.deepStrictEqual(vehicle.passengers.map((e) => e.id).sort(), [0, 7])

      bot._client.emit('set_passengers', { entityId: 100, passengers: [0] })
      assert.strictEqual(other.vehicle, null)
      assert.deepStrictEqual(vehicle.passengers.map((e) => e.id), [0])
      assert.strictEqual(bot.vehicle, vehicle)
      assert.strictEqual(bot.entity.vehicle, vehicle)
      assert.strictEqual(dismounts.length, 0, 'the bot was not dismounted')
    })

    it('keeps riders mounted when the server re-lists the same passengers (#4250)', function () {
      const dismounts = []
      bot.on('dismount', (vehicle) => dismounts.push(vehicle))

      seedVehicle(100)
      bot._client.emit('set_passengers', { entityId: 100, passengers: [0] })
      bot._client.emit('set_passengers', { entityId: 100, passengers: [0] })
      assert.strictEqual(bot.vehicle.id, 100)
      assert.strictEqual(bot.entity.vehicle.id, 100)
      assert.strictEqual(dismounts.length, 0)
      assert.deepStrictEqual(bot.vehicle.passengers.map((e) => e.id), [0])
    })
  })
}
