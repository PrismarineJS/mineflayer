const { Vec3 } = require('vec3')

module.exports = inject

function inject (bot) {
  bot.spawnPoint = new Vec3(0, 0, 0)
  bot._client.on('spawn_position', (packet) => {
    if (bot.supportFeature('spawnPositionIsGlobal')) bot.spawnDimension = packet.globalPos.dimensionName
    const pos = bot.supportFeature('spawnPositionIsGlobal') ? packet.globalPos.location : packet.location
    bot.spawnPoint = new Vec3(pos.x, pos.y, pos.z)
    bot.emit('game')
  })
}
