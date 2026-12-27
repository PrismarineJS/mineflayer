module.exports = inject
const { Vec3 } = require('vec3')

function inject (bot, { version }) {
  const Particle = require('../particle')(bot.registry)

  bot._client.on('world_particles', (packet) => {
    bot.emit('particle', Particle.fromNetwork(packet))
  })

  bot._client.on('explosion', ({ center, explosionParticle }) => {
    if (bot.protocolVersion < 778 || !explosionParticle) return
    const particle = new Particle(explosionParticle.type, new Vec3(center.x, center.y, center.z), new Vec3(0, 0, 0))
    particle.data = explosionParticle.data
    particle.maxSpeed = new Vec3(1, 0, 0)
    bot.emit('particle', particle)
  })
}
