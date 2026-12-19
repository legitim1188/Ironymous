/**
 * Ton, Vibration und Wake Lock für das Training.
 * iOS Safari kennt keine Vibration; der Ton braucht dort eine vorherige Nutzergeste (unlockAudio).
 */
let ctx: AudioContext | undefined

export function unlockAudio() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    ctx ??= new AC()
    if (ctx.state === 'suspended') void ctx.resume()
  } catch {
    /* kein Ton verfügbar */
  }
}

/** Drei kurze Töne als Pausenende. */
export function chime() {
  navigator.vibrate?.([200, 100, 200])
  if (!ctx) return
  const t0 = ctx.currentTime
  ;[0, 0.18, 0.36].forEach((offset, i) => {
    const osc = ctx!.createOscillator()
    const gain = ctx!.createGain()
    osc.type = 'sine'
    osc.frequency.value = i === 2 ? 1320 : 880
    gain.gain.setValueAtTime(0.0001, t0 + offset)
    gain.gain.exponentialRampToValueAtTime(0.3, t0 + offset + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.15)
    osc.connect(gain).connect(ctx!.destination)
    osc.start(t0 + offset)
    osc.stop(t0 + offset + 0.16)
  })
}

/** Leichte Rückmeldung beim Speichern (nur wo das Gerät vibrieren kann). */
export function tick() {
  navigator.vibrate?.(15)
}
