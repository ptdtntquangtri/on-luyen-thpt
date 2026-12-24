// Ma trận đề: kiểu dữ liệu, đối chiếu ngân hàng, tổng hợp và xuất Excel
import type { Catalog, QType } from './api'
import { LEVELS, QTYPES, TYPES } from './util'

export type Counts = Record<QType, number[]> // mỗi dạng câu: [Biết, Hiểu, Vận dụng]
export interface Item { topic_id: number | null; lesson_id: number | null; goal: string; n: Counts }
export interface Blueprint {
  id?: number; name: string; subject_id: number; subject?: string; grade: number; duration_min: number; pts_mcq: number; pts_tf: number; pts_short: number
  items: Item[]; shared: boolean; mine?: boolean; owner?: string; updated_at?: string
}
export type Pool = { topic_id: number; lesson_id: number | null; type: QType; level: number; n: number }[]
export const LV = [0, 1, 2]
export const newItem = (topic_id: number | null = null, lesson_id: number | null = null): Item => ({ topic_id, lesson_id, goal: '', n: { mcq: [0, 0, 0], tf: [0, 0, 0], short: [0, 0, 0] } })
export const sum = (a: number[]) => a.reduce((s, x) => s + x, 0)
export const count = (i: Item) => sum(QTYPES.map((t) => sum(i.n[t])))

/** Mỗi dòng chủ đề, bài học của môn và khối thành một dòng ma trận */
export const allItems = (cat: Catalog, subject_id: number, grade: number) => cat.topics.filter((t) => t.subject_id === subject_id && t.grade === grade).flatMap((t) => {
  const ls = cat.lessons.filter((l) => l.topic_id === t.id)
  return ls.length ? ls.map((l) => newItem(t.id, l.id)) : [newItem(t.id)]
})

/** Số câu có trong ngân hàng cho một ô, và ô đó có thiếu câu không.
 *  Dòng ghi bài học được bốc trước; dòng cả chủ đề dùng phần còn lại nên phải trừ số câu các bài đã lấy. */
export function cell(items: Item[], pool: Pool, i: Item, type: QType, k: number) {
  const has = (lesson: number | null) => sum(pool.filter((p) => p.topic_id === i.topic_id && p.type === type && p.level === k + 1 && (lesson == null || p.lesson_id === lesson)).map((p) => p.n))
  const need = (lesson: number | null) => sum(items.filter((x) => x.topic_id === i.topic_id && x.lesson_id === lesson).map((x) => x.n[type][k]))
  const have = has(i.lesson_id)
  if (i.lesson_id != null) return { have, short: i.n[type][k] > 0 && need(i.lesson_id) > have }
  const taken = [...new Set(items.filter((x) => x.topic_id === i.topic_id && x.lesson_id != null).map((x) => x.lesson_id))].map((l) => Math.min(need(l), has(l)))
  return { have, short: i.n[type][k] > 0 && need(null) + sum(taken) > have }
}

/** Số câu, số điểm, tỉ lệ theo từng mức và từng ô cột */
export function totals(b: Pick<Blueprint, 'items' | 'pts_mcq' | 'pts_tf' | 'pts_short'>) {
  const pts: Record<QType, number> = { mcq: +b.pts_mcq, tf: +b.pts_tf, short: +b.pts_short }
  const col = (t: QType, k: number) => sum(b.items.map((i) => i.n[t][k]))
  const n = sum(b.items.map(count)), points = sum(QTYPES.flatMap((t) => LV.map((k) => col(t, k) * pts[t])))
  const levels = LV.map((k) => { const p = sum(QTYPES.map((t) => col(t, k) * pts[t])); return { n: sum(QTYPES.map((t) => col(t, k))), points: p, percent: points ? (p / points) * 100 : 0 } })
  return { col, n, points, levels }
}

/** Tải ma trận kèm bản đặc tả thành một trang tính, có ô gộp như mẫu giấy */
export async function saveMatrix(b: Blueprint, cat: Catalog) {
  const { default: write } = await import('write-excel-file/browser'), t = totals(b), r2 = (x: number) => Math.round(x * 100) / 100
  const box = { borderStyle: 'thin' as const, alignVertical: 'center' as const, wrap: true }
  const text = (value: string, more = {}) => ({ value, type: String, ...box, ...more }), num = (value: number, more = {}) => ({ value, type: Number, align: 'center' as const, ...box, ...more })
  const zero = (x: number) => (x ? num(x) : { ...box, value: '', type: String }), head = { fontWeight: 'bold' as const, align: 'center' as const, backgroundColor: '#E4F4EA' }, bold = { fontWeight: 'bold' as const }
  const name = (list: { id: number; name: string }[], id: number | null) => list.find((x) => x.id === id)?.name ?? ''
  const rows: any[][] = [
    [{ value: b.name, type: String, fontWeight: 'bold', fontSize: 14 }],
    [{ value: `Môn ${name(cat.subjects, b.subject_id)}, khối ${b.grade}. Thời gian làm bài: ${b.duration_min} phút`, type: String }], [],
    [...['TT', 'Chủ đề', 'Bài học', 'Yêu cầu cần đạt'].map((x) => text(x, { ...head, rowSpan: 2 })), ...QTYPES.flatMap((q) => [text(TYPES[q].name, { ...head, columnSpan: 3 }), null, null]), text('Tổng số câu', { ...head, rowSpan: 2 })],
    [null, null, null, null, ...QTYPES.flatMap(() => LV.map((k) => text(LEVELS[k + 1], head))), null],
    ...b.items.map((i, x) => [num(x + 1), text(name(cat.topics, i.topic_id)), text(i.lesson_id ? name(cat.lessons, i.lesson_id) : 'Cả chủ đề'), text(i.goal), ...QTYPES.flatMap((q) => LV.map((k) => zero(i.n[q][k]))), num(count(i), bold)]),
    [text('Tổng số câu', { ...bold, columnSpan: 4 }), null, null, null, ...QTYPES.flatMap((q) => LV.map((k) => num(t.col(q, k), bold))), num(t.n, bold)],
    [text('Số điểm', { ...bold, columnSpan: 4 }), null, null, null, ...QTYPES.flatMap((q) => LV.map((k) => num(r2(t.col(q, k) * +b[`pts_${q}`]), bold))), num(r2(t.points), bold)], [],
    ['Mức độ', 'Số câu', 'Số điểm', 'Tỉ lệ (%)'].map((x) => text(x, head)),
    ...t.levels.map((l, k) => [text(LEVELS[k + 1]), num(l.n), num(r2(l.points)), num(r2(l.percent))]),
  ]
  await write(rows, { sheet: 'Ma tran - Dac ta', orientation: 'landscape', columns: [{ width: 10 }, { width: 28 }, { width: 28 }, { width: 46 }, ...Array(9).fill({ width: 10 }), { width: 10 }] } as any).toFile('Ma tran de.xlsx')
}
