const assert = require('assert')
const { onceWithCleanup, sleep } = require('../../lib/promise_utils')

module.exports = () => async (bot) => {
  if (bot.registry.isOlderThan('1.9')) return // the server moves boats

  let name = 'boat'
  if (bot.supportFeature('entityNameUpperCaseNoUnderscore')) name = 'Boat'
  else if (bot.registry.entitiesByName.oak_boat) name = 'oak_boat'

  // A pool from x -5 to 5, with the boat at its west end facing east
  const y = bot.test.groundY
  bot.chat(`/fill -5 ${y - 1} 2 5 ${y - 1} 5 water`)
  bot.chat(`/fill 6 ${y} 2 6 ${y + 1} 5 stone`)
  await bot.test.awaitCommandsProcessed('pool-ready')
  await bot.test.becomeSurvival()
  bot.creative.stopFlying()
  const spawned = onceWithCleanup(bot, 'entitySpawn', { timeout: 5000, checkCondition: e => e.name === name })
  bot.chat(`/summon ${name} -3.5 ${y} 4 {Rotation:[-90f,0f]}`)
  const [boat] = await spawned

  let corrections = 0
  const onCorrection = () => { corrections++ }
  const mounted = onceWithCleanup(bot, 'mount', { timeout: 5000 })
  bot.mount(boat)
  await mounted
  await sleep(500)
  bot._client.on('vehicle_move', onCorrection)
  assert(Math.abs(boat.position.y - (y - 0.45)) < 0.25, `floats at ${boat.position}`)

  // Forward goes where the boat points, and stops at the wall
  const from = boat.position.clone()
  bot.moveVehicle(0, 1)
  await sleep(500)
  assert(boat.position.x > from.x + 0.5, `did not move: ${boat.position}`)
  await sleep(2500)
  const wall = 6 - boat.width / 2
  assert(Math.abs(boat.position.x - wall) < 0.05, `not at the wall: ${boat.position}`)
  assert(Math.abs(boat.position.z - from.z) < 0.1, `drifted: ${boat.position}`)

  // Backward, turning left
  const yaw = boat.yaw
  bot.moveVehicle(1, -1)
  await sleep(500)
  bot.moveVehicle(0, 0)
  assert(boat.yaw > yaw && boat.yaw < yaw + Math.PI, `turned from ${yaw} to ${boat.yaw}`)
  await sleep(1500)
  assert(boat.position.x < wall - 0.05, `did not back off: ${boat.position}`)
  assert(bot.entity.position.distanceTo(boat.position) < 1)

  // Losing the boat leaves us on our own feet
  assert.strictEqual(corrections, 0, 'the server moved the boat back')
  bot._client.removeListener('vehicle_move', onCorrection)
  const last = boat.position.clone()
  const dismounted = onceWithCleanup(bot, 'dismount', { timeout: 5000 })
  bot.chat(`/kill @e[type=${name}]`)
  await dismounted
  assert.strictEqual(bot.vehicle, null)

  // The server has us where we rowed to, and we fall like anyone
  await sleep(500) // some versions send a position for losing the boat as well
  const moved = onceWithCleanup(bot, 'forcedMove', { timeout: 5000 })
  bot.chat(`/tp ${bot.username} ~ ~3 ~`)
  await moved
  const { x, y: height, z } = bot.entity.position
  assert(Math.hypot(x - last.x, z - last.z) < 1, `server has us at ${bot.entity.position}, boat was at ${last}`)
  await sleep(500)
  assert(bot.entity.position.y < height - 0.5, 'physics did not resume')
}
