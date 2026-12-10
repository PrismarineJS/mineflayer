const { Vec3 } = require('vec3')

module.exports = loader

function loader (registry) {
  class Particle {
    constructor (id, position, offset, count = 1, movementSpeed = 0, longDistanceRender = false) {
      this.id = id
      Object.assign(this, registry.particles[id] || registry.particlesByName[id])
      this.position = position
      this.offset = offset
      this.count = count
      this.movementSpeed = movementSpeed
      this.longDistanceRender = longDistanceRender
    }

    static fromNetwork (packet) {
      if (registry.supportFeature('updatedParticlesPacket')) {
        const particle = new Particle(
          packet.particle.type,
          new Vec3(packet.x, packet.y, packet.z),
          new Vec3(packet.offsetX, packet.offsetY, packet.offsetZ),
          packet.amount,
          packet.velocityOffset ?? packet.xMaxSpeed,
          packet.longDistance
        )
        if (packet.xMaxSpeed !== undefined) {
          particle.maxSpeed = new Vec3(packet.xMaxSpeed, packet.yMaxSpeed, packet.zMaxSpeed)
          particle.randomizationType = packet.randomizationType
        }
        particle.data = packet.particle.data
        particle.alwaysShow = packet.alwaysShow
        return particle
      } else {
        return new Particle(
          packet.particleId,
          new Vec3(packet.x, packet.y, packet.z),
          new Vec3(packet.offsetX, packet.offsetY, packet.offsetZ),
          packet.particles,
          packet.particleData,
          packet.longDistance
        )
      }
    }
  }

  return Particle
}
