/* eslint-env mocha */

const assert = require('assert')
const EventEmitter = require('events')
const { Vec3 } = require('vec3')
const inject = require('../lib/plugins/physics')

describe('mounted physics', () => {
  it('keeps ticking and sends look without moving the rider', async () => {
    const bot = new EventEmitter()
    bot.registry = require('prismarine-registry')('1.20.4')
    bot.supportFeature = bot.registry.supportFeature
    bot.entity = { position: new Vec3(0, 0, 0), velocity: new Vec3(0, 0, 0) }
    bot.isAlive = true
    bot._client = new EventEmitter()
    bot._client.state = 'play'
    const packets = []
    bot._client.write = (name, data) => packets.push({ name, yaw: data.yaw })
    bot.blockAt = () => bot.vehicle ? {} : null
    inject(bot, {})

    try {
      bot.emit('login')
      const ready = new Promise(resolve => bot.once('forcedMove', resolve))
      bot._client.emit('position', { x: 0, y: 64, z: 0, yaw: 0, pitch: 0, flags: 0, teleportId: 1 })
      await ready
      packets.length = 0
      bot.vehicle = {}
      bot.emit('mount')
      bot.entity.position.x = 5
      let ticks = 0
      bot.on('physicsTick', () => ticks++)
      const turn = bot.look(bot.entity.yaw + 0.1, 0)
      await new Promise(resolve => bot._replyOnNextTick(resolve))
      await new Promise(resolve => bot._replyOnNextTick(resolve))
      assert.ok(ticks >= 2)
      await turn
      assert.ok(packets.length >= 2)
      assert.ok(packets.every(packet => packet.name === 'look'))
      assert.notStrictEqual(packets[0].yaw, 0)
    } finally {
      bot.emit('end')
    }
  })
})
