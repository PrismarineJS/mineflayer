const assert = require('assert')

const { onceWithCleanup } = require('../../lib/promise_utils')

module.exports = () => async (bot) => {
  await bot.test.runExample('examples/digger.js', async (name) => {
    assert.strictEqual(name, 'digger')
    // Both commands must be confirmed before digging: the op counteracts
    // spawn protection and the dirt is needed by the later equip step.
    const opped = onceWithCleanup(bot, 'messagestr', {
      timeout: 5000,
      checkCondition: (msg) => msg.includes(`Opped ${name}`) || msg.includes(`Made ${name} a server operator`)
    })
    // Old versions render the give feedback with unsubstituted placeholders
    // ("Given [Dirt] * %d to 64"), so only the prefix can be matched.
    const given = onceWithCleanup(bot, 'messagestr', {
      timeout: 5000,
      checkCondition: (msg) => msg.startsWith('Given') || msg.startsWith('Gave')
    })
    // The harness puts the ground back only around the origin, and this example digs and
    // builds at x=50, where the child bot is teleported. A retry would find the blocks the
    // attempt before left there, so put that spot back first: dirt where the dig and the
    // build happen (any block will do to dig), and air above. These run before the /op and
    // /give below, which are waited for, so the ground is back before the bot is told to dig.
    const groundY = bot.test.groundY
    bot.chat(`/fill 48 ${groundY - 2} -2 52 ${groundY - 1} 2 dirt`)
    bot.chat(`/fill 48 ${groundY} -2 52 ${groundY + 2} 2 air`)
    // A retry logs the example in again under the same name, and the server still has it
    // as an operator from the attempt before. Since 1.13 an /op of an operator changes
    // nothing and prints no "Made ... a server operator", so the wait above would time
    // out and fail every retry. Taking the op away first makes each /op a real one.
    bot.chat(`/deop ${name}`)
    bot.chat(`/op ${name}`) // to counteract spawn protection
    bot.chat(`/give ${name} dirt 64`)
    await Promise.all([opped, given])
    await bot.test.tellAndListen(name, 'dig', (message) => {
      if (message.startsWith('starting')) {
        return false // continue to listen
      } else if (message.startsWith('finished')) {
        return true // stop listening
      }
      assert.fail(`Unexpected message: ${message}`) // error
    })
    await bot.test.tellAndListen(name, 'equip dirt', (message) => {
      if (!message.startsWith('equipped dirt')) {
        assert.fail(`Unexpected message: ${message}`) // error
      }
      return true // stop listening
    })
    await bot.test.tellAndListen(name, 'build', (message) => {
      if (message !== 'Placing a block was successful') {
        assert.fail(`Unexpected message: ${message}`) // error
      }
      return true // stop listening
    })
  })
}
