const assert = require('assert')
const { Vec3 } = require('vec3')

module.exports = () => async (bot) => {
  const { blocksByName, itemsByName } = bot.registry
  const Item = require('prismarine-item')(bot.registry)

  let populateBlockInventory
  let craftItem
  if (bot.supportFeature('oneBlockForSeveralVariations')) {
    populateBlockInventory = blocksByName.log
    craftItem = 'planks'
  } else if (bot.supportFeature('blockSchemeIsFlat')) {
    populateBlockInventory = itemsByName.oak_log
    craftItem = 'oak_planks'
  }

  function findCraftingTable () {
    const cursor = new Vec3(0, 0, 0)
    for (cursor.x = bot.entity.position.x - 4; cursor.x < bot.entity.position.x + 4; cursor.x++) {
      for (cursor.y = bot.entity.position.y - 4; cursor.y < bot.entity.position.y + 4; cursor.y++) {
        for (cursor.z = bot.entity.position.z - 4; cursor.z < bot.entity.position.z + 4; cursor.z++) {
          const block = bot.blockAt(cursor)
          if (block.type === blocksByName.crafting_table.id) return block
        }
      }
    }
  }

  async function craft (amount, name) {
    const item = itemsByName[name]
    const craftingTable = findCraftingTable()
    const wbText = craftingTable ? 'with a crafting table, ' : 'without a crafting table, '
    if (item == null) {
      bot.test.sayEverywhere(`${wbText}unknown item: ${name}`)
      throw new Error(`${wbText}unknown item: ${name}`)
    } else {
      const recipes = bot.recipesFor(item.id, null, 1, craftingTable) // doesn't check if it's possible to do it amount times
      if (recipes.length) {
        bot.test.sayEverywhere(`${wbText}I can make ${item.name}`)
        await bot.craft(recipes[0], amount, craftingTable)
        bot.test.sayEverywhere(`did the recipe for ${item.name} ${amount} times`)
      } else {
        bot.test.sayEverywhere(`${wbText}I can't make ${item.name}`)
        throw new Error(`${wbText}I can't make ${item.name}`)
      }
    }
  }

  // Reuse both crafting grids. Two logs make eight planks, then sixteen sticks.
  await bot.test.setInventorySlot(36, new Item(populateBlockInventory.id, 2, 0))
  if (bot.supportFeature('stateIdUsed')) {
    await bot.test.setInventorySlot(9, new Item(itemsByName.honey_bottle.id, 1))
    await bot.test.setInventorySlot(10, new Item(itemsByName.honey_bottle.id, 7))
  }
  await bot.test.becomeSurvival()
  await craft(2, craftItem)
  await craft(4, 'stick')
  assert.strictEqual(bot.inventory.count(itemsByName.stick.id), 16)
  await bot.test.setBlock({ x: 1, y: 0, z: 0, relative: true, blockName: 'crafting_table' })
  const craftingTable = bot.findBlock({ matching: blocksByName.crafting_table.id })
  await bot.craft(bot.recipesFor(itemsByName.ladder.id, null, null, true)[0], 2, craftingTable)
  assert.strictEqual(bot.inventory.count(itemsByName.ladder.id), 6)
  assert.strictEqual(bot.inventory.count(itemsByName.stick.id), 2)

  // Return to the player grid with split ingredients. The first craft
  // leaves four bottles that must be put away before the next craft.
  if (bot.supportFeature('stateIdUsed')) {
    await bot.craft(bot.recipesFor(itemsByName.honey_block.id, null, 1)[0], 2)
    assert.strictEqual(bot.inventory.count(itemsByName.honey_block.id), 2)
    assert.strictEqual(bot.inventory.count(itemsByName.glass_bottle.id), 8)
    assert.strictEqual(bot.inventory.selectedItem, null)
  }
}
