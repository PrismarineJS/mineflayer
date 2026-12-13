/* eslint-env mocha */

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const injectEntities = require('../lib/plugins/entities')

describe('entity tracking', function () {
  it('invalidates and announces old entities when login resets the entity list', function () {
    const bot = new EventEmitter()
    bot.version = '1.21.4'
    bot.registry = require('prismarine-registry')(bot.version)
    bot.supportFeature = name => bot.registry.supportFeature(name)
    bot._client = new EventEmitter()
    bot._client.username = 'testbot'
    injectEntities(bot)

    const gone = []
    bot.on('entityGone', entity => gone.push(entity))
    bot._client.emit('login', { entityId: 1 })
    assert.deepEqual(gone, [])

    const oldBot = bot.entity
    bot._client.emit('login', { entityId: 2 })
    assert.deepEqual(gone, [oldBot])
    assert.equal(oldBot.isValid, false)
    assert.deepEqual(Object.values(bot.entities), [bot.entity])
    assert.equal(bot.entity.id, 2)
  })
})
