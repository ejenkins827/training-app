// Sound + haptic feedback. iOS Safari has no vibration API; on iOS 18+ toggling a hidden
// <input switch> during a tap gives a light haptic tick. If that stops working, sound + the
// on-screen pulse still fire.

let ctx: AudioContext | null = null
function audio(): AudioContext | null {
  try {
    ctx ??= new (window.AudioContext || (window as any).webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume()
    return ctx
  } catch {
    return null
  }
}

/** Call from any tap to unlock audio on iOS. */
export function unlockAudio() {
  audio()
}

function tone(freq: number, start: number, dur: number, vol = 0.18) {
  const a = audio()
  if (!a) return
  const o = a.createOscillator()
  const g = a.createGain()
  o.type = 'sine'
  o.frequency.value = freq
  const t = a.currentTime + start
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(vol, t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(a.destination)
  o.start(t)
  o.stop(t + dur + 0.05)
}

export const sounds = {
  set: () => { tone(660, 0, 0.12); tone(990, 0.08, 0.18) },
  restDone: () => { tone(880, 0, 0.2); tone(880, 0.3, 0.2); tone(1175, 0.6, 0.35) },
  finish: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.3)) }
}

let hapticLabel: HTMLLabelElement | null = null
export function haptic() {
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(25)
    return
  }
  if (!hapticLabel) {
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.setAttribute('switch', '')
    input.id = 'haptic-switch'
    input.setAttribute('aria-hidden', 'true')
    input.tabIndex = -1
    hapticLabel = document.createElement('label')
    hapticLabel.htmlFor = input.id
    hapticLabel.setAttribute('aria-hidden', 'true')
    for (const el of [input, hapticLabel]) {
      el.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none'
      document.body.appendChild(el)
    }
  }
  hapticLabel.click()
}
