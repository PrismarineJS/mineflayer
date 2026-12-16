// Compiled with --noEmit. Nothing here runs or connects to a server.
import type { Client } from 'minecraft-protocol'
import { type Bot, type Plugin, createBot, latestSupportedVersion, supportFeature } from 'mineflayer'

declare function expectType<T> (value: T): void

function checkPublicTypes (client: Client) {
  const plugin: Plugin = (bot, options) => {
    expectType<string>(bot.username)
    expectType<boolean | undefined>(options.physicsEnabled)
  }

  // An existing client can be supplied instead of a username.
  expectType<Bot>(createBot({ client }))
  const bot = createBot({ username: 'Example', plugins: { plugin }, mainHand: 'left' })
  // @ts-expect-error The hand must be 'left' or 'right'.
  createBot({ username: 'Example', mainHand: 'middle' })

  expectType<boolean>(supportFeature('blockStateId', latestSupportedVersion))
  bot.loadPlugin(plugin)
  expectType<boolean>(bot.hasPlugin(plugin))

  bot.on('playerJoined', player => {
    expectType<string>(player.username)
    expectType<number>(player.ping)
  })
  bot.on('heldItemChanged', item => {
    // @ts-expect-error The hand may be empty.
    expectType<string>(item.name)
    if (item !== null) expectType<string>(item.name)
  })

  expectType<Promise<string[]>>(bot.tabComplete(''))
  expectType<Promise<void>>(bot.waitForTicks(1))
  // @ts-expect-error Tick counts must be numbers.
  bot.waitForTicks('1')
}
