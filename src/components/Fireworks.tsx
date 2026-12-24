import { useEffect, useRef } from 'react'
import { sound } from '../lib/sound'

const COLORS = ['#ffd166', '#ff6b6b', '#4cc9f0', '#9bf6a3', '#f79ae0', '#ffffff']
type Dot = { x: number; y: number; vx: number; vy: number; life: number; max: number; c: string; r: number; kind: 'rocket' | 'spark' | 'paper'; spin: number }

/** Pháo hoa và giấy màu phủ lên màn hình, tự dừng sau số giây đã cho */
export default function Fireworks({ seconds = 16 }: { seconds?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const cv = ref.current!, g = cv.getContext('2d')!, pick = () => COLORS[Math.floor(Math.random() * COLORS.length)]
    let dots: Dot[] = [], raf = 0, last = performance.now(), next = 0, t = 0
    const size = () => { const k = Math.min(devicePixelRatio, 1.5); cv.width = innerWidth * k; cv.height = innerHeight * k; g.setTransform(k, 0, 0, k, 0, 0) }
    size(); addEventListener('resize', size)
    const burst = (x: number, y: number) => {
      const c = pick(), c2 = pick(), n = 70, v = 150 + Math.random() * 130
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, s = v * (0.35 + Math.random() * 0.65), m = 1 + Math.random() * 0.9; dots.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: m, max: m, c: i % 3 ? c : c2, r: 1.6 + Math.random() * 1.6, kind: 'spark', spin: 0 }) }
      sound.boom()
    }
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt
      if (t < seconds && dots.length < 1200) {
        if (t >= next) { next = t + 0.35 + Math.random() * 0.75; dots.push({ x: innerWidth * (0.1 + Math.random() * 0.8), y: innerHeight, vx: (Math.random() - 0.5) * 90, vy: -innerHeight * (0.85 + Math.random() * 0.3), life: 0.75 + Math.random() * 0.25, max: 1, c: '#ffe9b0', r: 2.4, kind: 'rocket', spin: 0 }) }
        if (Math.random() < dt * 45) dots.push({ x: Math.random() * innerWidth, y: -12, vx: (Math.random() - 0.5) * 60, vy: 90 + Math.random() * 90, life: 9, max: 9, c: pick(), r: 5 + Math.random() * 4, kind: 'paper', spin: Math.random() * 6 })
      }
      g.clearRect(0, 0, innerWidth, innerHeight)
      for (const d of dots) {
        d.life -= dt; d.x += d.vx * dt; d.y += d.vy * dt
        if (d.kind === 'spark') { d.vy += 130 * dt; d.vx *= 1 - 1.3 * dt; d.vy *= 1 - 1.3 * dt } else if (d.kind === 'rocket') d.vy += innerHeight * 0.45 * dt; else { d.spin += dt * 5; d.x += Math.sin(d.spin) * 40 * dt }
        g.globalAlpha = Math.max(0, Math.min(1, d.kind === 'spark' ? d.life / d.max : d.life)); g.fillStyle = d.c
        if (d.kind === 'paper') { g.save(); g.translate(d.x, d.y); g.rotate(d.spin); g.fillRect(-d.r / 2, (-d.r * Math.cos(d.spin * 1.7)) / 2, d.r, d.r * Math.cos(d.spin * 1.7) + 1); g.restore() } else { g.beginPath(); g.arc(d.x, d.y, d.r, 0, 7); g.fill() }
        if (d.kind === 'rocket' && d.life <= 0) burst(d.x, d.y)
      }
      g.globalAlpha = 1; dots = dots.filter((d) => d.life > 0 && d.y < innerHeight + 30)
      if (t < seconds || dots.length) raf = requestAnimationFrame(loop); else g.clearRect(0, 0, innerWidth, innerHeight)
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size) }
  }, [])
  return <canvas ref={ref} className="fireworks" aria-hidden="true" />
}
