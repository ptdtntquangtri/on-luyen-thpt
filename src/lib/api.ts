export type Role = 'admin' | 'teacher' | 'student'
export type QType = 'mcq' | 'tf' | 'short'
export interface User { id: string; username: string; full_name: string; role: Role; must_change: boolean; class: string | null }
export interface Question {
  id?: number; subject_id: number; subject?: string; grade: number; topic_id: number | null; topic?: string; lesson_id?: number | null; lesson?: string; level: number; type: QType
  content: string; image: string | null; pic?: boolean; options: string[]; answer: any; explanation: string
  shared: boolean; mine?: boolean; own?: boolean; share_ask?: 'wait' | 'no' | null; owner?: string; used?: number
}
export type Answer = number | (boolean | null)[] | string
export type Answers = Record<string, Answer>
export interface PaperQ {
  id: number; type: QType; content: string; image: string | null; pic?: boolean; options: string[]
  given?: Answer | null; answer?: any; ratio?: number | null; explanation?: string
}
export interface Topic { id: number; subject_id: number; grade: number; name: string; questions: number; mine: boolean }
export interface Lesson { id: number; topic_id: number; name: string; questions: number; mine: boolean }
export interface Catalog { topics: Topic[]; lessons: Lesson[]; classes: { id: number; name: string; grade: number; students: number }[]; subjects: { id: number; name: string }[] }
export type Pts = Record<QType, number>

const URL_ = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '')
const KEY = import.meta.env.VITE_SUPABASE_KEY || ''
export const configured = Boolean(import.meta.env.VITE_SUPABASE_URL && KEY)
export const isDemo = Boolean(import.meta.env.VITE_DEMO)

const TOKEN = 'onluyen.token'
export const getToken = () => localStorage.getItem(TOKEN)
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN, t) : localStorage.removeItem(TOKEN))

export class ApiError extends Error {
  constructor(message: string, public code: string) { super(message) }
  get offline() { return this.code === 'NETWORK' }
}

let onExpired = () => {}
export const setOnExpired = (f: () => void) => { onExpired = f }

/** Gọi một hàm trên máy chủ. Lỗi mạng và quá tải được tự thử lại, có giãn cách ngẫu nhiên. */
export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}, opt: { retries?: number; auth?: boolean } = {}): Promise<T> {
  const { retries = 0, auth = true } = opt
  const body = JSON.stringify(auth ? { p_token: getToken() ?? '', ...args } : args)
  for (let i = 0; ; i++) {
    let res: Response | null = null
    const stop = new AbortController(); setTimeout(() => stop.abort(), 20000) // AbortSignal.timeout chưa có trên iOS 15
    try {
      res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY }, body, signal: stop.signal,
      })
    } catch { /* mất mạng hoặc quá thời gian chờ */ }
    if (res?.ok) return res.json()
    const temporary = !res || res.status >= 500 || res.status === 429
    if (temporary && i < retries) {
      await new Promise((r) => setTimeout(r, 600 * 2 ** i + Math.random() * 800))
      continue
    }
    if (!res) throw new ApiError('Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.', 'NETWORK')
    const e = await res.json().catch(() => ({}))
    if (temporary) throw new ApiError('Máy chủ đang bận. Vui lòng thử lại sau giây lát.', 'NETWORK')
    if (e.code === 'PT401') onExpired()
    // P0001 và PT4xx là thông báo do hệ thống soạn; lỗi khác không nên hiện nguyên văn cho người dùng.
    const known = e.code === 'P0001' || String(e.code).startsWith('PT4')
    if (!known) console.error(fn, e)
    throw new ApiError(known ? e.message : 'Dữ liệu chưa hợp lệ, vui lòng kiểm tra lại.', e.code ?? '')
  }
}
