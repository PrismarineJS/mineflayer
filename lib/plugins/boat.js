const { Vec3 } = require('vec3')
const conv = require('../conversions')

module.exports = inject

// Since 1.9 the server does not simulate a boat that a player is steering: the client does, and
// reports where the boat went. The numbers below are those of the vanilla client.
const TICK_MS = 50
const GRAVITY = 0.04
const EPSILON = 1e-7
const SLIPPERINESS = { ice: 0.98, packed_ice: 0.98, frosted_ice: 0.98, blue_ice: 0.989, slime_block: 0.8, slime: 0.8 }
const WATER_PLANTS = new Set(['seagrass', 'tall_seagrass', 'kelp', 'kelp_plant', 'bubble_column'])

function inject (bot) {
  const isBoat = entity => /boat|raft/i.test(entity?.name ?? '')
  let boat = null // simulation state while we are the one steering
  let input = { left: 0, forward: 0 }

  // Height of the water in a block, 0 if there is none
  function waterHeight (pos) {
    const block = bot.blockAt(pos, false)
    if (!block) return 0
    if (WATER_PLANTS.has(block.name)) return 1
    const isWater = block.name === 'water' || block.name === 'flowing_water'
    if (!isWater && !block.getProperties?.().waterlogged) return 0
    const above = bot.blockAt(pos.offset(0, 1, 0), false)
    if (above && (above.name === 'water' || above.name === 'flowing_water' || WATER_PLANTS.has(above.name))) return 1
    const level = isWater ? block.metadata : 0
    return level >= 8 ? 8 / 9 : (8 - level) / 9
  }

  function * cells (minX, minY, minZ, maxX, maxY, maxZ) {
    for (let y = Math.floor(minY); y <= Math.floor(maxY); y++) {
      for (let x = Math.floor(minX); x <= Math.floor(maxX); x++) {
        for (let z = Math.floor(minZ); z <= Math.floor(maxZ); z++) yield new Vec3(x, y, z)
      }
    }
  }

  // Highest water surface touching the layers from minY to maxY under the boat, or null
  function surface (minY, maxY) {
    const { pos, half } = boat
    let top = null
    for (const cell of cells(pos.x - half, minY, pos.z - half, pos.x + half - EPSILON, maxY, pos.z + half - EPSILON)) {
      const height = waterHeight(cell)
      if (height > 0 && cell.y + height > minY) top = Math.max(top ?? -Infinity, cell.y + height)
    }
    return top
  }

  // Average slipperiness of what the boat rests on, 0 if nothing
  function groundFriction () {
    const { pos, half } = boat
    let sum = 0
    let count = 0
    for (const cell of cells(pos.x - half, pos.y - 0.001, pos.z - half, pos.x + half - EPSILON, pos.y - 0.001, pos.z + half - EPSILON)) {
      const block = bot.blockAt(cell, false)
      if (!block?.shapes.some(shape => Math.abs(cell.y + shape[4] - pos.y) < 0.002)) continue
      sum += SLIPPERINESS[block.name] ?? 0.6
      count++
    }
    return count ? sum / count : 0
  }

  // Move by velocity, stopping at blocks
  function move () {
    const { pos, vel, half, height } = boat
    const box = [pos.x - half, pos.y, pos.z - half, pos.x + half, pos.y + height, pos.z + half]
    const want = [vel.x, vel.y, vel.z]
    const reach = i => [Math.min(box[i], box[i] + want[i]), Math.max(box[i + 3], box[i + 3] + want[i])]
    const [x, y, z] = [reach(0), reach(1), reach(2)]
    const solids = []
    // One layer lower, because fences and walls are taller than their block
    for (const cell of cells(x[0], y[0] - 1, z[0], x[1], y[1], z[1])) {
      for (const s of bot.blockAt(cell, false)?.shapes ?? []) solids.push([cell.x + s[0], cell.y + s[1], cell.z + s[2], cell.x + s[3], cell.y + s[4], cell.z + s[5]])
    }
    const order = Math.abs(want[0]) < Math.abs(want[2]) ? [1, 2, 0] : [1, 0, 2]
    for (const i of order) {
      let d = want[i]
      for (const s of solids) {
        if ([0, 1, 2].some(j => j !== i && (s[j + 3] <= box[j] + EPSILON || s[j] >= box[j + 3] - EPSILON))) continue
        if (d > 0 && s[i] >= box[i + 3] - EPSILON) d = Math.min(d, s[i] - box[i + 3])
        else if (d < 0 && s[i + 3] <= box[i] + EPSILON) d = Math.max(d, s[i + 3] - box[i])
      }
      box[i] += d
      box[i + 3] += d
      const axis = 'xyz'[i]
      pos[axis] += d
      if (Math.abs(d - want[i]) > EPSILON) vel[axis] = 0
    }
    boat.onGround = want[1] < 0 && vel.y === 0
  }

  function tick () {
    if (bot.vehicle !== boat.entity) return stop()
    // Do nothing until the world around us has loaded
    if (!bot.blockAt(boat.pos, false)) return
    const { pos, vel, height } = boat

    const covered = surface(pos.y + height, pos.y + height + 0.001)
    const level = surface(pos.y, pos.y + 0.001)
    const friction = groundFriction()
    const before = boat.status
    boat.status = covered !== null ? 'under water' : level !== null ? 'water' : friction > 0 ? 'land' : 'air'

    if (before === 'air' && (boat.status === 'water' || boat.status === 'under water')) {
      // Landing on water: settle on its surface
      pos.y = surface(pos.y, pos.y + height) - height + 0.101
      vel.y = 0
      boat.status = 'water'
    } else {
      const drag = { water: 0.9, 'under water': 0.45, land: friction / 2, air: 0.9 }[boat.status]
      const lift = boat.status === 'water' ? (level - pos.y) / height : boat.status === 'under water' ? 0.01 : 0
      vel.x *= drag
      vel.z *= drag
      vel.y -= GRAVITY
      boat.turn *= drag
      if (lift > 0) vel.y = (vel.y + lift * (GRAVITY / 0.65)) * 0.75
    }

    const left = input.left > 0
    const right = input.left < 0
    const forward = input.forward > 0
    const backward = input.forward < 0
    let push = 0
    if (left) boat.turn--
    if (right) boat.turn++
    if (left !== right && !forward && !backward) push += 0.005
    boat.yaw += boat.turn
    if (forward) push += 0.04
    if (backward) push -= 0.005
    vel.x -= Math.sin(boat.yaw * Math.PI / 180) * push
    vel.z += Math.cos(boat.yaw * Math.PI / 180) * push
    move()

    bot._client.write('steer_boat', { leftPaddle: right || forward, rightPaddle: left || forward })
    bot._client.write('vehicle_move', { x: pos.x, y: pos.y, z: pos.z, yaw: boat.yaw, pitch: 0, onGround: boat.onGround })
    show()
  }

  // Keep the entities, and so everything that asks where the bot is, up to date
  function show () {
    const { entity, pos, vel } = boat
    const old = bot.entity.position.clone()
    entity.position.set(pos.x, pos.y, pos.z)
    entity.velocity.set(vel.x, vel.y, vel.z)
    entity.yaw = conv.fromNotchianYaw(boat.yaw)
    bot.entity.position.set(pos.x, pos.y + boat.seat, pos.z)
    bot.entity.velocity.set(0, 0, 0)
    bot.emit('entityMoved', entity)
    bot.emit('move', old)
  }

  function start () {
    const entity = bot.vehicle
    if (boat?.entity === entity && entity.passengers[0] === bot.entity) return // somebody else got in
    stop()
    // Before 1.9 the server moves boats, and only the first passenger steers
    if (!isBoat(entity) || !bot.registry.isNewerOrEqualTo('1.9') || entity.passengers[0] !== bot.entity) return
    input = { left: 0, forward: 0 }
    const height = entity.height || 0.5625
    boat = {
      entity,
      pos: entity.position.clone(),
      vel: new Vec3(0, 0, 0),
      yaw: conv.toNotchianYaw(entity.yaw),
      turn: 0, // degrees per tick
      half: (entity.width || 1.375) / 2,
      height,
      seat: /raft/.test(entity.name) ? height * 0.8888889 - 0.6 : height / 3 - 0.6,
      status: null,
      onGround: false
    }
    boat.timer = setInterval(tick, TICK_MS)
  }

  function stop () {
    if (boat) clearInterval(boat.timer)
    boat = null
  }

  bot.on('mount', start)
  bot.on('dismount', stop)
  bot.on('end', stop)
  bot._client.on('set_passengers', ({ entityId, passengers }) => {
    if (entityId === boat?.entity.id && !passengers.includes(bot.entity.id)) stop()
  })

  // The server disagrees about where the boat is
  bot._client.on('vehicle_move', (packet) => {
    if (!boat) return
    boat.pos.set(packet.x, packet.y, packet.z)
    boat.yaw = packet.yaw
    boat.vel.set(0, 0, 0)
    bot._client.write('vehicle_move', { x: packet.x, y: packet.y, z: packet.z, yaw: packet.yaw, pitch: packet.pitch, onGround: boat.onGround })
    show()
  })

  const steer = bot.moveVehicle
  bot.moveVehicle = (left, forward) => {
    input = { left, forward }
    steer(left, forward)
  }
}
