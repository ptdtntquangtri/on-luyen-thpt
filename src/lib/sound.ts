// Âm thanh cho phòng thi trực tiếp, tạo ngay trên trình duyệt nên không cần tải tệp nào
let ctx: AudioContext | null = null, out: GainNode | null = null
let muted = localStorage.getItem('onluyen.tat-tieng') === '1'
export const isMuted = () => muted
export function setMuted(v: boolean) { muted = v; localStorage.setItem('onluyen.tat-tieng', v ? '1' : '0'); if (out) out.gain.value = v ? 0 : 0.7 }
/** Trình duyệt chỉ cho phát tiếng sau khi người dùng bấm vào trang, nên gọi hàm này trong lúc bấm nút */
export function unlock() {
  try {
    if (!ctx) { ctx = new AudioContext(); out = ctx.createGain(); out.gain.value = muted ? 0 : 0.7; out.connect(ctx.destination) }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  } catch { /* máy không có loa hoặc trình duyệt quá cũ */ }
}
const ready = () => !muted && ctx?.state === 'running'

function tone(f: number, at: number, len: number, type: OscillatorType = 'triangle', vol = 0.25, to?: number) {
  const o = ctx!.createOscillator(), g = ctx!.createGain(), t = ctx!.currentTime + at
  o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + len)
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  o.connect(g).connect(out!); o.start(t); o.stop(t + len + 0.05)
}
let hiss: AudioBuffer | null = null
function noise(at: number, len: number, freq: number, vol: number, q = 0.8, type: BiquadFilterType = 'bandpass') {
  if (!hiss) { hiss = ctx!.createBuffer(1, ctx!.sampleRate, ctx!.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 }
  const s = ctx!.createBufferSource(), b = ctx!.createBiquadFilter(), g = ctx!.createGain(), t = ctx!.currentTime + at
  s.buffer = hiss; b.type = type; b.frequency.value = freq; b.Q.value = q
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  s.connect(b).connect(g).connect(out!); s.start(t, Math.random() * 0.5, len + 0.05)
}
const play = (f: () => void) => { if (ready()) try { f() } catch { /* bỏ qua, không để tiếng làm hỏng màn hình */ } }

export const sound = {
  /** Có em vào phòng */
  join: () => play(() => { tone(660, 0, 0.12, 'sine', 0.18); tone(990, 0.08, 0.18, 'sine', 0.18) }),
  /** Hiệu lệnh bắt đầu */
  go: () => play(() => { for (const i of [0, 1, 2]) tone(523, i * 0.28, 0.2, 'square', 0.09); tone(1047, 0.84, 0.7, 'square', 0.12) }),
  tick: () => play(() => tone(880, 0, 0.09, 'square', 0.07)),
  /** Có em nộp bài */
  submit: () => play(() => { tone(784, 0, 0.16, 'sine', 0.2); tone(1175, 0.1, 0.3, 'sine', 0.2) }),
  /** Có em xin vào làm lại */
  ask: () => play(() => [0, 0.32].forEach((t) => { tone(880, t, 0.14, 'sine', 0.24); tone(659, t + 0.14, 0.16, 'sine', 0.24) })),
  /** Có người dẫn đầu mới */
  leader: () => play(() => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, i === 3 ? 0.55 : 0.16, 'triangle', 0.3))),
  /** Trống dồn, nhỏ đến to */
  drum: (sec: number) => play(() => { const n = Math.round(sec * 18); for (let i = 0; i < n; i++) noise(i / 18, 0.08, 190, 0.25 + 0.75 * (i / n), 0.9, 'lowpass') }),
  /** Mỗi bậc được công bố */
  step: () => play(() => { noise(0, 0.5, 5200, 0.35, 0.5, 'highpass'); [392, 494, 587].forEach((f) => tone(f, 0, 0.8, 'triangle', 0.2)) }),
  /** Kèn mừng nhà vô địch và tiếng vỗ tay */
  fanfare: () => play(() => {
    const m: [number, number, number][] = [[523, 0, 0.16], [523, 0.18, 0.16], [523, 0.36, 0.16], [659, 0.54, 0.42], [523, 1, 0.2], [659, 1.22, 0.2], [784, 1.44, 1.3]]
    for (const [f, t, l] of m) { tone(f, t, l, 'sawtooth', 0.11); tone(f / 2, t, l, 'triangle', 0.22); tone(f * 1.5, t, l, 'triangle', 0.08) }
    noise(0, 1.4, 6000, 0.4, 0.4, 'highpass')
    for (let i = 0; i < 230; i++) noise(0.8 + Math.random() * 5.5, 0.045, 1100 + Math.random() * 1500, 0.32 * Math.random(), 1.1)
  }),
  /** Pháo hoa nổ */
  boom: () => play(() => { tone(150, 0, 0.5, 'sine', 0.4, 42); noise(0, 0.35, 700, 0.35, 0.5, 'lowpass'); for (let i = 0; i < 9; i++) noise(0.18 + Math.random() * 0.6, 0.04, 3800, 0.14, 1) }),
}
