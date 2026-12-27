/* eslint-env mocha */
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { Vec3 } = require('vec3')

function createBot (version) {
  const bot = new EventEmitter()
  bot.version = version
  bot.registry = require('prismarine-registry')(version)
  bot.supportFeature = bot.registry.supportFeature
  bot.protocolVersion = bot.registry.version.version
  bot._client = new EventEmitter()
  bot.writes = []
  bot._client.write = (name, data) => bot.writes.push({ name, data })
  bot.getControlState = () => false
  bot._nextSequence = () => 1
  return bot
}

function decodeWrites (bot) {
  const mc = require('minecraft-protocol')
  const options = { state: 'play', version: bot.version }
  const serializer = mc.createSerializer({ ...options, isServer: false })
  const parser = mc.createDeserializer({ ...options, isServer: true })
  return bot.writes.map(({ name, data }) => {
    const encoded = serializer.createPacketBuffer({ name, params: data })
    return parser.parsePacketBuffer(encoded).data.params
  })
}

// Encode a packet as the server would and decode it as the client does.
function overTheWire (bot, name, params) {
  const mc = require('minecraft-protocol')
  const options = { state: 'play', version: bot.version }
  const encoded = mc.createSerializer({ ...options, isServer: true }).createPacketBuffer({ name, params })
  return mc.createDeserializer({ ...options, isServer: false }).parsePacketBuffer(encoded).data.params
}

for (const version of ['26.4', '26.4.1']) {
  describe(`${version}v gameplay packets`, () => {
    it('tracks batched relative movement, absolute head rotation and LP velocity', () => {
      const bot = createBot(version)
      require('../lib/plugins/entities')(bot)
      const id = 7
      bot._client.emit('sync_entity_position', {
        entityId: id,
        positionType: 'stepped',
        steps: [{ x: 0, y: 40, z: -8 }, { x: 1.00001, y: 40.12501, z: -7.25 }],
        yaw: 0,
        pitch: 0,
        headYaw: 90,
        onGround: true
      })
      const entity = bot.entities[id]
      assert.equal(entity.headYaw, Math.PI / 2)
      bot._client.emit('entity_move_look', {
        entityId: id, yaw: 0, pitch: 0, move: { onGround: false, startImmediately: true, steps: [{ dX: 1024, dY: 0, dZ: -2048 }, { dX: -512, dY: 0, dZ: 0 }] }
      })
      assert.deepEqual(entity.position, new Vec3(1.125, 40.12501, -7.75))
      assert.equal(entity.onGround, false)
      bot._client.emit('entity_velocity', { entityId: id, velocity: { x: 0.125, y: 0.5, z: 0 } })
      assert.deepEqual(entity.velocity, new Vec3(0.125, 0.5, 0))
      bot._client.emit('add_entity_motion', { entityId: id, velocity: { x: 1, y: -0.25, z: -1 } })
      assert.deepEqual(entity.velocity, new Vec3(1.125, 0.25, -1))
      bot._client.emit('add_entity_motion', { entityId: 99, velocity: { x: 1, y: 2, z: 3 } })
      assert.equal(bot.entities[99], undefined)
      bot.attack(entity)
      assert.deepEqual(bot.writes, [{ name: 'attack', data: { entityId: id } }, { name: 'punch', data: {} }])
      let swung
      bot.on('entitySwingArm', (...args) => { swung = args })
      for (const hand of ['main_hand', 'off_hand']) {
        bot._client.emit('swing_animation', overTheWire(bot, 'swing_animation', { entityId: id, hand, animationType: 2, duration: 12 }))
        assert.deepEqual(swung, [entity, { hand, type: 'stab', duration: 12 }])
      }
    })

    it('sends spectator actions for an entity or an empty swing', async () => {
      const bot = createBot(version)
      bot.game = { gameMode: 'spectator' }
      require('../lib/plugins/entities')(bot)
      require('../lib/plugins/digging')(bot)
      bot._client.emit('login', { entityId: 5 })
      bot._client.emit('spawn_entity', { entityId: 0, type: bot.registry.entitiesByName.frostbite.id, x: 2, y: 64, z: 1, yaw: 0, pitch: 0 })
      bot.attack({ id: 0 })
      assert.equal(bot.cameraEntity, bot.entity)
      bot._client.emit('camera', { cameraId: 0 })
      assert.equal(bot.cameraEntity, bot.entities[0])
      bot._client.emit('camera', { cameraId: 1000 })
      assert.equal(bot.cameraEntity, bot.entities[0])
      bot._client.emit('entity_destroy', { entityIds: [0] })
      assert.equal(bot.cameraEntity, bot.entity)
      bot.swingArm()
      assert.equal(bot.canDigBlock({}), false)
      await assert.rejects(bot.dig({}), /Spectators cannot dig/)
      assert.deepEqual(bot.writes.map(({ name, data }) => [name, data.entityId]), [
        ['spectator_action', 0], ['spectator_action', null], ['spectator_action', null]
      ])
      const serializer = require('minecraft-protocol').createSerializer({ state: 'play', version })
      assert.deepEqual(bot.writes.map(({ name, data }) => serializer.createPacketBuffer({ name, params: data }).toString('hex')),
        ['3f01', '3f00', '3f00'])
    })

    it('uses the actual attached entity id and flight duration from rocket metadata', () => {
      const bot = createBot(version)
      require('../lib/plugins/entities')(bot)
      bot.entity = { id: 0 }
      bot._client.emit('spawn_entity', { entityId: 7, type: bot.registry.entitiesByName.firework_rocket.id, x: 0, y: 64, z: 1, yaw: 0, pitch: 0 })
      const used = []
      bot.on('itemDrop', () => assert.fail('rocket payload is not a dropped item'))
      bot.on('usedFirework', id => used.push(id))
      bot._client.emit('entity_metadata', {
        entityId: 7,
        metadata: [
          { key: 8, type: 'item_stack', value: { components: [{ type: 'fireworks', data: { flightDuration: 3 } }] } },
          { key: 9, type: 'optional_unsigned_int', value: null }
        ]
      })
      assert.deepEqual(used, [])
      bot._client.emit('entity_metadata', { entityId: 7, metadata: [{ key: 9, type: 'optional_unsigned_int', value: 0 }] })
      assert.deepEqual(used, [7])
      assert.ok(bot.fireworkRocketDuration >= 40 && bot.fireworkRocketDuration <= 51)
    })

    it('reports transient blocks separately from world updates', () => {
      const bot = createBot(version)
      require('../lib/plugins/blocks')(bot, {})
      let block
      bot.on('transientBlock', value => { block = value })
      bot.on('blockUpdate', () => assert.fail('temporary visual changed the world'))
      bot._client.emit('add_transient_block', { location: { x: 1, y: 64, z: -3 }, type: bot.registry.blocksByName.stone.defaultState })
      assert.equal(block.name, 'stone')
      assert.deepEqual(block.position, new Vec3(1, 64, -3))
    })

    it('reports particle options and independently optional explosion effects', () => {
      const bot = createBot(version)
      require('../lib/plugins/particle')(bot, {})
      require('../lib/plugins/sound')(bot)
      const particles = []
      const sounds = []
      bot.on('particle', particle => particles.push(particle))
      bot.on('soundEffectHeard', (...args) => sounds.push(args))
      const center = { x: 12, y: 62, z: -5 }
      const options = { type: 'geyser_base', data: { waterBlocks: 5, burstImpulseBase: 0.75 } }
      bot._client.emit('world_particles', { particle: options, ...center, amount: 3, xMaxSpeed: 1, yMaxSpeed: 2, zMaxSpeed: 3, alwaysShow: true })
      assert.equal(particles[0].name, 'geyser_base')
      assert.deepEqual(particles[0].data, options.data)
      assert.deepEqual(particles[0].maxSpeed, new Vec3(1, 2, 3))
      assert.equal(particles[0].alwaysShow, true)
      bot._client.emit('explosion', { center })
      bot._client.emit('explosion', { center, explosionParticle: options })
      bot._client.emit('explosion', { center, sound: { data: { soundName: 'pack:blast' } } })
      assert.equal(particles.length, 2)
      assert.equal(sounds.length, 1)
      assert.deepEqual(particles[1].data, options.data)
      assert.deepEqual(sounds[0].slice(0, 3), ['pack:blast', new Vec3(12, 62, -5), 4])
      assert.ok(sounds[0][3] >= 0.56 && sounds[0][3] <= 0.84)
    })

    it('uses the off hand to place against a face without sending a left click', async () => {
      const bot = createBot(version)
      bot.inventory = { slots: { 45: { count: 1 } } }
      require('../lib/plugins/generic_place')(bot)
      const position = new Vec3(10, 64, -4)
      await bot._genericPlace({ position }, new Vec3(0, 1, 0), { offhand: true, forceLook: 'ignore', swingArm: 'left' })
      assert.deepEqual(bot.writes, [{
        name: 'block_place',
        data: { location: position, direction: 1, hand: 1, cursorX: 0.5, cursorY: 1, cursorZ: 0.5, insideBlock: false, sequence: 1, worldBorderHit: false }
      }])
    })

    it('opens a jukebox through openContainer and targets the clicked face', async () => {
      const bot = createBot(version)
      require('../lib/plugins/chest')(bot)
      const jukebox = require('prismarine-block')(bot.registry).fromStateId(bot.registry.blocksByName.jukebox.defaultState, 0)
      const window = require('prismarine-windows')(bot.registry).createWindow(1, 8, 'Jukebox')
      bot.openBlock = async (block, face, cursor) => {
        assert.equal(block, jukebox)
        assert.deepEqual(face, new Vec3(0, 1, 0))
        assert.deepEqual(cursor, new Vec3(0.5, 1, 0.5))
        return window
      }
      assert.equal(await bot.openContainer(jukebox), window)
    })

    it('aims and interacts at the same relative point without changing the supplied world position', async () => {
      const bot = createBot(version)
      require('../lib/plugins/inventory')(bot, {})
      const entity = { id: 17, height: 0.5, position: new Vec3(1, 64, 3) }
      const point = entity.position.offset(0, 0.125, 0)
      const looks = []
      bot.lookAt = async point => looks.push(point)
      await bot.activateEntity(entity)
      await bot.activateEntityAt(entity, point)
      assert.deepEqual(looks, [entity.position.offset(0, 0.25, 0), new Vec3(1, 64.125, 3)])
      const [first, second] = decodeWrites(bot)
      assert.ok(Math.abs(first.location.y - 0.25) < 0.0001)
      assert.ok(Math.abs(second.location.y - 0.125) < 0.0001)
    })

    it('acknowledges the latest teleport with its resolved position and rotation', async () => {
      const bot = createBot(version)
      bot._client.state = 'play'
      bot.entity = { position: new Vec3(0, 64, 0), velocity: new Vec3(0, 0, 0), yaw: 0, pitch: 0 }
      require('../lib/plugins/physics')(bot, { physicsEnabled: false })
      try {
        const moved = new Promise(resolve => bot.once('forcedMove', resolve))
        bot._client.emit('position', { teleportId: 6, x: 10, y: 80, z: -5, dx: 1, dy: 0, dz: 0, yaw: 90, pitch: 0, flags: {} })
        bot._client.emit('position', { teleportId: 7, x: 2, y: 81, z: 1, dx: 0.25, dy: 0, dz: 0, yaw: 45, pitch: 10, flags: { x: true, z: true, yaw: true, dx: true } })
        await moved
        assert.deepEqual(bot.writes, [{ name: 'teleport_confirm', data: { teleportId: 7, x: 12, y: 81, z: -4, yRot: 135, xRot: 10 } }])
        assert.deepEqual(decodeWrites(bot), [bot.writes[0].data])
        assert.deepEqual(bot.entity.velocity, new Vec3(1.25, 0, 0))
      } finally {
        bot.emit('end')
      }
    })

    it('uses native destroy and release actions while keeping older action ids', () => {
      const ids = require('../lib/playerActionIds').getPlayerActionIds
      assert.deepEqual(ids(createBot(version)), { start: 0, abort: 2, finish: 3, releaseUseItem: 6 })
      assert.deepEqual(ids(createBot('26.1')), { start: 0, abort: 1, finish: 2, releaseUseItem: 5 })
    })

    it('writes the front and back sign text slots', () => {
      const bot = createBot(version)
      require('../lib/plugins/blocks')(bot, {})
      const block = { position: new Vec3(0, 70, 0) }
      bot.blockAt = () => block
      bot.on('signOpen', (block, back) => bot.updateSign(block, back ? 'back' : 'front', back))
      bot._client.emit('open_sign_entity', { location: block.position, isFrontText: true })
      bot._client.emit('open_sign_entity', { location: block.position, isFrontText: false })
      assert.deepEqual(decodeWrites(bot).map(data => [data.signTextSlot, data.text1, data.text4]), [[1, 'front', ''], [0, 'back', '']])
    })

    it('renders a system message and an action bar from the protocol client', () => {
      const bot = createBot(version)
      require('../lib/plugins/chat')(bot, {})
      const messages = []
      bot.on('messagestr', (message, position) => messages.push([message, position]))
      bot._client.emit('systemChat', { positionId: 1, formattedMessage: '{"text":"Hello"}' })
      bot._client.emit('systemChat', { positionId: 2, formattedMessage: '{"text":"Selected"}' })
      assert.deepEqual(messages, [['Hello', 'system'], ['Selected', 'game_info']])
    })

    it('uses the world-clock registry outside the overworld and advances long ticks', () => {
      const bot = createBot(version)
      bot.game = { dimension: 'the_nether' }
      require('../lib/plugins/time')(bot)
      bot._client.emit('registry_data', { id: 'minecraft:world_clock', entries: [{ key: 'pack:custom' }, { key: 'minecraft:overworld' }] })
      bot._client.emit('update_time', { age: [1, -1], clockUpdates: [{ id: 1, totalTicks: 1n << 54n, rate: 1, partialTick: 0 }] })
      bot.emit('physicsTick')
      assert.equal(bot.time.bigAge, 8589934591n)
      assert.equal(bot.time.bigTime, (1n << 54n) + 1n)
    })

    it('exposes dimensional spawn and last death locations across respawns', () => {
      const bot = createBot(version)
      bot._client.registerChannel = () => {}
      bot._client.writeChannel = () => {}
      bot.registry.dimensionsByName = {}
      require('../lib/plugins/game')(bot, {})
      require('../lib/plugins/spawn_point')(bot)
      const location = { x: 3, y: -2, z: 10 }
      const death = { dimensionName: 'pack:world', location }
      const worldState = { dimension: 'minecraft:overworld', gamemode: 'survival', death }
      bot._client.emit('login', { worldState })
      assert.deepEqual(bot.game.lastDeathLocation, { dimensionName: death.dimensionName, location: new Vec3(3, -2, 10) })
      bot._client.emit('spawn_position', { globalPos: death })
      assert.equal(bot.spawnDimension, death.dimensionName)
      assert.deepEqual(bot.spawnPoint, new Vec3(3, -2, 10))
      bot._client.emit('respawn', { worldState: { ...worldState, death: null } })
      assert.equal(bot.game.lastDeathLocation, null)
    })

    it('exposes the bobber owner data when the entity spawns', () => {
      const bot = createBot(version)
      require('../lib/plugins/entities')(bot)
      let observed
      bot.once('entitySpawn', entity => { observed = entity.objectData })
      bot._client.emit('spawn_entity', {
        entityId: 27, type: bot.registry.entitiesByName.fishing_bobber.id, x: 0, y: 70, z: 0, yaw: 0, pitch: 0, objectData: 101
      })
      assert.equal(observed, 101)
    })

    it('keeps the complete synchronized trim registry entries', () => {
      const bot = createBot(version)
      require('../lib/plugins/inventory')(bot, {})
      const entries = [{ key: 'pack:custom', value: { type: 'compound', value: { palette_id: { type: 'string', value: 'pack:palette' } } } }]
      bot._client.emit('registry_data', { id: 'minecraft:trim_material', entries })
      assert.deepEqual(bot.registry.serverRegistryEntries['minecraft:trim_material'], entries)
    })

    it('preserves server-supplied cursor components and clears the cursor on an empty update', () => {
      const bot = createBot(version)
      require('../lib/plugins/inventory')(bot, {})
      const windows = require('prismarine-windows')(bot.registry)
      bot.currentWindow = windows.createWindow(3, 22, 'smithing')
      const Item = require('prismarine-item')(bot.registry)
      const item = new Item(bot.registry.itemsByName.iron_pickaxe.id, 1)
      item.components.push({ type: 'damage', data: 3 })
      bot._client.emit('set_cursor_item', { contents: Item.toNotch(item) })
      assert.equal(bot.currentWindow.selectedItem, bot.inventory.selectedItem)
      assert.deepEqual(bot.inventory.selectedItem.components, item.components)
      assert.equal(typeof Item.toHashedNotch(bot.inventory.selectedItem).components[0].hash, 'number')
      bot._client.emit('set_cursor_item', { contents: Item.toNotch(null) })
      assert.equal(bot.inventory.selectedItem, null)
      assert.equal(bot.currentWindow.selectedItem, null)
    })

    it('predicts a hotbar swap with long NBT and server-ordered component ids', async () => {
      const bot = createBot(version)
      require('../lib/plugins/inventory')(bot, {})
      const Item = require('prismarine-item')(bot.registry)
      bot._client.emit('registry_data', { id: 'minecraft:block_transformer', entries: [{ key: 'pack:custom' }] })
      const stack = Item.fromNotch({
        itemId: 1,
        itemCount: 2,
        components: [
          { type: 'custom_data', data: { type: 'compound', value: { id: { type: 'long', value: 1n << 54n } } } },
          { type: 'block_transformer', data: 0 }
        ],
        removeComponents: []
      })
      bot.inventory.updateSlot(10, stack)
      await bot.clickWindow(10, 0, 2)
      assert.equal(bot.inventory.slots[10], null)
      assert.equal(bot.inventory.slots[36], stack)
      const changed = decodeWrites(bot)[0].changedSlots
      assert.deepEqual(changed.map(s => s.location), [10, 36])
      assert.equal(changed[1].item.components[1].hash, require('prismarine-item/lib/hashedSlot').hash('pack:custom', 'string'))
    })
  })
}
