const { performance } = require('perf_hooks')
const { createTask } = require('../promise_utils')
const BlockFaces = require('prismarine-world').iterators.BlockFace
const { Vec3 } = require('vec3')

module.exports = inject

const TICK_MS = 50
const CONFIRM_TIMEOUT_MS = 5000

function inject (bot) {
  let activeDig = null
  let requestId = 0

  bot.targetDigBlock = null
  bot.targetDigFace = null
  bot.lastDigTime = null

  async function dig (block, forceLook, digFace) {
    if (block === null || block === undefined) {
      throw new Error('dig was called with an undefined or null block')
    }

    if (!digFace || typeof digFace === 'function') {
      digFace = 'auto'
    }

    const waitTime = bot.digTime(block)
    if (waitTime === Infinity) {
      throw new Error(`dig time for ${block?.name ?? block} is Infinity`)
    }

    const request = ++requestId
    let face = BlockFaces.TOP

    if (forceLook !== 'ignore') {
      if (digFace?.x || digFace?.y || digFace?.z) {
        // Determine the block face the bot should mine
        if (digFace.x) {
          face = digFace.x > 0 ? BlockFaces.EAST : BlockFaces.WEST
        } else if (digFace.y) {
          face = digFace.y > 0 ? BlockFaces.TOP : BlockFaces.BOTTOM
        } else if (digFace.z) {
          face = digFace.z > 0 ? BlockFaces.SOUTH : BlockFaces.NORTH
        }
        await bot.lookAt(
          block.position.offset(0.5, 0.5, 0.5).offset(digFace.x * 0.5, digFace.y * 0.5, digFace.z * 0.5),
          forceLook
        )
      } else if (digFace === 'raycast') {
        // Check faces that could be seen from the current position. If the delta is smaller then 0.5 that means the
        // bot can most likely not see the face as the block is 1 block thick
        // this could be false for blocks that have a smaller bounding box than 1x1x1
        const dx = bot.entity.position.x - (block.position.x + 0.5)
        const dy = bot.entity.position.y + bot.entity.eyeHeight - (block.position.y + 0.5)
        const dz = bot.entity.position.z - (block.position.z + 0.5)
        // Check y first then x and z
        const visibleFaces = {
          y: Math.sign(Math.abs(dy) > 0.5 ? dy : 0),
          x: Math.sign(Math.abs(dx) > 0.5 ? dx : 0),
          z: Math.sign(Math.abs(dz) > 0.5 ? dz : 0)
        }
        const validFaces = []
        const closerBlocks = []
        for (const i in visibleFaces) {
          if (!visibleFaces[i]) continue // skip as this face is not visible
          // target position on the target block face. -> 0.5 + (current face) * 0.5
          const targetPos = block.position.offset(
            0.5 + (i === 'x' ? visibleFaces[i] * 0.5 : 0),
            0.5 + (i === 'y' ? visibleFaces[i] * 0.5 : 0),
            0.5 + (i === 'z' ? visibleFaces[i] * 0.5 : 0)
          )
          const startPos = bot.entity.position.offset(0, bot.entity.eyeHeight, 0)
          const rayBlock = bot.world.raycast(startPos, targetPos.clone().subtract(startPos).normalize(), 5)
          if (rayBlock) {
            if (startPos.distanceTo(rayBlock.intersect) < startPos.distanceTo(targetPos)) {
              // Block is closer then the raycasted block
              closerBlocks.push(rayBlock)
              // continue since if distance is ever less, then we did not intersect the block we wanted,
              // meaning that the position of the intersected block is not what we want.
              continue
            }
            const rayPos = rayBlock.position
            if (
              rayPos.x === block.position.x &&
              rayPos.y === block.position.y &&
              rayPos.z === block.position.z
            ) {
              validFaces.push({
                face: rayBlock.face,
                targetPos: rayBlock.intersect
              })
            }
          }
        }

        if (validFaces.length > 0) {
          // Chose closest valid face
          let closest
          let distSqrt = 999
          for (const i in validFaces) {
            const tPos = validFaces[i].targetPos
            const cDist = new Vec3(tPos.x, tPos.y, tPos.z).distanceSquared(
              bot.entity.position.offset(0, bot.entity.eyeHeight, 0)
            )
            if (distSqrt > cDist) {
              closest = validFaces[i]
              distSqrt = cDist
            }
          }
          await bot.lookAt(closest.targetPos, forceLook)
          face = closest.face
        } else if (closerBlocks.length === 0 && block.shapes.length === 0) {
          // no other blocks were detected and the block has no shapes.
          // The block in question is replaceable (like tall grass) so we can just dig it
          // TODO: do AABB + ray intercept check to this position for digFace.
          await bot.lookAt(block.position.offset(0.5, 0.5, 0.5), forceLook)
        } else {
          // Block is obstructed return error?
          throw new Error('Block not in view')
        }
      } else {
        await bot.lookAt(block.position.offset(0.5, 0.5, 0.5), forceLook)
      }
    }

    if (request !== requestId) throw new Error('Digging aborted')
    activeDig?.abort(new Error('Digging aborted'), face)
    if (request !== requestId) throw new Error('Digging aborted')

    const task = createTask()
    const eventName = `blockUpdate:${block.position}`
    const instant = waitTime <= 0
    const operation = { abort }
    let swingInterval
    let timer
    let status = 0
    let sequence
    let acknowledged = false
    let solidUpdate = false

    function cleanup () {
      clearInterval(swingInterval)
      clearTimeout(timer)
      bot.removeListener(eventName, onBlockUpdate)
      bot.removeListener('chunkColumnUnload', onChunkUnload)
      bot._client.removeListener('acknowledge_player_digging', onDigAck)
      activeDig = null
      bot.targetDigBlock = null
      bot.targetDigFace = null
      bot.lastDigTime = performance.now()
    }

    function abort (error, cancelFace) {
      if (activeDig !== operation) return
      cleanup()
      task.cancel(error)
      try {
        if (cancelFace !== undefined) {
          bot._client.write('block_dig', { status: 1, location: block.position, face: cancelFace, sequence: 0 })
        }
      } finally {
        bot.emit('diggingAborted', block)
      }
    }

    function onBlockUpdate (oldBlock, newBlock) {
      if (activeDig !== operation) return
      if (!newBlock) return abort(new Error('Digging aborted: target unloaded'))
      const removed = newBlock.type === 0 || newBlock.name === 'cave_air' || newBlock.name === 'void_air' ||
        (newBlock.name === 'water' && block.getProperties?.().waterlogged === true)
      if (!removed) {
        // A solid update can also precede a delayed break, so keep waiting for removal.
        if (instant || status === 2) solidUpdate = true
        return
      }
      cleanup()
      task.finish()
      bot.emit('diggingCompleted', newBlock)
    }

    function onChunkUnload (corner) {
      if (Math.floor(block.position.x / 16) === Math.floor(corner.x / 16) &&
          Math.floor(block.position.z / 16) === Math.floor(corner.z / 16)) {
        abort(new Error('Digging aborted: target unloaded'))
      }
    }

    function onDigAck (packet) {
      if (packet.sequenceId !== undefined) {
        // Modern cumulative ACKs mean "processed", not "the block broke".
        if ((instant || status === 2) && packet.sequenceId >= sequence) acknowledged = true
        return
      }
      // Legacy acknowledgements include the action, outcome and authoritative state.
      if (!packet.location || !block.position.equals(packet.location) || packet.status !== status) return
      // Apply a refusal's state without letting it complete this dig.
      if (!packet.successful) bot.removeListener(eventName, onBlockUpdate)
      if (packet.block !== bot.blockAt(block.position)?.stateId) bot._updateBlockState(block.position, packet.block)
      if (!packet.successful) abort(new Error('Digging refused by server'))
    }

    function waitForConfirmation () {
      timer = setTimeout(() => {
        const message = solidUpdate || acknowledged
          ? 'Digging not confirmed by server: target block remains'
          : 'Digging timed out waiting for a server block update'
        abort(new Error(message))
      }, CONFIRM_TIMEOUT_MS)
    }

    function finishDigging () {
      clearInterval(swingInterval)
      status = 2
      try {
        sequence = bot._nextSequence()
        waitForConfirmation()
        bot._client.write('block_dig', { status, location: block.position, face, sequence })
      } catch (error) {
        abort(error)
      }
    }

    function swing () {
      try {
        bot.swingArm()
      } catch (error) {
        abort(error)
      }
    }

    activeDig = operation
    bot.targetDigBlock = block
    bot.targetDigFace = face
    bot.on(eventName, onBlockUpdate)
    bot.on('chunkColumnUnload', onChunkUnload)
    bot._client.on('acknowledge_player_digging', onDigAck)
    try {
      sequence = bot._nextSequence()
      bot._client.write('block_dig', { status, location: block.position, face, sequence })
      if (activeDig === operation) {
        if (instant) {
          waitForConfirmation()
        } else {
          // Leave one tick of slack for START/STOP landing on opposite tick boundaries.
          timer = setTimeout(finishDigging, Math.ceil(waitTime / TICK_MS) * TICK_MS + TICK_MS)
          swingInterval = setInterval(swing, 350)
        }
        swing()
      }
    } catch (error) {
      abort(error)
    }
    await task.promise
  }

  bot.on('death', () => {
    try {
      bot.removeAllListeners('diggingAborted')
      bot.removeAllListeners('diggingCompleted')
      bot.stopDigging()
    } catch (_) {}
  })

  bot.on('end', () => {
    requestId++
    activeDig?.abort(new Error('Digging aborted: disconnected'))
  })

  function canDigBlock (block) {
    return (
      block &&
      block.diggable &&
      block.position.offset(0.5, 0.5, 0.5).distanceTo(bot.entity.position.offset(0, 1.65, 0)) <= 5.1
    )
  }

  function digTime (block) {
    let type = null
    let enchantments = []

    // Retrieve currently held item ID and active enchantments from heldItem
    const currentlyHeldItem = bot.heldItem
    if (currentlyHeldItem) {
      type = currentlyHeldItem.type
      enchantments = currentlyHeldItem.enchants
    }

    // Append helmet enchantments (because Aqua Affinity actually affects dig speed)
    const headEquipmentSlot = bot.getEquipmentDestSlot('head')
    const headEquippedItem = bot.inventory.slots[headEquipmentSlot]
    if (headEquippedItem) {
      const helmetEnchantments = headEquippedItem.enchants
      enchantments = enchantments.concat(helmetEnchantments)
    }

    const creative = bot.game.gameMode === 'creative'
    return block.digTime(
      type,
      creative,
      ['water', 'flowing_water'].includes(bot._getBlockAtEyeLevel()?.name),
      !bot.entity.onGround,
      enchantments,
      bot.entity.effects
    )
  }

  bot._getBlockAtEyeLevel = () => bot.entity.position && bot.blockAt(bot.entity.position.offset(0, bot.entity.eyeHeight, 0))
  bot.dig = dig
  bot.stopDigging = () => {
    requestId++
    activeDig?.abort(new Error('Digging aborted'), BlockFaces.BOTTOM)
  }
  bot.canDigBlock = canDigBlock
  bot.digTime = digTime
}
