const assert = require('assert')
const { isDeepStrictEqual } = require('util')
const { Vec3 } = require('vec3')
const { once, sleep, createDoneTask, createTask, withTimeout } = require('../promise_utils')
const { toNotchianYaw, toNotchianPitch } = require('../conversions')

module.exports = inject

// ms to wait before clicking on a tool so the server can send the new
// damage information
const DIG_CLICK_TIMEOUT = 500
// The number of milliseconds to wait for the server to respond with consume completion.
// This number is larger than the eat time of 1.61 seconds to account for latency and low tps.
// The eat time comes from https://minecraft.wiki/w/Food#Usage
const CONSUME_TIMEOUT = 2500
// milliseconds to wait for the server to respond to a window click transaction
const WINDOW_TIMEOUT = 5000

const ALWAYS_CONSUMABLES = [
  'potion',
  'milk_bucket',
  'enchanted_golden_apple',
  'golden_apple'
]

function inject (bot, { hideErrors }) {
  const Item = require('prismarine-item')(bot.registry)
  const windows = require('prismarine-windows')(bot.version)
  const ChatMessage = require('prismarine-chat')(bot.registry)

  let eatingTask = createDoneTask()

  let nextActionNumber = 0 // < 1.17
  let stateId = -1
  if (bot.supportFeature('stateIdUsed')) {
    const listener = packet => { stateId = packet.stateId }
    bot._client.on('window_items', listener)
    bot._client.on('set_slot', listener)
  }
  const windowClickQueue = []
  let windowItems
  // The last window we closed client-side. The server applies our
  // close_window on a later tick and keeps syncing slots through the old
  // windowId until then — those trailing packets still describe the player
  // inventory (routed through the window's inventory region).
  let lastClosedWindow = null

  // 0-8, null = uninitialized
  // which quick bar slot is selected
  bot.quickBarSlot = null
  bot.inventory = windows.createWindow(0, 'minecraft:inventory', 'Inventory')
  bot.currentWindow = null
  bot.usingHeldItem = false

  Object.defineProperty(bot, 'heldItem', {
    get: function () {
      return bot.inventory.slots[bot.QUICK_BAR_START + bot.quickBarSlot]
    }
  })

  bot.on('spawn', () => {
    Object.defineProperty(bot.entity, 'equipment', {
      get: bot.supportFeature('doesntHaveOffHandSlot')
        ? function () {
          return [bot.heldItem, bot.inventory.slots[8], bot.inventory.slots[7],
            bot.inventory.slots[6], bot.inventory.slots[5]]
        }
        : function () {
          return [bot.heldItem, bot.inventory.slots[45], bot.inventory.slots[8],
            bot.inventory.slots[7], bot.inventory.slots[6], bot.inventory.slots[5]]
        }
    })
  })

  bot._client.on('entity_status', (packet) => {
    if (packet.entityId === bot.entity.id && packet.entityStatus === 9 && !eatingTask.done) {
      eatingTask.finish()
    }
    bot.usingHeldItem = false
  })

  let previousHeldItem = null
  bot.on('heldItemChanged', (heldItem) => {
    // we only disable the item if the item type or count changes
    if (
      heldItem?.type === previousHeldItem?.type && heldItem?.count === previousHeldItem?.count
    ) {
      previousHeldItem = heldItem
      return
    }
    if (!eatingTask.done) {
      eatingTask.finish()
    }
    bot.usingHeldItem = false
  })

  bot._client.on('set_cooldown', (packet) => {
    if (bot.heldItem && bot.heldItem.type !== packet.itemID) return
    if (!eatingTask.done) {
      eatingTask.finish()
    }
    bot.usingHeldItem = false
  })

  async function consume () {
    if (!eatingTask.done) {
      eatingTask.cancel(new Error('Consuming cancelled due to calling bot.consume() again'))
    }

    if (bot.game.gameMode !== 'creative' && !ALWAYS_CONSUMABLES.includes(bot.heldItem.name) && bot.food === 20) {
      throw new Error('Food is full')
    }

    eatingTask = createTask()

    activateItem()

    await withTimeout(eatingTask.promise, CONSUME_TIMEOUT)
  }

  function activateItem (offHand = false) {
    // use_item must not be sent for an empty hand
    if (!(offHand ? bot.inventory.slots[45] : bot.heldItem)) return
    bot.usingHeldItem = true

    if (bot.supportFeature('useItemWithBlockPlace')) {
      bot._client.write('block_place', {
        location: new Vec3(-1, 255, -1),
        direction: -1,
        heldItem: Item.toNotch(bot.heldItem),
        cursorX: -1,
        cursorY: -1,
        cursorZ: -1
      })
    } else if (bot.supportFeature('useItemWithOwnPacket')) {
      bot._client.write('use_item', {
        hand: offHand ? 1 : 0,
        sequence: bot._nextSequence(),
        rotation: {
          x: toNotchianYaw(bot.entity.yaw),
          y: toNotchianPitch(bot.entity.pitch)
        }
      })
    }
  }

  function deactivateItem () {
    const body = {
      status: 5,
      location: new Vec3(0, 0, 0),
      face: 5
    }

    if (bot.supportFeature('useItemWithOwnPacket')) {
      body.face = 0
      body.sequence = 0
    }

    bot._client.write('block_dig', body)

    bot.usingHeldItem = false
  }

  async function putSelectedItemRange (start, end, window, slot) {
    // put the selected item back indow the slot range in window

    // try to put it in an item that already exists and just increase
    // the count.

    while (window.selectedItem) {
      const item = window.findItemRange(start, end, window.selectedItem.type, window.selectedItem.metadata, true, window.selectedItem.nbt)

      if (item && item.stackSize !== item.count) { // something to join with
        await clickWindow(item.slot, 0, 0)
      } else { // nothing to join with
        const emptySlot = window.firstEmptySlotRange(start, end)
        if (emptySlot === null) { // no room left
          if (slot === null) { // no room => drop it
            await tossLeftover()
          } else { // if there is still some leftover and slot is not null, click slot
            await clickWindow(slot, 0, 0)
            await tossLeftover()
          }
        } else {
          await clickWindow(emptySlot, 0, 0)
        }
      }
    }

    async function tossLeftover () {
      if (window.selectedItem) {
        await clickWindow(-999, 0, 0)
      }
    }
  }

  async function activateBlock (block, direction, cursorPos) {
    direction = direction ?? new Vec3(0, 1, 0)
    const directionNum = vectorToDirection(direction) // The packet needs a number as the direction
    // The cursor must lie on the clicked face
    cursorPos = cursorPos ?? new Vec3(0.5 + direction.x * 0.5, 0.5 + direction.y * 0.5, 0.5 + direction.z * 0.5)
    // TODO: tell the server that we are not sneaking while doing this
    // The point the packet reports is the one the vanilla client's crosshair ray hit, so the head
    // faces it; looking at the block's middle instead claims a hit the rotation cannot produce.
    await bot.lookAt(block.position.plus(cursorPos), false)
    // place block message
    // TODO: logic below can likely be simplified
    if (bot.supportFeature('blockPlaceHasHeldItem')) {
      bot._client.write('block_place', {
        location: block.position,
        direction: directionNum,
        heldItem: Item.toNotch(bot.heldItem),
        cursorX: cursorPos.scaled(16).x,
        cursorY: cursorPos.scaled(16).y,
        cursorZ: cursorPos.scaled(16).z
      })
    } else if (bot.supportFeature('blockPlaceHasHandAndIntCursor')) {
      bot._client.write('block_place', {
        location: block.position,
        direction: directionNum,
        hand: 0,
        cursorX: cursorPos.scaled(16).x,
        cursorY: cursorPos.scaled(16).y,
        cursorZ: cursorPos.scaled(16).z
      })
    } else if (bot.supportFeature('blockPlaceHasHandAndFloatCursor')) {
      bot._client.write('block_place', {
        location: block.position,
        direction: directionNum,
        hand: 0,
        cursorX: cursorPos.x,
        cursorY: cursorPos.y,
        cursorZ: cursorPos.z
      })
    } else if (bot.supportFeature('blockPlaceHasInsideBlock')) {
      bot._client.write('block_place', {
        location: block.position,
        direction: directionNum,
        hand: 0,
        cursorX: cursorPos.x,
        cursorY: cursorPos.y,
        cursorZ: cursorPos.z,
        insideBlock: false,
        sequence: bot._nextSequence(), // 1.19.0+
        worldBorderHit: false // 1.21.3+
      })
    }

    // swing arm animation
    bot.swingArm()
  }

  async function activateEntity (entity) {
    // TODO: tell the server that we are not sneaking while doing this
    await bot.lookAt(entity.position.offset(0, 1, 0), false)
    bot._client.write('use_entity', {
      target: entity.id,
      mouse: 0, // interact with entity
      sneaking: false,
      hand: 0, // interact with the main hand
      location: new Vec3(0, 0, 0)
    })
  }

  async function activateEntityAt (entity, position) {
    // TODO: tell the server that we are not sneaking while doing this
    await bot.lookAt(position, false)
    bot._client.write('use_entity', {
      target: entity.id,
      mouse: 2, // interact with entity at
      sneaking: false,
      hand: 0, // interact with the main hand
      x: position.x - entity.position.x,
      y: position.y - entity.position.y,
      z: position.z - entity.position.z,
      location: position.subtract(entity.position)
    })
  }

  async function transfer (options) {
    const window = options.window || bot.currentWindow || bot.inventory
    const itemType = options.itemType
    const metadata = options.metadata
    const nbt = options.nbt
    let count = (options.count === undefined || options.count === null) ? 1 : options.count
    let firstSourceSlot = null

    // ranges
    const sourceStart = options.sourceStart
    const destStart = options.destStart
    assert.notStrictEqual(sourceStart, null)
    assert.notStrictEqual(destStart, null)
    const sourceEnd = options.sourceEnd === null ? sourceStart + 1 : options.sourceEnd
    const destEnd = options.destEnd === null ? destStart + 1 : options.destEnd

    await transferOne()

    async function transferOne () {
      if (count === 0) {
        await putSelectedItemRange(sourceStart, sourceEnd, window, firstSourceSlot)
        return
      }
      if (!window.selectedItem || window.selectedItem.type !== itemType ||
        (metadata != null && window.selectedItem.metadata !== metadata) ||
        (nbt != null && window.selectedItem.nbt !== nbt)) {
        // we are not holding the item we need. click it.
        const sourceItem = window.findItemRange(sourceStart, sourceEnd, itemType, metadata, false, nbt)
        const mcDataEntry = bot.registry.itemsArray.find(x => x.id === itemType)
        assert(mcDataEntry, 'Invalid itemType')
        if (!sourceItem) throw new Error(`Can't find ${mcDataEntry.name} in slots [${sourceStart} - ${sourceEnd}], (item id: ${itemType})`)
        if (firstSourceSlot === null) firstSourceSlot = sourceItem.slot
        // number of item that can be moved from that slot
        await clickWindow(sourceItem.slot, 0, 0)
      }
      await clickDest()

      async function clickDest () {
        assert.notStrictEqual(window.selectedItem.type, null)
        assert.notStrictEqual(window.selectedItem.metadata, null)
        let destItem
        let destSlot
        // special case for tossing
        if (destStart === -999) {
          destSlot = -999
        } else {
          // find a non full item that we can drop into
          destItem = window.findItemRange(destStart, destEnd,
            window.selectedItem.type, window.selectedItem.metadata, true, nbt)
          // if that didn't work find an empty slot to drop into
          destSlot = destItem
            ? destItem.slot
            : window.firstEmptySlotRange(destStart, destEnd)
          // if that didn't work, give up
          if (destSlot === null) {
            throw new Error('destination full')
          }
        }
        // move the maximum number of item that can be moved
        const destSlotCount = destItem && destItem.count ? destItem.count : 0
        const movedItems = Math.min(window.selectedItem.stackSize - destSlotCount, window.selectedItem.count)
        const target = destSlotCount + count
        const half = Math.floor(Math.min(destSlotCount + window.selectedItem.count, window.selectedItem.stackSize) / 2)
        // if the number of item the left click moves is less than the number of item we want to move
        // several at the same time (left click)
        if (movedItems <= count) {
          await clickWindow(destSlot, 0, 0)
          // update the number of item we want to move (count)
          count -= movedItems
          await transferOne()
        } else if (destSlot !== -999 && half <= target && 3 + target - half < count) {
          // A right click on a stack with an empty cursor takes the larger half.
          await clickWindow(destSlot, 0, 0)
          if (window.selectedItem) await putSelectedItemRange(sourceStart, sourceEnd, window, firstSourceSlot)
          await clickWindow(destSlot, 1, 0)
          for (let missing = target - half; missing > 0; missing--) {
            await clickWindow(destSlot, 1, 0)
          }
          count = 0
          await transferOne()
        } else {
          // one by one (right click)
          await clickWindow(destSlot, 1, 0)
          count -= 1
          await transferOne()
        }
      }
    }
  }

  function extendWindow (window) {
    window.close = () => {
      const closed = closeWindow(window)
      window.emit('close')
      return closed
    }

    window.withdraw = async (itemType, metadata, count, nbt) => {
      if (bot.inventory.emptySlotCount() === 0) {
        throw new Error('Unable to withdraw, Bot inventory is full.')
      }
      const options = {
        window,
        itemType,
        metadata,
        count,
        nbt,
        sourceStart: 0,
        sourceEnd: window.inventoryStart,
        destStart: window.inventoryStart,
        destEnd: window.inventoryEnd
      }
      await transfer(options)
    }
    window.deposit = async (itemType, metadata, count, nbt) => {
      const options = {
        window,
        itemType,
        metadata,
        count,
        nbt,
        sourceStart: window.inventoryStart,
        sourceEnd: window.inventoryEnd,
        destStart: 0,
        destEnd: window.inventoryStart
      }
      await transfer(options)
    }
  }

  async function openBlock (block, direction, cursorPos) {
    bot.activateBlock(block, direction, cursorPos)
    const [window] = await once(bot, 'windowOpen')
    extendWindow(window)
    return window
  }

  async function openEntity (entity) {
    bot.activateEntity(entity)
    const [window] = await once(bot, 'windowOpen')
    extendWindow(window)
    return window
  }

  function createActionNumber () {
    nextActionNumber = nextActionNumber === 32767 ? 1 : nextActionNumber + 1
    return nextActionNumber
  }

  function updateHeldItem () {
    bot.emit('heldItemChanged', bot.heldItem)
  }

  // Pre-1.17 servers keep the player inventory's slot bookkeeping from before
  // the container opened until their next tick or an accepted click on it;
  // until then a change to a slot the container touched (e.g. by /clear) is
  // never sent. A rejected click already carries the full inventory, so the
  // sync click's outcome is not an error.
  function closeWindow (window) {
    bot._client.write('close_window', {
      windowId: window.id
    })
    copyInventory(window)
    lastClosedWindow = window
    bot.currentWindow = null
    bot.emit('windowClose', window)
    if (bot.supportFeature('stateIdUsed')) return Promise.resolve()
    return clickWindow(-999, 0, 0).catch(() => {})
  }

  function copyInventory (window) {
    const slotOffset = window.inventoryStart - bot.inventory.inventoryStart
    for (let i = window.inventoryStart; i < window.inventoryEnd; i++) {
      const item = window.slots[i]
      const slot = i - slotOffset
      if (item) {
        item.slot = slot
      }
      if (!Item.equal(bot.inventory.slots[slot], item, true)) bot.inventory.updateSlot(slot, item)
    }
  }

  function tradeMatch (limitItem, targetItem) {
    return (
      targetItem !== null &&
      limitItem !== null &&
      targetItem.type === limitItem.type &&
      targetItem.count >= limitItem.count
    )
  }

  function expectTradeUpdate (window) {
    const trade = window.selectedTrade
    const hasItem = !!window.slots[2]

    // The result slot is present iff every input is satisfied.
    const satisfied = tradeMatch(trade.inputItem1, window.slots[0]) &&
      (!trade.hasItem2 || tradeMatch(trade.inputItem2, window.slots[1]))
    return hasItem !== satisfied
  }

  function isCraftingSlot (window, slot) {
    return slot >= 0 && ((window.type === 'minecraft:inventory' && slot <= 4) ||
      (window.type === 'minecraft:crafting' && slot <= 9))
  }

  // Capture the inputs before acceptClick predicts the move. A full
  // update from a previous click can already carry the same result item.
  function craftingChange (window, { slot, mode, item }) {
    if (bot.game?.gameMode === 'spectator') return {}
    if (slot > 0 && mode === 0 && window.selectedItem) return { deposit: true, intoEmptySlot: !item }
    if (!item || (slot !== 0 && mode !== 1)) return {}
    // A blocked click (incompatible cursor or full inventory) can get
    // just an unchanged snapshot, with no preview.
    // Item.equal alone doesn't compare modern components such as names.
    // A shift-click can distribute the result over multiple stacks.
    const needed = mode === 1 ? 1 : item.count
    const canStack = stack => stack.count + needed <= stack.stackSize &&
      Item.equal(stack, item, false) && isDeepStrictEqual(stack.components, item.components) &&
      isDeepStrictEqual(stack.removedComponents, item.removedComponents)
    const pickup = mode === 0 && (!window.selectedItem || canStack(window.selectedItem))
    const shift = mode === 1 && (window.firstEmptyInventorySlot() !== null || window.items().some(canStack))
    // Shift-click prediction mutates the source stack in place.
    if (shift && slot > 0) return { source: { ...item } }
    if (pickup || shift) return { inputs: window.slots.slice(1, window.id === 0 ? 5 : 10) }
    return {}
  }

  async function clickCraftingSlot (window, packet, { deposit, intoEmptySlot, inputs, source }) {
    const { slot } = packet
    const cursor = window.selectedItem
    const expected = window.slots[slot]
    const matches = () => Item.equal(window.slots[slot], expected) && Item.equal(window.selectedItem, cursor)

    // A normal placement gets a preview. For a pickup we need the final
    // grid and cursor, so request a full reply on the click itself.
    if (!intoEmptySlot) packet.stateId = -1
    const update = createTask()
    let preview = false

    function onSlot (p) {
      if (p.windowId !== window.id || p.slot !== 0 || preview || update.done) return
      preview = true
      // Vanilla increments a menu's 15-bit state id once per update.
      // A stale click gets a full correction after the preview.
      if (packet.stateId >= 0 && p.stateId === ((packet.stateId + 1) & 0x7fff)) {
        // A previous snapshot can overwrite our prediction yet match the
        // sent ID. In that case vanilla sends no further correction.
        if (matches()) update.finish()
        else syncWindow(window).catch(update.cancel)
      }
    }

    function onItems (p) {
      if (p.windowId !== window.id) return
      if (!preview) {
        if (inputs && window.slots[0] && inputs.every((item, i) => Item.equal(item, window.slots[i + 1]))) return
        if (source && Item.equal(source, window.slots[slot])) return
        if (deposit && !matches()) return
      }
      update.finish()
    }

    function cancel () {
      update.cancel(new Error('Crafting window changed during click'))
    }

    bot._client.on('set_slot', onSlot)
    bot._client.on('window_items', onItems)
    bot.on('windowClose', cancel)
    bot._client.on('respawn', cancel)
    bot._client.on('login', cancel)
    const timer = setTimeout(() => update.cancel(new Error('No crafting window update')), 20000)
    try {
      bot._client.write('window_click', packet)
      await update.promise
      if ((bot.currentWindow || bot.inventory) !== window) throw new Error('Crafting window changed during click')
    } finally {
      clearTimeout(timer)
      bot._client.off('set_slot', onSlot)
      bot._client.off('window_items', onItems)
      bot.off('windowClose', cancel)
      bot._client.off('respawn', cancel)
      bot._client.off('login', cancel)
    }
  }

  async function waitForWindowUpdate (window, slot) {
    if (isCraftingSlot(window, slot)) {
      await once(window, 'updateSlot:0')
    } else if (window.type === 'minecraft:merchant') {
      const toUpdate = []
      if (slot <= 1 && !window.selectedTrade.tradeDisabled && expectTradeUpdate(window)) {
        toUpdate.push(once(bot.currentWindow, 'updateSlot:2'))
      }
      if (slot === 2) {
        for (const item of bot.currentWindow.containerItems()) {
          toUpdate.push(once(bot.currentWindow, `updateSlot:${item.slot}`))
        }
      }
      await Promise.all(toUpdate)

      if (slot === 2 && !window.selectedTrade.tradeDisabled && expectTradeUpdate(window)) {
        // After the trade goes through, if the inputs are still satisfied,
        // expect another update in slot 2
        await once(bot.currentWindow, 'updateSlot:2')
      }
    }
  }

  function confirmTransaction (windowId, actionId, accepted) {
    // drop the queue entries for all the clicks that the server did not send
    // transaction packets for.
    // Also reject transactions that aren't sent from mineflayer
    let click = windowClickQueue[0]
    if (click === undefined || !windowClickQueue.some(clicks => clicks.id === actionId)) {
      // mimic vanilla client and send a rejection for faulty transaction packets
      bot._client.write('transaction', {
        windowId,
        action: actionId,
        accepted: true
        // bot.emit(`confirmTransaction${click.id}`, false)
      })
      return
    }
    // shift it later if packets are sent out of order
    click = windowClickQueue.shift()

    assert.ok(click.id <= actionId)
    while (actionId > click.id) {
      onAccepted()
      click = windowClickQueue.shift()
    }
    assert.ok(click)

    if (accepted) {
      onAccepted()
    } else {
      onRejected()
    }
    updateHeldItem()

    function onAccepted () {
      const window = windowId === 0 ? bot.inventory : bot.currentWindow
      if (!window || window.id !== click.windowId) return
      window.acceptClick(click)
      bot.emit(`confirmTransaction${click.id}`, true)
    }

    function onRejected () {
      bot._client.write('transaction', {
        windowId: click.windowId,
        action: click.id,
        accepted: true
      })
      bot.emit(`confirmTransaction${click.id}`, false)
    }
  }

  function getChangedSlots (oldSlots, newSlots) {
    assert.equal(oldSlots.length, newSlots.length)

    const changedSlots = []

    for (let i = 0; i < newSlots.length; i++) {
      if (!Item.equal(oldSlots[i], newSlots[i])) {
        changedSlots.push(i)
      }
    }

    return changedSlots
  }

  async function clickWindow (slot, mouseButton, mode) {
    // if you click on the quick bar and have dug recently,
    // wait a bit
    if (slot >= bot.QUICK_BAR_START && bot.lastDigTime != null) {
      let timeSinceLastDig
      while ((timeSinceLastDig = new Date() - bot.lastDigTime) < DIG_CLICK_TIMEOUT) {
        await sleep(DIG_CLICK_TIMEOUT - timeSinceLastDig)
      }
    }
    const window = bot.currentWindow || bot.inventory

    assert.ok(mode >= 0 && mode <= 6)
    const actionId = createActionNumber()

    const click = {
      slot,
      mouseButton,
      mode,
      id: actionId,
      windowId: window.id,
      item: slot === -999 ? null : window.slots[slot]
    }

    const crafting = bot.supportFeature('stateIdUsed') && isCraftingSlot(window, slot)
      ? craftingChange(window, click)
      : null
    let changedSlots
    if (bot.supportFeature('transactionPacketExists')) {
      windowClickQueue.push(click)
    } else {
      if (
      // this array indicates the clicks that return changedSlots
        [
          0,
          // 1,
          // 2,
          3,
          4
          // 5,
          // 6
        ].includes(click.mode)) {
        changedSlots = window.acceptClick(click)
      } else {
        // this is used as a fallback
        const oldSlots = JSON.parse(JSON.stringify(window.slots))

        window.acceptClick(click)

        changedSlots = getChangedSlots(oldSlots, window.slots)
      }

      changedSlots = changedSlots.map(slot => {
        return {
          location: slot,
          item: Item.toNotch(window.slots[slot])
        }
      })
    }

    // WHEN ADDING SUPPORT FOR OTHER CLICKS, MAKE SURE TO CHANGE changedSlots TO SUPPORT THEM
    if (bot.supportFeature('stateIdUsed')) { // 1.17.1 +
      const packet = {
        windowId: window.id,
        stateId,
        slot,
        mouseButton,
        mode,
        changedSlots,
        cursorItem: Item.toNotch(window.selectedItem)
      }
      if (crafting) return clickCraftingSlot(window, packet, crafting)
      bot._client.write('window_click', packet)
    } else if (bot.supportFeature('actionIdUsed')) { // <= 1.16.5
      bot._client.write('window_click', {
        windowId: window.id,
        slot,
        mouseButton,
        action: actionId,
        mode,
        // Must match what the server's own click handling returns.
        item: Item.toNotch((mode === 2 || mode === 4 || (mode === 1 && bot.supportFeature('quickMoveClickSendsEmptyItem'))) ? null : click.item)
      })
    } else { // 1.17
      bot._client.write('window_click', {
        windowId: window.id,
        slot,
        mouseButton,
        mode,
        changedSlots,
        cursorItem: Item.toNotch(window.selectedItem)
      })
    }

    if (bot.supportFeature('transactionPacketExists')) {
      const response = once(bot, `confirmTransaction${actionId}`)
      if (!window.transactionRequiresConfirmation(click)) {
        confirmTransaction(window.id, actionId, true)
      }
      const [success] = await withTimeout(response, WINDOW_TIMEOUT)
        .catch(() => {
          throw new Error(`Server didn't respond to transaction for clicking on slot ${slot} on window with id ${window?.id}.`)
        })
      if (!success) {
        throw new Error(`Server rejected transaction for clicking on slot ${slot}, on window with id ${window?.id}.`)
      }
    } else {
      await waitForWindowUpdate(window, slot)
    }
  }

  async function putAway (slot) {
    const window = bot.currentWindow || bot.inventory
    const promisePutAway = once(window, `updateSlot:${slot}`)
    const start = window.inventoryStart
    const end = window.inventoryEnd
    const item = window.slots[slot]
    // A shift click on a result slot repeats the craft or trade while the
    // inputs cover it, and does nothing when the inventory has no room.
    const resultSlot = slot === window.craftingResultSlot || (window.type === 'minecraft:merchant' && slot === 2)
    const room = item && (window.findItemRange(start, end, item.type, item.metadata, true, item.nbt) || window.firstEmptySlotRange(start, end) !== null)
    if (room && !resultSlot) {
      await clickWindow(slot, 0, 1)
    } else {
      await clickWindow(slot, 0, 0)
      await putSelectedItemRange(start, end, window, null)
    }
    await promisePutAway
  }

  async function moveSlotItem (sourceSlot, destSlot) {
    await clickWindow(sourceSlot, 0, 0)
    await clickWindow(destSlot, 0, 0)
    // if we're holding an item, put it back where the source item was.
    // otherwise we're done.
    updateHeldItem()
    if (bot.inventory.selectedItem) {
      await clickWindow(sourceSlot, 0, 0)
    }
  }

  bot._client.on('transaction', (packet) => {
    // confirm transaction
    confirmTransaction(packet.windowId, packet.action, packet.accepted)
  })

  // Slot the server holds as this client's selection; 0 after every login
  let carriedIndex = 0
  // A serverbound held_item_slot goes out iff bot.quickBarSlot differs from
  // carriedIndex, whichever side selected the slot
  bot._ensureHasSentCarriedItem = () => {
    if (bot.quickBarSlot === carriedIndex) return
    carriedIndex = bot.quickBarSlot
    bot._client.write('held_item_slot', { slotId: carriedIndex })
  }
  bot._client.on('login', () => { carriedIndex = 0 })
  // A server-sent slot outside the hotbar is ignored
  bot._client.on('held_item_slot', (packet) => {
    if (packet.slot < 0 || packet.slot >= 9) return
    const changed = packet.slot !== bot.quickBarSlot
    bot.quickBarSlot = packet.slot
    bot._ensureHasSentCarriedItem()
    if (changed) updateHeldItem()
  })

  function prepareWindow (window) {
    if (!windowItems || window.id !== windowItems.windowId) {
      // don't emit windowOpen until we have the slot data
      bot.once(`setWindowItems:${window.id}`, () => {
        extendWindow(window)
        bot.emit('windowOpen', window)
      })
    } else {
      for (let i = 0; i < windowItems.items.length; ++i) {
        const item = Item.fromNotch(windowItems.items[i])
        window.updateSlot(i, item)
      }
      // consume the buffer so a later window reusing this id cannot open
      // with stale contents
      windowItems = null
      updateHeldItem()
      extendWindow(window)
      bot.emit('windowOpen', window)
    }
  }

  bot._client.on('open_window', (packet) => {
    // open window
    lastClosedWindow = null
    // The title is a chat component whose wire shape depends on the version
    // (JSON string, or an NBT string/compound); window.title is always a ChatMessage.
    bot.currentWindow = windows.createWindow(packet.windowId,
      packet.inventoryType, ChatMessage.fromNotch(packet.windowTitle), packet.slotCount)
    prepareWindow(bot.currentWindow)
  })
  bot._client.on('open_horse_window', (packet) => {
    // open window
    bot.currentWindow = windows.createWindow(packet.windowId,
      'HorseWindow', 'Horse', packet.nbSlots)
    prepareWindow(bot.currentWindow)
  })
  bot._client.on('close_window', (packet) => {
    // close window
    const oldWindow = bot.currentWindow
    bot.currentWindow = null
    bot.emit('windowClose', oldWindow)
  })
  // Window ids restart with the player entity, so a later window can reuse
  // the closed one's id and its early sync must not be taken for a trailing one.
  bot._client.on('respawn', () => { lastClosedWindow = null })
  bot._client.on('login', () => {
    lastClosedWindow = null
    // close window when switch subserver
    windowItems = null
    lastClosedWindow = null
    const oldWindow = bot.currentWindow
    if (!oldWindow) return
    bot.currentWindow = null
    bot.emit('windowClose', oldWindow)
  })
  // A respawn (death or dimension change) replaces the server-side player
  // entity and resets its window id counter, so pending window state can
  // never describe a post-respawn window
  bot._client.on('respawn', () => {
    windowItems = null
    lastClosedWindow = null
  })
  bot._setSlot = (slotId, newItem, window = bot.inventory) => {
    // set slot
    const oldItem = window.slots[slotId]
    window.updateSlot(slotId, newItem)
    updateHeldItem()
    bot.emit(`setSlot:${window.id}`, oldItem, newItem)
  }
  bot._client.on('set_slot', (packet) => {
    const window = packet.windowId === 0 ? bot.inventory : bot.currentWindow
    if (!window || window.id !== packet.windowId) {
      // Trailing sync for a window we already closed client-side. Slots in
      // its player-inventory region still describe bot.inventory — apply
      // them or the model keeps items the server has since moved.
      if (lastClosedWindow && packet.windowId === lastClosedWindow.id &&
        packet.slot >= lastClosedWindow.inventoryStart && packet.slot < lastClosedWindow.inventoryEnd) {
        const invSlot = packet.slot - (lastClosedWindow.inventoryStart - bot.inventory.inventoryStart)
        bot._setSlot(invSlot, Item.fromNotch(packet.item))
      }
      return
    }
    const newItem = Item.fromNotch(packet.item)
    bot._setSlot(packet.slot, newItem, window)
  })
  // set_player_inventory uses vanilla Inventory indices (0-8 hotbar, 9-35 main,
  // 36-39 armor from feet to head, 40 offhand), not window 0 slot numbers
  // (36-44 hotbar, 9-35 main, 5-8 armor from head to feet, 45 offhand)
  function playerInventorySlotToWindow (slotId) {
    if (slotId <= 8) return slotId + 36 // hotbar
    if (slotId >= 36 && slotId <= 39) return 44 - slotId // armor
    if (slotId === 40) return 45 // offhand
    return slotId // main inventory
  }
  // 1.21.9+ uses set_player_inventory for server-initiated inventory changes
  // (e.g. console /give) instead of set_slot
  bot._client.on('set_player_inventory', (packet) => {
    const newItem = Item.fromNotch(packet.contents)
    bot._setSlot(playerInventorySlotToWindow(packet.slotId), newItem)
  })
  bot.inventory.on('updateSlot', (index) => {
    if (index === bot.quickBarSlot + bot.inventory.hotbarStart) {
      bot.emit('heldItemChanged', bot.heldItem)
    }
  })
  bot._client.on('window_items', (packet) => {
    const window = packet.windowId === 0 ? bot.inventory : bot.currentWindow
    if (!window || window.id !== packet.windowId) {
      // Buffer even when the id matches a just-closed window: villager
      // windows send window_items before open_window, and their id can
      // collide with lastClosedWindow's because a respawn replaces the
      // server-side player entity and restarts its window id counter.
      windowItems = packet
      // Trailing sync for a window we already closed client-side — apply
      // its player-inventory region (see the set_slot handler). The item
      // count identifies the window shape: an early sync for a different
      // window type must not be routed through the closed window's slot
      // mapping.
      if (lastClosedWindow && packet.windowId === lastClosedWindow.id &&
        packet.items.length === lastClosedWindow.slots.length) {
        for (let i = lastClosedWindow.inventoryStart; i < lastClosedWindow.inventoryEnd && i < packet.items.length; i++) {
          const invSlot = i - (lastClosedWindow.inventoryStart - bot.inventory.inventoryStart)
          bot._setSlot(invSlot, Item.fromNotch(packet.items[i]))
        }
      }
      return
    }

    // set window items
    for (let i = 0; i < packet.items.length; ++i) {
      const item = Item.fromNotch(packet.items[i])
      window.updateSlot(i, item)
    }
    if (packet.carriedItem !== undefined) window.selectedItem = Item.fromNotch(packet.carriedItem)
    updateHeldItem()
    bot.emit(`setWindowItems:${window.id}`)
  })

  // 1.17.1+ servers only answer a click when their record of the client is
  // stale, so a click they ignored is never reported. A no-op click carrying
  // an impossible stateId always gets the full window state back.
  async function syncWindow (window) {
    if (!bot.supportFeature('stateIdUsed')) return
    const synced = once(bot, `setWindowItems:${window.id}`)
    bot._client.write('window_click', {
      windowId: window.id,
      stateId: -1,
      slot: -999,
      mouseButton: 2, // end of a drag that never started
      mode: 5,
      changedSlots: [],
      cursorItem: Item.toNotch(window.selectedItem)
    })
    await synced
  }
  bot._syncWindow = syncWindow

  /**
   * Convert a vector direction to minecraft packet number direction
   * @param {Vec3} v
   * @returns {number}
   */
  function vectorToDirection (v) {
    if (v.y < 0) {
      return 0
    } else if (v.y > 0) {
      return 1
    } else if (v.z < 0) {
      return 2
    } else if (v.z > 0) {
      return 3
    } else if (v.x < 0) {
      return 4
    } else if (v.x > 0) {
      return 5
    }
    assert.ok(false, `invalid direction vector ${v}`)
  }

  bot.activateBlock = activateBlock
  bot.activateEntity = activateEntity
  bot.activateEntityAt = activateEntityAt
  bot.consume = consume
  bot.activateItem = activateItem
  bot.deactivateItem = deactivateItem

  // not really in the public API
  bot.clickWindow = clickWindow
  bot.putSelectedItemRange = putSelectedItemRange
  bot.putAway = putAway
  bot.closeWindow = closeWindow
  bot.transfer = transfer
  bot.openBlock = openBlock
  bot.openEntity = openEntity
  bot.moveSlotItem = moveSlotItem
  bot.updateHeldItem = updateHeldItem
}
