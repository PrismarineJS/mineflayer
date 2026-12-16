/* eslint-env mocha */

const EventEmitter = require('events')
const assert = require('assert')
const registry = require('minecraft-data')('1.21.6')
const inject = require('../lib/plugins/chat')

function createBot () {
  const bot = new EventEmitter()
  bot.registry = registry
  bot._client = new EventEmitter()
  bot.supportFeature = () => false
  inject(bot, {})
  return bot
}

function collectEvents (bot) {
  const events = []
  bot.on('chat', (username, message) => events.push({ type: 'chat', username, message }))
  bot.on('whisper', (username, message) => events.push({ type: 'whisper', username, message }))
  return events
}

describe('default chat patterns', () => {
  it('emits chat with the full name of a hyphenated player', () => {
    const bot = createBot()
    const events = collectEvents(bot)

    bot.emit('messagestr', '<Probe-One> hello', 'chat', { translate: '' })

    assert.deepStrictEqual(events, [{ type: 'chat', username: 'Probe-One', message: 'hello' }])
  })

  it('emits whisper with the full name of a hyphenated player', () => {
    const bot = createBot()
    const events = collectEvents(bot)

    bot.emit('messagestr', 'Probe-One whispers to you: hi', 'chat', { translate: '' })

    assert.deepStrictEqual(events, [{ type: 'whisper', username: 'Probe-One', message: 'hi' }])
  })

  it('keeps parsing names with underscores', () => {
    const bot = createBot()
    const events = collectEvents(bot)

    bot.emit('messagestr', '<Probe_Two> hello', 'chat', { translate: '' })

    assert.deepStrictEqual(events, [{ type: 'chat', username: 'Probe_Two', message: 'hello' }])
  })

  it('does not treat a leading-dot chat prefix as part of the name', () => {
    const bot = createBot()
    const events = collectEvents(bot)

    bot.emit('messagestr', '.Steve whispers to you: hi', 'chat', { translate: '' })

    assert.deepStrictEqual(events, [{ type: 'whisper', username: 'Steve', message: 'hi' }])
  })
})
