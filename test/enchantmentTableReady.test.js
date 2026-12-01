/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const inject = require('../lib/plugins/enchantment_table')

function fakeBot (properties) {
  const client = new EventEmitter()
  let markReady
  const ready = Promise.race([
    new Promise(resolve => { markReady = resolve }),
    new Promise(resolve => setTimeout(() => resolve(false), 100))
  ])
  const bot = {
    _client: {
      on: client.on.bind(client),
      removeListener: client.removeListener.bind(client),
      emit: client.emit.bind(client),
      write: () => {}
    },
    openBlock: async () => {
      const table = new EventEmitter()
      table.once('ready', () => markReady(true))
      table.id = 7
      table.type = 'minecraft:enchantment_table'
      table.slots = []
      // The window and its properties arrive in one socket read, before the
      // await in openEnchantmentTable resumes.
      for (const property of properties) client.emit('craft_progress_bar', { windowId: 7, ...property })
      return table
    },
    putAway: async () => {},
    moveSlotItem: async () => {}
  }
  inject(bot)
  return { bot, client, ready }
}

async function openWithReadyWait (properties) {
  const { bot, client, ready } = fakeBot(properties)
  const table = await bot.openEnchantmentTable({ name: 'enchanting_table' })
  return { table, client, ready }
}

describe('enchantment table window properties', () => {
  it('keeps the levels sent in the same read as the window', async () => {
    const { table, ready } = await openWithReadyWait([
      { property: 0, value: 1 },
      { property: 1, value: 5 },
      { property: 2, value: 0 },
      { property: 3, value: 12345 },
      { property: 4, value: 10 },
      { property: 7, value: 2 }
    ])
    assert.deepStrictEqual(table.enchantments.map(e => e.level), [1, 5, 0])
    assert.strictEqual(table.xpseed, 12345)
    assert.strictEqual(await ready, true)
  })

  it('becomes ready when a server never sends a zero level', async () => {
    const { table, ready } = await openWithReadyWait([
      { property: 0, value: 2 },
      { property: 1, value: 6 },
      { property: 3, value: 999 }
    ])
    assert.deepStrictEqual(table.enchantments.map(e => e.level), [2, 6, 0])
    assert.strictEqual(await ready, true)
  })

  it('removes the property listener when the table closes', async () => {
    const { table, client, ready } = await openWithReadyWait([{ property: 0, value: 1 }])
    await ready
    assert.strictEqual(client.listenerCount('craft_progress_bar'), 1)
    table.emit('close')
    assert.strictEqual(client.listenerCount('craft_progress_bar'), 0)
  })
})
