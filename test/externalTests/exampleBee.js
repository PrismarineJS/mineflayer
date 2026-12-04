const assert = require('assert')

const { onceWithCleanup } = require('../../lib/promise_utils')

module.exports = () => async (bot) => {
  await bot.test.runExample('examples/bee.js', async (name) => {
    assert.strictEqual(name, 'bee')
    // Wait for the server to confirm the op instead of sleeping a fixed 2s.
    const opped = onceWithCleanup(bot, 'messagestr', {
      timeout: 5000,
      checkCondition: (msg) => msg.includes(`Opped ${name}`) || msg.includes(`Made ${name} a server operator`)
    })
    // A retry logs the example in again under the same name, and the server still has it
    // as an operator from the attempt before. Since 1.13 an /op of an operator changes
    // nothing and prints no "Made ... a server operator", so the wait above would time
    // out and fail every retry. Taking the op away first makes each /op a real one.
    bot.chat(`/deop ${name}`)
    bot.chat(`/op ${name}`) // to counteract spawn protection
    await opped
    await bot.test.tellAndListen(name, 'fly', (message) => {
      if (message !== 'My flight was amazing !') {
        assert.fail(`Unexpected message: ${message}`) // error
      }
      return true // stop listening
    })
  })
}
