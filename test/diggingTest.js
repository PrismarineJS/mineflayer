/* eslint-env mocha */

const assert = require('assert').strict
const { EventEmitter } = require('events')
const { mock } = require('node:test')
const { Vec3 } = require('vec3')
const inject = require('../lib/plugins/digging')

describe('digging confirmation', () => {
  let bot, block, event, packets, completed, aborted

  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
    bot = new EventEmitter()
    bot._client = new EventEmitter()
    packets = []
    completed = []
    aborted = []
    let sequence = 0
    bot._nextSequence = () => ++sequence
    bot._client.write = (name, packet) => {
      assert.equal(name, 'block_dig')
      packets.push(packet)
    }
    bot.swingArm = () => {}
    block = { position: new Vec3(1, 64, 1), type: 1, stateId: 1 }
    event = `blockUpdate:${block.position}`
    bot.blockAt = () => block
    bot._updateBlockState = (position, stateId) => {
      assert.ok(position.equals(block.position))
      update({ ...block, type: stateId, stateId })
    }
    bot.on('diggingCompleted', b => completed.push(b))
    bot.on('diggingAborted', b => aborted.push(b))
    inject(bot)
    bot.digTime = () => 400
  })

  afterEach(() => mock.timers.reset())

  function update (next) {
    const old = block
    block = next
    bot.emit(event, old, next)
  }

  function statuses () {
    return packets.map(p => p.status)
  }

  function assertIdle () {
    assert.equal(bot.targetDigBlock, null)
    assert.equal(bot.targetDigFace, null)
    assert.equal(bot.listenerCount(event), 0)
    assert.equal(bot.listenerCount('chunkColumnUnload'), 0)
    assert.equal(bot._client.listenerCount('acknowledge_player_digging'), 0)
  }

  it('adds a tick after the nominal break time and waits for authoritative removal', async () => {
    const dig = bot.dig(block, 'ignore')
    mock.timers.tick(400)
    assert.deepEqual(statuses(), [0])
    mock.timers.tick(50)
    assert.deepEqual(statuses(), [0, 2])
    assert.equal(packets[0].face, packets[1].face)
    bot._client.emit('acknowledge_player_digging', { sequenceId: packets[1].sequence })
    update({ ...block })
    let settled = false
    dig.then(() => { settled = true })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(settled, false)
    assert.equal(completed.length, 0)
    assert.equal(bot.blockAt().type, 1)

    const air = { ...block, type: 0, stateId: 0 }
    update(air)
    await dig
    assert.deepEqual(completed, [air])
    assert.deepEqual(aborted, [])
    assertIdle()
  })

  it('rejects a legacy refusal after synchronizing the server state', async () => {
    const original = block
    const dig = bot.dig(block, 'ignore')
    mock.timers.tick(450)
    bot.once('diggingAborted', () => assert.equal(bot.blockAt().stateId, 2))
    bot._client.emit('acknowledge_player_digging', {
      location: block.position, block: 2, status: 2, successful: false
    })
    await assert.rejects(dig, /refused by server/)
    assert.deepEqual(aborted, [original])
    assert.deepEqual(completed, [])
    assertIdle()
  })

  it('rejects a modern correction that never becomes a removal', async () => {
    const original = block
    const dig = bot.dig(block, 'ignore')
    mock.timers.tick(450)
    bot._client.emit('acknowledge_player_digging', { sequenceId: packets[1].sequence })
    update({ ...block })
    mock.timers.tick(5000)
    await assert.rejects(dig, /target block remains/)
    assert.equal(bot.blockAt().type, 1)
    assert.deepEqual(aborted, [original])
    assert.deepEqual(completed, [])
    assertIdle()
  })

  it('sends only START for an instant break and accepts legacy authoritative air', async () => {
    bot.digTime = () => 0
    const dig = bot.dig(block, 'ignore')
    mock.timers.tick(500)
    assert.deepEqual(statuses(), [0])
    bot._client.emit('acknowledge_player_digging', {
      location: block.position, block: 0, status: 0, successful: true
    })
    await dig
    assert.deepEqual(completed, [block])
    assert.equal(bot.blockAt().type, 0)
    assertIdle()
  })

  it('cleans up a superseded dig and a manual stop while awaiting confirmation', async () => {
    const first = bot.dig(block, 'ignore')
    const next = { ...block, position: block.position.offset(1, 0, 0) }
    const second = bot.dig(next, 'ignore')
    await assert.rejects(first, /Digging aborted/)
    assert.equal(bot.listenerCount(event), 0)
    assert.deepEqual(statuses(), [0, 1, 0])
    mock.timers.tick(450)
    bot.stopDigging()
    await assert.rejects(second, /Digging aborted/)
    mock.timers.tick(6000)
    assert.deepEqual(statuses(), [0, 1, 0, 2, 1])
    assert.deepEqual(aborted, [block, next])
    assert.deepEqual(completed, [])
    assert.equal(bot.listenerCount(`blockUpdate:${next.position}`), 0)
    assertIdle()
  })

  it('does not start a dig cancelled while aiming', async () => {
    let aim
    bot.lookAt = () => new Promise(resolve => { aim = resolve })
    const dig = bot.dig(block)
    bot.stopDigging()
    aim()
    await assert.rejects(dig, /Digging aborted/)
    assert.deepEqual(statuses(), [])
    assertIdle()
  })

  for (const [description, cancel] of [
    ['world unload', () => bot.emit(event, null, null)],
    ['column unload', () => bot.emit('chunkColumnUnload', new Vec3(0, 0, 0))],
    ['death', () => bot.emit('death')],
    ['disconnect', () => bot.emit('end')]
  ]) {
    it(`cleans up on ${description}`, async () => {
      const dig = bot.dig(block, 'ignore')
      cancel()
      await assert.rejects(dig, /Digging aborted/)
      mock.timers.tick(6000)
      assert.deepEqual(statuses(), description === 'death' ? [0, 1] : [0])
      assert.deepEqual(completed, [])
      assertIdle()
    })
  }

  it('rejects after a bounded wait if no confirmation arrives', async () => {
    const dig = bot.dig(block, 'ignore')
    mock.timers.tick(450)
    mock.timers.tick(5000)
    await assert.rejects(dig, /timed out waiting for a server block update/)
    assert.deepEqual(aborted, [block])
    assertIdle()
  })
})
