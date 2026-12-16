/* eslint-env mocha */

const assert = require('assert')
const mineflayer = require('../')

describe('module exports', () => {
  it('makes the CommonJS exports available as named imports', async () => {
    const esm = await import('../index.js')
    assert.strictEqual(esm.default, mineflayer)
    for (const [name, value] of Object.entries(mineflayer)) {
      assert.strictEqual(esm[name], value, name)
    }
  })
})
