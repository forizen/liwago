// Sound design for the onboarding film, synthesized with Web Audio: no audio files, nothing to license.
// Browsers only allow audio after a user gesture, so call unlock() from the first tap.

class FilmSound {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private wind: { source: AudioBufferSourceNode; gain: GainNode } | null = null
  muted = false

  unlock() {
    if (this.ctx) {
      void this.ctx.resume()
      return
    }
    this.ctx = new AudioContext()
    this.master = this.ctx.createGain()
    this.master.gain.value = this.muted ? 0 : 0.8
    this.master.connect(this.ctx.destination)
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.05)
  }

  private noise(seconds: number) {
    const ctx = this.ctx!
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    return buffer
  }

  /** Desert wind bed: band-passed noise whose filter drifts slowly. */
  startWind(level = 0.18) {
    if (!this.ctx || !this.master || this.wind) return
    const ctx = this.ctx
    const source = ctx.createBufferSource()
    source.buffer = this.noise(4)
    source.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 500
    filter.Q.value = 0.7
    const lfo = ctx.createOscillator()
    const lfoGain = ctx.createGain()
    lfo.frequency.value = 0.12
    lfoGain.gain.value = 300
    lfo.connect(lfoGain).connect(filter.frequency)
    lfo.start()
    const gain = ctx.createGain()
    gain.gain.value = 0
    gain.gain.setTargetAtTime(level, ctx.currentTime, 1.2)
    source.connect(filter).connect(gain).connect(this.master)
    source.start()
    this.wind = { source, gain }
  }

  stopWind() {
    if (!this.ctx || !this.wind) return
    const { source, gain } = this.wind
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4)
    source.stop(this.ctx.currentTime + 2)
    this.wind = null
  }

  /** Air rushing past: a noise sweep. */
  whoosh(duration = 0.7, from = 300, to = 3000) {
    if (!this.ctx || !this.master) return
    const ctx = this.ctx
    const now = ctx.currentTime
    const source = ctx.createBufferSource()
    source.buffer = this.noise(duration)
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = 1.4
    filter.frequency.setValueAtTime(from, now)
    filter.frequency.exponentialRampToValueAtTime(to, now + duration)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.5, now + duration * 0.6)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    source.connect(filter).connect(gain).connect(this.master)
    source.start()
  }

  /** Heavy hit: a falling sine for the body plus a short noise crack. */
  thud(pitch = 90) {
    if (!this.ctx || !this.master) return
    const ctx = this.ctx
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.frequency.setValueAtTime(pitch * 1.8, now)
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.5, now + 0.35)
    const body = ctx.createGain()
    body.gain.setValueAtTime(0.9, now)
    body.gain.exponentialRampToValueAtTime(0.0001, now + 0.45)
    osc.connect(body).connect(this.master)
    osc.start(now)
    osc.stop(now + 0.5)

    const crack = ctx.createBufferSource()
    crack.buffer = this.noise(0.08)
    const crackGain = ctx.createGain()
    crackGain.gain.setValueAtTime(0.35, now)
    crackGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08)
    crack.connect(crackGain).connect(this.master)
    crack.start(now)
  }

  /** Small click: pin landing, counter digit, printer step. */
  tick(pitch = 1800, level = 0.12) {
    if (!this.ctx || !this.master) return
    const ctx = this.ctx
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(pitch, now)
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.6, now + 0.05)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(level, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06)
    osc.connect(gain).connect(this.master)
    osc.start(now)
    osc.stop(now + 0.07)
  }

  /** Soft rising tone for reveals. */
  shimmer() {
    if (!this.ctx || !this.master) return
    const ctx = this.ctx
    const now = ctx.currentTime
    for (const [i, freq] of [523.25, 659.25, 783.99].entries()) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = freq
      const gain = ctx.createGain()
      const start = now + i * 0.07
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.05)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.2)
      osc.connect(gain).connect(this.master)
      osc.start(start)
      osc.stop(start + 1.3)
    }
  }

  dispose() {
    this.stopWind()
    void this.ctx?.close()
    this.ctx = null
    this.master = null
  }
}

export type { FilmSound }
export const createFilmSound = () => new FilmSound()
