const assert = require('assert')
const { Vec3 } = require('vec3')
const { onceWithCleanup } = require('../../lib/promise_utils')

// The server must place from the slot the bot selects, also when it is the one selected before the death
module.exports = () => async (bot) => {
  const Item = require('prismarine-item')(bot.registry)
  const item = (name) => new Item(bot.registry.itemsByName[name].id, 1)

  bot.setQuickBarSlot(3)

  const spawned = onceWithCleanup(bot, 'spawn', { timeout: 10000 })
  bot.test.selfKill()
  await spawned
  await bot.test.resetState()

  await bot.test.setInventorySlot(36, item('dirt'))
  await bot.test.setInventorySlot(39, item('stone'))
  bot.setQuickBarSlot(3)

  const ground = bot.blockAt(bot.entity.position.offset(2, -1, 0))
  try {
    await bot.placeBlock(ground, new Vec3(0, 1, 0))
  } finally {
    bot.setQuickBarSlot(0) // the other tests put what they hold into slot 36
  }
  assert.strictEqual(bot.blockAt(ground.position.offset(0, 1, 0)).name, 'stone')
}
