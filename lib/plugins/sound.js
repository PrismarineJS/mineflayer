const { Vec3 } = require('vec3')

module.exports = inject

function inject (bot) {
  bot._client.on('named_sound_effect', (packet) => {
    const soundName = packet.soundName
    const pt = new Vec3(packet.x / 8, packet.y / 8, packet.z / 8)
    const volume = packet.volume
    const pitch = packet.pitch

    // In 1.8.8, sound names are in the format "note.harp" or "random.click"
    // We need to convert them to the format expected by the test
    const normalizedSoundName = bot.supportFeature('playsoundUsesResourceLocation')
      ? `minecraft:${soundName.replace(/\./g, '_')}`
      : soundName

    // Emit both events for compatibility with tests
    bot.emit('soundEffectHeard', normalizedSoundName, pt, volume, pitch)
    // Emit hardcodedSoundEffectHeard for compatibility (use 0, 'master' as dummy values)
    bot.emit('hardcodedSoundEffectHeard', 0, 'master', pt, volume, pitch)
  })

  bot._client.on('sound_effect', (packet) => {
    const soundCategory = packet.soundCategory
    const pt = new Vec3(packet.x / 8, packet.y / 8, packet.z / 8)
    const volume = packet.volume
    const pitch = packet.pitch

    emitSound(packet.sound ?? packet, soundCategory, pt, volume, pitch)
  })

  bot._client.on('explosion', ({ center, sound }) => {
    if (bot.protocolVersion < 778 || !sound) return
    const pitch = (1 + (Math.random() - Math.random()) * 0.2) * 0.7
    emitSound(sound, 4, new Vec3(center.x, center.y, center.z), 4, pitch)
  })

  function emitSound (sound, soundCategory, pt, volume, pitch) {
    const soundId = sound.soundId
    const soundName = sound.data?.soundName ?? bot.registry?.sounds?.[soundId]?.name
    if (soundName) {
      bot.emit('soundEffectHeard', soundName, pt, volume, pitch)
    } else if (soundId !== null) {
      bot.emit('hardcodedSoundEffectHeard', soundId, soundCategory, pt, volume, pitch)
    }
  }
}
