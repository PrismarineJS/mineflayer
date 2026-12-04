const { Vec3 } = require('vec3')
const { performance } = require('perf_hooks')
const assert = require('assert')
const { onceWithCleanup } = require('../../lib/promise_utils')

// A dug block doesn't always become air. Ice broken over water becomes water, and so does a waterlogged block, and
// the bot may be sent only the water (a bot under the ice of a frozen lake, digging up through it, is). The dig
// must finish when the block is gone, not be aborted after the wait for an air block that never comes. Here the
// server turns the ice into water while the bot digs it, so the only update the bot gets is to water.
module.exports = () => async (bot) => {
  const groundY = bot.test.groundY
  const x = 10
  const z = 10

  const untilBlockIs = async (pos, names) => {
    const reached = () => names.includes(bot.blockAt(pos)?.name)
    if (reached()) return
    await onceWithCleanup(bot.world, 'blockUpdate', { timeout: 5000, checkCondition: reached })
  }

  await bot.test.becomeCreative()
  await bot.test.teleport(new Vec3(x, groundY + 2, z))
  await bot.waitForChunksToLoad()
  bot.chat(`/fill ${x - 2} ${groundY + 1} ${z - 2} ${x + 2} ${groundY + 4} ${z + 2} air`)
  bot.chat(`/fill ${x - 2} ${groundY} ${z - 2} ${x + 2} ${groundY} ${z + 2} stone`)
  await untilBlockIs(new Vec3(x, groundY, z), ['stone'])

  const icePos = new Vec3(x + 1, groundY + 1, z)
  await bot.test.setBlock({ x: icePos.x, y: icePos.y, z: icePos.z, blockName: 'ice' })
  await bot.test.teleport(new Vec3(x, groundY + 1, z))
  await bot.test.becomeSurvival()

  const ice = bot.blockAt(icePos)
  assert.strictEqual(ice?.name, 'ice', `expected ice to dig, got ${ice?.name}`)
  const digTime = bot.digTime(ice)
  const seen = []
  const start = performance.now()
  const digging = bot.dig(ice)
  // The dig turns to the block before it starts: change the block once the server has been told of the dig.
  while (!bot.targetDigBlock) await new Promise(resolve => setTimeout(resolve, 10))
  const onUpdate = (oldBlock, newBlock) => seen.push(`${newBlock?.name} at ${Math.round(performance.now() - start)}ms`)
  bot.on(`blockUpdate:${icePos}`, onUpdate)
  bot.chat(`/setblock ${icePos.x} ${icePos.y} ${icePos.z} water`)
  try {
    await digging
  } finally {
    bot.removeListener(`blockUpdate:${icePos}`, onUpdate)
  }
  const took = performance.now() - start

  // A server may send the ice back unchanged while it is dug (some do when a dig starts, and a busy one can send it
  // just before the water), and the dig rightly ignores that. What matters is the first update that changes the
  // block: it must be water, never air, or the dig would have finished the old way and this test would prove nothing.
  const firstChange = seen.find(update => !update.startsWith('ice '))
  assert(firstChange?.startsWith('water'), `the ice should have become water: ${seen.join(', ')}`)
  assert(took < digTime, `the dig should finish when the ice is gone, took ${Math.round(took)}ms (digTime ${digTime}ms): ${seen.join(', ')}`)
  // The dig is over: a new one can start at once.
  assert.strictEqual(bot.targetDigBlock, null)

  await bot.test.becomeCreative()
  bot.chat(`/fill ${x - 2} ${groundY + 1} ${z - 2} ${x + 2} ${groundY + 4} ${z + 2} air`)
}
