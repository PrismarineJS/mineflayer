const { Vec3 } = require('vec3')

module.exports = inject

// The server raycasts from the player's eyes to the block, so clicking a face
// that another block covers does nothing and no window ever opens. Vanilla
// clients therefore always use the face the player is looking at; pick the
// reachable face that points most directly at the player instead of blindly
// clicking the top face.
const FACES = [
  [1, 0, 0], [-1, 0, 0],
  [0, 0, 1], [0, 0, -1],
  [0, 1, 0], [0, -1, 0]
]

function isExposed (bot, block, dir) {
  const neighbour = bot.blockAt(block.position.plus(dir))
  // An unloaded chunk gives null: do not treat that as open space.
  return neighbour != null && neighbour.boundingBox === 'empty'
}

function reachableFace (bot, block) {
  const centre = block.position.offset(0.5, 0.5, 0.5)
  const entity = bot.entity
  const eye = entity ? entity.position.offset(0, (entity.height || 1.62) * 0.9, 0) : centre.offset(0, 1, 0)
  const toward = eye.minus(centre)
  const ranked = FACES
    .map(([x, y, z]) => new Vec3(x, y, z))
    .sort((a, b) => b.dot(toward) - a.dot(toward))
  for (const dir of ranked) {
    if (isExposed(bot, block, dir)) return dir
  }
  return null
}

function cursorOnFace (dir) {
  return new Vec3(0.5 + dir.x * 0.5, 0.5 + dir.y * 0.5, 0.5 + dir.z * 0.5)
}

function inject (bot) {
  const allowedWindowTypes = ['minecraft:generic', 'minecraft:chest', 'minecraft:dispenser', 'minecraft:ender_chest', 'minecraft:shulker_box', 'minecraft:hopper', 'minecraft:container', 'minecraft:dropper', 'minecraft:trapped_chest', 'minecraft:barrel', 'minecraft:white_shulker_box', 'minecraft:orange_shulker_box', 'minecraft:magenta_shulker_box', 'minecraft:light_blue_shulker_box', 'minecraft:yellow_shulker_box', 'minecraft:lime_shulker_box', 'minecraft:pink_shulker_box', 'minecraft:gray_shulker_box', 'minecraft:light_gray_shulker_box', 'minecraft:cyan_shulker_box', 'minecraft:purple_shulker_box', 'minecraft:blue_shulker_box', 'minecraft:brown_shulker_box', 'minecraft:green_shulker_box', 'minecraft:red_shulker_box', 'minecraft:black_shulker_box']
  function matchWindowType (window) {
    for (const type of allowedWindowTypes) {
      if (window.type.startsWith(type)) return true
    }
    return false
  }

  async function openContainer (containerToOpen, direction, cursorPos) {
    let chest
    if (containerToOpen.constructor.name === 'Block' && allowedWindowTypes.map(name => name.replace('minecraft:', '')).includes(containerToOpen.name)) {
      if (direction === undefined) {
        const face = reachableFace(bot, containerToOpen)
        if (face !== null) {
          direction = face
          if (cursorPos === undefined) cursorPos = cursorOnFace(face)
        }
      }
      chest = await bot.openBlock(containerToOpen, direction, cursorPos)
    } else if (containerToOpen.constructor.name === 'Entity') {
      chest = await bot.openEntity(containerToOpen)
    } else {
      throw new Error('containerToOpen is neither a block nor an entity')
    }

    if (!matchWindowType(chest)) { throw new Error('Non-container window used as a container: ' + JSON.stringify(chest)) }
    return chest
  }

  bot.openContainer = openContainer
  bot.openChest = openContainer
  bot.openDispenser = openContainer
}
