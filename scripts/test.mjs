// Kiểm thử phần lõi: phân quyền, chấm điểm, thu bài, 200 học sinh. Chạy: npm test
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createDb } from './db.mjs'
import { analyse, cuts, gaps, quick } from '../src/lib/pdfcut.ts'

// Hai phần độc lập (mỗi phần một cơ sở dữ liệu riêng) chạy song song cho nhanh.
const PART = process.argv[2]
if (!PART) {
  const codes = await Promise.all(['core', 'load', 'mathtype'].map((p) => new Promise((ok) => {
    let out = ''
    const c = spawn(process.execPath, p === 'mathtype' ? [fileURLToPath(new URL('./test-mathtype.mjs', import.meta.url))] : [fileURLToPath(import.meta.url), p])
    c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d))
    c.on('close', (code) => { console.log(out); ok(code) })
  })))
  process.exit(codes.some(Boolean) ? 1 : 0)
}

const ctx = await createDb()
const { db, rpc } = ctx
let n = 0
const test = async (name, fn) => { await fn(); n++; console.log('  ✓', name) }
const fails = (p, re) => assert.rejects(p, (e) => { assert.match(e.message, re); return true })
const login = async (u, p = 'matkhau1') => (await rpc('login', { p_username: u, p_password: p })).token

await db.query(`select app.create_admin('Admin', 'admin123')`)
const admin = await login('admin', 'admin123')
await rpc('import_users', { p_token: admin, p_role: 'teacher', p_rows: ['gv1', 'gv2'].map((u) => ({ username: u, full_name: u, password: 'matkhau1' })) })
const all = Array.from({ length: 200 }, (_, i) => `hs${i + 1}`)
const names = PART === 'load' ? all : [...all.slice(0, 8), 'hs200']
for (let i = 0; i < names.length; i += 40)
  await rpc('import_users', { p_token: admin, p_role: 'student', p_rows: names.slice(i, i + 40).map((u) => ({ username: u, full_name: u, password: 'matkhau1', class: '12A1' })) })
const gv = await login('gv1'), gv2 = await login('gv2')
const cat = await rpc('catalog', { p_token: gv })
const subject_id = cat.subjects[0].id, classId = cat.classes[0].id
const base = { subject_id, grade: 12 }
const Q = [
  { ...base, type: 'mcq', content: 'm1', options: ['đúng', 's1', 's2', 's3'], answer: 0 },
  { ...base, type: 'mcq', content: 'm2', options: ['s1', 's2', 'đúng', 's3'], answer: 2 },
  { ...base, type: 'tf', content: 't1', options: ['Đ1', 'S1', 'Đ2', 'S2'], answer: [true, false, true, false] },
  { ...base, type: 'short', content: 's1', answer: ['1,5', 'hà nội'], explanation: 'BIMAT' },
]
const { ids } = await rpc('save_questions', { p_token: gv, p_rows: Q })
const mkExam = async (d = {}) => {
  const { id } = await rpc('save_exam', { p_token: gv, p_data: { title: 'KT', subject_id, question_ids: ids, show_result: 'review', class_ids: [classId], ...d } })
  await rpc('set_exam_status', { p_token: gv, p_id: id, p_status: 'open' })
  return rpc('get_exam', { p_token: gv, p_id: id })
}
// Trả lời đúng theo thứ tự đã xáo trộn; tfOk = số ý đúng
const solve = (a, tfOk = 4, shortAns = '1.50') => Object.fromEntries(a.questions.map((q) => [q.id,
  q.type === 'mcq' ? q.options.indexOf('đúng') : q.type === 'tf' ? q.options.map((o, i) => o.startsWith('Đ') === (i < tfOk)) : shortAns]))
const score = async (tok, id) => (await rpc('get_review', { p_token: tok, p_id: id })).score

if (PART === 'core') {
console.log('Tài khoản và phân quyền')
await test('không đọc được bảng trực tiếp', () => fails(db.transaction(async (tx) => { await tx.exec('set local role anon'); await tx.query('select * from app.users') }), /permission denied/))
await test('không gọi được hàm nội bộ', () => fails(db.transaction(async (tx) => { await tx.exec('set local role anon'); await tx.query(`select app.create_admin('x12','x123456')`) }), /permission denied/))
await test('sai mật khẩu bị từ chối, sai 8 lần bị khóa tạm', async () => {
  for (let i = 0; i < 8; i++) assert.match((await rpc('login', { p_username: 'hs200', p_password: 'sai' })).error, /không đúng/)
  assert.match((await rpc('login', { p_username: 'hs200', p_password: 'matkhau1' })).error, /2 phút/)
  await db.query(`update app.users set locked_until = null where username = 'hs200'`)
  assert.ok(await login('hs200'))
})
await test('học sinh đăng nhập máy khác thì máy cũ bị thoát', async () => {
  const a = await login('hs1'); await login('hs1')
  await assert.rejects(rpc('me', { p_token: a }), (e) => e.code === 'PT401')
})
const s1 = await login('hs1')
await test('học sinh không gọi được API của giáo viên/quản trị', async () => {
  for (const f of ['list_users', 'list_questions', 'list_exams', 'catalog', 'dashboard']) await assert.rejects(rpc(f, { p_token: s1 }), (e) => e.code === 'PT403')
})
await test('giáo viên không tạo được tài khoản, không đổi mật khẩu quản trị', async () => {
  await assert.rejects(rpc('save_user', { p_token: gv, p_data: {} }), (e) => e.code === 'PT403')
  const me = await rpc('me', { p_token: admin })
  await fails(rpc('reset_password', { p_token: gv, p_id: me.id, p_password: 'abcdef1' }), /Không tìm thấy/)
})
await test('nhập danh sách: báo lỗi từng dòng, giữ dòng đúng', async () => {
  const r = await rpc('import_users', { p_token: admin, p_role: 'student', p_rows: [
    { username: 'hs1', full_name: 'Trùng', password: 'matkhau1' }, { username: 'khac', full_name: 'Khác', password: 'matkhau1', class: '11B2' }] })
  assert.equal(r.created, 1); assert.equal(r.errors.length, 1)
})

console.log('Câu hỏi và đề thi')
await test('từ chối câu hỏi thiếu đáp án', async () => {
  await fails(rpc('save_questions', { p_token: gv, p_rows: [{ ...Q[0], answer: null }] }), /đáp án/)
  await fails(rpc('save_questions', { p_token: gv, p_rows: [{ ...Q[2], answer: [true] }] }), /4 ý/)
  await fails(rpc('save_questions', { p_token: gv, p_rows: [{ ...Q[3], answer: [] }] }), /đáp án/)
  await fails(rpc('save_questions', { p_token: gv, p_rows: [Q[0], { ...Q[0], content: '' }] }), /Câu 2/)
})
await test('đề PDF: nhận ra từng câu, dữ kiện chung, phần, hai cột', async () => {
  const L = (s, y, x = 60, w = s.length * 5) => ({ str: s, x, y, w, h: 12 }), page = (...items) => ({ w: 595, h: 842, items })
  const abcd = (y, x = 60) => ['A. 1', 'B. 2', 'C. 3', 'D. 4'].map((s, i) => L(s, y, x + i * 55))
  const one = analyse([
    page(L('PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn', 80), L('Câu 1. Theo kết quả của', 110), L('Câu 7 trong sách, chọn ý đúng', 126), ...abcd(142), L('Sử dụng thông tin sau cho câu 2 và câu 3: vật nặng 1 kg', 170), L('Câu 2: Tính cơ năng', 190), ...abcd(206), L('Trang 1/2 - Mã đề 101', 815)),
    page(...['Câu 3. Tính chu kỳ'].map((s) => L(s, 80)), ...abcd(96), L('PHẦN II. Câu trắc nghiệm đúng sai', 130), L('Câu 1. Xét các phát biểu', 150), ...'abcd'.split('').map((c, i) => L(c + ') ý', 170 + i * 16)), L('PHẦN III. Câu trắc nghiệm trả lời ngắn', 260), L('Câu 1. Bằng bao nhiêu?', 280), L('----- HẾT -----', 310), L('ĐÁP ÁN', 330), L('Câu 1. A', 350), L('Trang 2/2 - Mã đề 101', 815)),
  ]), c = cuts(one.pages, one.marks)
  assert.deepEqual(c.map((x) => x.type), ['mcq', 'mcq', 'mcq', 'tf', 'short'])
  assert.match(c[0].text, /Câu 7 trong sách/); assert.deepEqual(gaps(one.marks), [])
  for (const i of [1, 2]) { assert.match(c[i].text, /vật nặng 1 kg/); assert.equal(c[i].parts.length, 2) }
  assert.ok(c.every((x) => !/Mã đề|HẾT/.test(x.text)))
  const two = analyse([page(...[1, 2, 3].flatMap((n) => [L(`Câu ${n}. Hỏi ${n}`, n * 100, 40), ...abcd(n * 100 + 16, 40)]), ...[4, 5, 7].flatMap((n, i) => [L(`Câu ${n}. Hỏi ${n}`, 100 + i * 100, 320), ...abcd(116 + i * 100, 320)]))])
  assert.equal(two.pages[0].cols, 2); assert.deepEqual(two.marks.map((m) => m.no), [1, 2, 3, 4, 5, 7]); assert.equal(gaps(two.marks).length, 1)
  const jump = analyse([page(L('Câu 1. Xem lại', 100), L('Câu 4. ở đề trước', 116), ...[2, 3, 4].map((n) => L(`Câu ${n}. Hỏi`, 100 + n * 50)))])
  assert.deepEqual(jump.marks.map((m) => [m.no, Math.round(m.y)]), [[1, 88], [2, 188], [3, 238], [4, 288]])
  assert.doesNotMatch(cuts(two.pages, two.marks)[0].text, /Hỏi 4/)
  assert.equal(analyse([page(...[1, 2, 3].map((n) => L(`${n}. Which word`, n * 80)))]).marks.length, 3)
  assert.deepEqual([...quick('mcq', 'abc 5D')], [[0, 0], [1, 1], [2, 2], [4, 3]])
  assert.deepEqual([...quick('tf', 'ĐSĐS, 3: ddss')], [[0, [true, false, true, false]], [2, [true, true, false, false]]])
  assert.deepEqual([...quick('short', '2,5; ; -3')], [[0, ['2,5']], [2, ['-3']]])
})
await test('câu cắt từ PDF: phải có ảnh, không trộn phương án, sửa vẫn giữ', async () => {
  const image = 'data:image/png;base64,iVBORw0KGgo=', pic = { ...Q[0], options: ['A', 'B', 'C', 'D'], answer: 2, image, pic: true }
  await fails(rpc('save_questions', { p_token: gv, p_rows: [{ ...pic, image: null }] }), /cần có ảnh/)
  const { ids: qs } = await rpc('save_questions', { p_token: gv, p_rows: Array.from({ length: 12 }, (_, i) => ({ ...pic, content: 'pdf' + i })) })
  const e = await mkExam({ question_ids: qs, shuffle_options: true }), s = await login('hs8'), a = await rpc('start_attempt', { p_token: s, p_code: e.code })
  assert.equal(a.questions.length, 12)
  for (const q of a.questions) { assert.equal(q.pic, true); assert.equal(q.options.map((o) => o.text ?? o).join(''), 'ABCD') }
  await rpc('save_questions', { p_token: gv, p_rows: [{ ...pic, id: qs[0], content: 'pdf sửa', pic: undefined }] })
  assert.equal((await rpc('get_exam', { p_token: gv, p_id: e.id })).questions.find((q) => q.id === qs[0]).pic, true)
})
const ex = await mkExam({ pts_mcq: 0.25, pts_tf: 1, pts_short: 0.5 }) // tổng 2 điểm, quy về thang 10
await test('giáo viên khác không xem/sửa được đề và câu hỏi riêng', async () => {
  await fails(rpc('get_exam', { p_token: gv2, p_id: ex.id }), /Không tìm thấy/)
  await fails(rpc('save_questions', { p_token: gv2, p_rows: [{ ...Q[0], id: ids[0] }] }), /của mình/)
  await fails(rpc('save_exam', { p_token: gv2, p_data: { title: 'x', subject_id, question_ids: ids } }), /chưa được giáo viên ra câu chia sẻ/)
  assert.equal((await rpc('list_questions', { p_token: gv2 })).total, 0)
})
await test('học sinh khác lớp không vào được', async () => fails(rpc('exam_info', { p_token: await login('khac'), p_code: ex.code }), /không dành cho lớp/))

console.log('Chủ đề')
await test('thêm nhiều chủ đề, tên trùng không tạo lại, tách theo môn và khối', async () => {
  const add = (g, names, t = gv) => rpc('add_topics', { p_token: t, p_subject: subject_id, p_grade: g, p_names: names })
  assert.equal((await add(12, ['Ham so', '  Tich   phan ', 'HAM SO', ''])).added, 2)
  assert.equal((await add(11, ['Ham so'])).added, 1)
  await assert.rejects(add(12, ['x'], s1), (e) => e.code === 'PT403')
})
await test('câu hỏi vào đúng chủ đề; sai môn hoặc khối bị từ chối; lọc theo chủ đề', async () => {
  const tp = (await rpc('catalog', { p_token: gv })).topics, t12 = tp.find((t) => t.name === 'Ham so' && t.grade === 12), t11 = tp.find((t) => t.grade === 11)
  await fails(rpc('save_questions', { p_token: gv, p_rows: [{ ...Q[0], topic_id: t11.id }] }), /không thuộc môn và khối/)
  const { ids: [a, b] } = await rpc('save_questions', { p_token: gv, p_rows: [{ ...Q[0], topic_id: t12.id }, { ...Q[1], topic: 'ham so' }] })
  const r = await rpc('list_questions', { p_token: gv, p_filter: { topic_id: t12.id } })
  assert.deepEqual(r.rows.map((q) => q.id).sort(), [a, b].sort()); assert.equal(r.rows[0].topic, 'Ham so')
})
await test('sửa, xóa, gộp chủ đề đúng quyền', async () => {
  const get = async () => (await rpc('catalog', { p_token: gv })).topics.filter((t) => t.grade === 12), [h, t] = ['Ham so', 'Tich phan'].map((n) => n)
  let tp = await get(); const H = tp.find((x) => x.name === h), P = tp.find((x) => x.name === t)
  await fails(rpc('rename_topic', { p_token: gv2, p_id: H.id, p_name: 'x' }), /người khác tạo/)
  await fails(rpc('rename_topic', { p_token: gv, p_id: H.id, p_name: 'tich phan' }), /cùng tên/)
  await fails(rpc('delete_topic', { p_token: gv, p_id: H.id }), /còn câu hỏi/)
  await rpc('delete_topic', { p_token: gv, p_id: H.id, p_move_to: P.id })
  tp = await get(); assert.equal(tp.length, 1); assert.equal(tp[0].questions, 2)
})
await test('nâng cấp từ bản cũ: chủ đề gõ tay chuyển thành danh mục, không mất câu nào', async () => {
  const { ids: [a, b] } = await rpc('save_questions', { p_token: gv, p_rows: [Q[0], Q[1]] })
  await db.query(`update app.questions set topic = case id when $1 then 'Xac suat' else ' xac suat ' end where id in ($1, $2)`, [a, b])
  await db.exec(await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8'))
  const { rows } = await db.query('select topic_id, topic from app.questions where id in ($1, $2)', [a, b])
  assert.ok(rows[0].topic_id); assert.equal(rows[0].topic_id, rows[1].topic_id); assert.equal(rows[0].topic, '')
})

console.log('Bài học và ma trận đề')
await test('bài học nằm trong chủ đề; sai chủ đề bị từ chối; xóa bài không mất câu', async () => {
  const add = (rows, t = gv) => rpc('add_lessons', { p_token: t, p_subject: subject_id, p_grade: 10, p_rows: rows })
  const r = await add([{ topic: 'Menh de', lesson: 'Bai 1' }, { topic: 'menh de', lesson: ' bai  1' }, { topic: 'Menh de', lesson: 'Bai 2' }, { topic: 'Ham so 10', lesson: 'Bai 1' }, { topic: 'Rong', lesson: '' }])
  assert.deepEqual([r.topics, r.lessons], [3, 3]); assert.equal(r.ids[0], r.ids[1])
  await assert.rejects(add([{ topic: 'x' }], s1), (e) => e.code === 'PT403')
  const c = await rpc('catalog', { p_token: gv }), t = c.topics.find((x) => x.name === 'Menh de'), l = c.lessons.find((x) => x.topic_id === t.id), other = c.lessons.find((x) => x.topic_id !== t.id)
  const q = { ...Q[0], grade: 10, topic_id: t.id }
  await fails(rpc('save_questions', { p_token: gv, p_rows: [{ ...q, lesson_id: other.id }] }), /không thuộc chủ đề/)
  const { ids: [a, b] } = await rpc('save_questions', { p_token: gv, p_rows: [{ ...q, lesson_id: l.id }, { ...Q[1], grade: 10, topic: 'Menh de', lesson_name: 'BAI 1' }] })
  assert.deepEqual((await rpc('list_questions', { p_token: gv, p_filter: { lesson_id: l.id } })).rows.map((x) => x.id), [b, a])
  await fails(rpc('delete_lesson', { p_token: gv2, p_id: l.id }), /người khác tạo/)
  await rpc('delete_lesson', { p_token: gv, p_id: l.id })
  const left = (await rpc('list_questions', { p_token: gv, p_filter: { topic_id: t.id } })).rows; assert.equal(left.length, 2); assert.equal(left[0].lesson_id, null)
  for (const id of [a, b]) await rpc('delete_question', { p_token: gv, p_id: id })
})
await test('xếp nhiều câu vào bài cùng lúc, đúng quyền; lọc câu chưa xếp bài', async () => {
  const { ids: qs } = await rpc('save_questions', { p_token: gv, p_rows: [1, 2, 3].map((i) => ({ ...Q[0], grade: 10, content: 'xep' + i, topic: 'Menh de' })) })
  const c = await rpc('catalog', { p_token: gv }), t = c.topics.find((x) => x.name === 'Menh de'), l = c.lessons.find((x) => x.topic_id === t.id), o = c.lessons.find((x) => x.topic_id !== t.id), go = (d, tk = gv) => rpc('assign_questions', { p_token: tk, p_ids: qs.slice(0, 2), ...d })
  const none = async () => (await rpc('list_questions', { p_token: gv, p_filter: { topic_id: t.id, lesson_id: 'none' } })).total
  assert.equal(await none(), 3)
  await fails(go({ p_topic: t.id, p_lesson: o.id }), /không thuộc chủ đề/); await fails(go({ p_topic: c.topics.find((x) => x.grade === 12).id }), /môn và khối/)
  await fails(go({ p_topic: t.id }, gv2), /của mình/); await fails(go({}), /Chưa chọn/); await fails(go({ p_level: 4 }), /không hợp lệ/); await assert.rejects(go({ p_level: 2 }, s1), (e) => e.code === 'PT403')
  assert.equal((await go({ p_topic: t.id, p_lesson: l.id })).count, 2); assert.equal(await none(), 1)
  await go({ p_level: 3 }); const r = (await rpc('list_questions', { p_token: gv, p_filter: { lesson_id: l.id } })).rows; assert.deepEqual(r.map((x) => [x.lesson_id, x.level, x.answer]), [[l.id, 3, 0], [l.id, 3, 0]])
  for (const id of qs) await rpc('delete_question', { p_token: gv, p_id: id })
})
await test('chia sẻ nhiều câu: câu mình có hiệu lực ngay, câu người khác phải được đồng ý', async () => {
  const mk = async (tk, c) => (await rpc('save_questions', { p_token: tk, p_rows: [1, 2, 3].map((i) => ({ ...Q[0], grade: 11, content: c + i })) })).ids
  const a = await mk(gv, 'chiase'), ad = await mk(admin, 'cuaadmin'), F = { grade: 11, search: 'chiase' }
  const see = async (tk, f = F) => (await rpc('list_questions', { p_token: tk, p_filter: f })).total, share = (tk, ids, p_shared = true) => rpc('share_questions', { p_token: tk, p_ids: ids, p_shared })
  const asks = async (tk) => [(await rpc('list_questions', { p_token: tk })).asks, (await rpc('dashboard', { p_token: tk })).asks]
  // Giáo viên: chia sẻ ngay, người khác không động vào được
  await fails(share(gv2, a), /của mình/); await assert.rejects(share(s1, a), (e) => e.code === 'PT403'); await fails(share(gv, []), /1 đến 500/)
  assert.deepEqual(await share(gv, a.slice(0, 2)), { done: 2, asked: 0 }); assert.equal(await see(gv2), 2); await fails(share(gv2, a.slice(0, 1), false), /của mình/)
  assert.deepEqual(await share(gv, a, false), { done: 2, asked: 0 }); assert.equal(await see(gv2), 0)
  // Quản trị: câu mình chia sẻ ngay, câu giáo viên chỉ gửi yêu cầu; sửa câu cũng không bật được dùng chung
  assert.deepEqual(await share(admin, [...a, ...ad]), { done: 3, asked: 3 }); assert.equal(await see(gv2), 0); assert.equal(await see(gv2, { grade: 11, search: 'cuaadmin' }), 3)
  await rpc('save_questions', { p_token: admin, p_rows: [{ ...Q[0], grade: 11, id: a[0], content: 'chiase1', shared: true }] }); assert.equal(await see(gv2), 0)
  assert.deepEqual(await asks(gv), [3, 3]); assert.deepEqual(await asks(gv2), [0, 0]); assert.equal(await see(gv, { share: 'wait' }), 3)
  for (const tk of [admin, gv2]) assert.equal((await rpc('answer_share', { p_token: tk, p_ok: true, p_ids: a })).count, 0)
  assert.equal((await rpc('answer_share', { p_token: gv, p_ok: true, p_ids: [a[0]] })).count, 1); assert.equal(await see(gv2), 1)
  assert.deepEqual(await share(admin, [a[1]], false), { done: 0, asked: 1 }); assert.equal((await rpc('answer_share', { p_token: gv, p_ok: false })).count, 1); assert.equal(await see(gv2), 1)
  assert.deepEqual((await rpc('question_ids', { p_token: admin, p_filter: F })).map((q) => [q.id, q.own, q.shared, q.share_ask]), [[a[2], false, false, 'no'], [a[1], false, false, null], [a[0], false, true, null]])
  await share(admin, [a[0]], false); assert.equal(await see(gv2), 1) // quản trị không tự ngừng chia sẻ câu của giáo viên
  assert.equal((await rpc('question_ids', { p_token: gv2, p_filter: { grade: 11 } })).length, 0) // câu dùng chung của người khác không nằm trong phần chọn tất cả
  // Giáo viên tự lưu câu ở dạng dùng chung cũng là trả lời yêu cầu
  await share(admin, [a[2]]); await rpc('save_questions', { p_token: gv, p_rows: [{ ...Q[0], grade: 11, id: a[2], content: 'chiase3', shared: true }] }); assert.deepEqual(await asks(gv), [0, 0]); assert.equal(await see(gv2), 2)
  // Xóa nhiều câu một lần
  await fails(rpc('delete_questions', { p_token: gv2, p_ids: a }), /của mình/); assert.equal(await see(gv), 3)
  assert.equal((await rpc('delete_questions', { p_token: gv, p_ids: a })).count, 3); await rpc('delete_questions', { p_token: admin, p_ids: ad }); assert.equal(await see(admin, { grade: 11 }), 0)
})
// Ngân hàng khối 10: bài A có 3 câu Biết, bài B có 2, 1 câu chưa xếp bài; thêm 1 câu nhập trùng và 1 câu Đúng/Sai mức Hiểu
const bank = { subject_id, grade: 10, topic: 'Ma tran' }, mk1 = (content, lesson_name, x = {}) => ({ ...Q[0], ...bank, content, lesson_name, ...x })
const bk = (await rpc('save_questions', { p_token: gv, p_rows: [mk1('a1', 'A'), mk1('a2', 'A'), mk1('a3', 'A'), mk1('b1', 'B'), mk1('b2', 'B'), mk1('c1', ''), mk1('a1', 'A'), { ...Q[2], ...bank, lesson_name: 'B', level: 2 }] })).ids
const bcat = await rpc('catalog', { p_token: gv }), T = bcat.topics.find((x) => x.name === 'Ma tran').id, [LA, LB] = ['A', 'B'].map((n) => bcat.lessons.find((x) => x.topic_id === T && x.name === n).id)
const row = (lesson_id, mcq, tf = [0, 0, 0]) => ({ topic_id: T, lesson_id, goal: 'yc', n: { mcq, tf, short: [0, 0, 0] } })
const draw = (items, x = {}) => rpc('draw_questions', { p_token: gv, p_subject: subject_id, p_grade: 10, p_items: items, ...x })
await test('đếm câu trong ngân hàng: câu nhập trùng tính một lần', async () => {
  const p = await rpc('question_pool', { p_token: gv, p_subject: subject_id, p_grade: 10 }), n = (l, t, v) => p.find((x) => x.topic_id === T && x.lesson_id === l && x.type === t && x.level === v)?.n
  assert.deepEqual([n(LA, 'mcq', 1), n(LB, 'mcq', 1), n(null, 'mcq', 1), n(LB, 'tf', 2)], [3, 2, 1, 1])
  assert.equal((await rpc('question_pool', { p_token: gv2, p_subject: subject_id, p_grade: 10 })).length, 0)
})
await test('bốc đúng bài, dạng, mức độ; đủ câu thì luôn bốc đủ, không trùng', async () => {
  // Cả chủ đề cần 3, bài A cần 3: vừa khít 6 câu, nên dòng cả chủ đề không được lấy tranh câu của bài A
  for (let i = 0; i < 25; i++) {
    const r = await draw([row(null, [3, 0, 0]), row(LA, [2, 0, 0], [0, 0, 0]), row(LA, [1, 0, 0]), row(LB, [0, 0, 0], [0, 1, 0])])
    assert.equal(r.need, 7); assert.equal(r.questions.length, 7)
    assert.equal(new Set(r.questions.map((q) => q.content)).size, 7); assert.equal(r.questions.at(-1).type, 'tf'); assert.equal(r.questions.filter((q) => q.lesson_id === LA).length, 3)
  }
})
await test('thiếu câu: trả về số bốc được; ma trận sai bị từ chối', async () => {
  const r = await draw([row(LB, [5, 1, 0])]); assert.deepEqual([r.need, r.questions.length], [6, 2])
  await fails(draw([row(LB, [0, 0, 0])]), /chưa đặt số câu/); await fails(draw([]), /chưa có dòng/); await fails(draw([row(999999, [1, 0, 0])]), /Dòng 1: bài học/)
  await fails(draw([row(LB, [-1, 0, 0])]), /không hợp lệ/); await fails(draw([row(LB, [99, 99, 99])]), /tối đa là 200/); await fails(draw([{ ...row(null, [1, 0, 0]), topic_id: null }]), /chưa chọn chủ đề/)
  await assert.rejects(draw([row(LB, [1, 0, 0])], { p_token: s1 }), (e) => e.code === 'PT403')
})
await test('đổi câu: không lấy câu đang có hoặc bản trùng; ưu tiên câu chưa dùng', async () => {
  assert.deepEqual((await draw([row(LA, [1, 0, 0])], { p_exclude: [bk[0], bk[1]] })).questions.map((q) => q.content), ['a3'])
  assert.deepEqual((await draw([row(LA, [1, 0, 0])], { p_exclude: [bk[6], bk[1], bk[2]] })).questions, [])
  await rpc('save_exam', { p_token: gv, p_data: { title: 'dùng', subject_id, grade: 10, question_ids: [bk[0], bk[1]] } })
  for (let i = 0; i < 8; i++) assert.equal((await draw([row(LA, [1, 0, 0])])).questions[0].content, 'a3')
})
await test('lưu ma trận: đúng quyền, dùng chung được, gộp chủ đề thì ma trận đi theo', async () => {
  const d = { name: 'Giữa kì', subject_id, grade: 10, duration_min: 45, pts_mcq: 0.5, items: [row(LA, [1, 0, 0]), row(null, [0, 1, 0])] }, list = (t) => rpc('list_blueprints', { p_token: t })
  const { id } = await rpc('save_blueprint', { p_token: gv, p_data: d }); assert.equal((await list(gv2)).length, 0)
  await fails(rpc('save_blueprint', { p_token: gv, p_data: { ...d, name: ' ' } }), /tên ma trận/); await fails(rpc('save_blueprint', { p_token: gv, p_data: { ...d, grade: 11 } }), /Dòng 1/)
  await rpc('save_blueprint', { p_token: gv, p_data: { ...d, id, shared: true } })
  const [s] = await list(gv2); assert.equal(s.mine, false); assert.equal(s.owner_id, undefined); assert.deepEqual([s.duration_min, Number(s.pts_mcq), s.items[0].goal], [45, 0.5, 'yc'])
  await fails(rpc('save_blueprint', { p_token: gv2, p_data: { ...d, id } }), /của mình/); await fails(rpc('delete_blueprint', { p_token: gv2, p_id: id }), /của mình/)
  await rpc('add_lessons', { p_token: gv, p_subject: subject_id, p_grade: 10, p_rows: [{ topic: 'Nhan', lesson: 'a' }] })
  let c = await rpc('catalog', { p_token: gv }); const N = c.topics.find((x) => x.name === 'Nhan').id, na = c.lessons.find((x) => x.topic_id === N).id
  await rpc('delete_topic', { p_token: gv, p_id: T, p_move_to: N }); c = await rpc('catalog', { p_token: gv })
  assert.deepEqual(c.lessons.filter((x) => x.topic_id === N).map((x) => [x.name, x.questions]), [['B', 3], ['a', 4]])
  assert.deepEqual((await list(gv))[0].items.map((x) => [x.topic_id, x.lesson_id]), [[N, na], [N, null]])
  await rpc('delete_blueprint', { p_token: gv, p_id: id }); assert.equal((await list(gv)).length, 0)
})

console.log('Làm bài và chấm điểm')
const a1 = await rpc('start_attempt', { p_token: s1, p_code: ex.code.toLowerCase() })
await test('đề gửi cho học sinh không chứa đáp án', () => {
  const t = JSON.stringify(a1); assert.ok(!/"answer"|"explanation"|BIMAT|"ratio"/.test(t))
  assert.deepEqual(a1.questions.map((q) => q.type), ['mcq', 'mcq', 'tf', 'short'])
})
await test('vào lại đúng bài đang làm, giữ câu trả lời đã lưu', async () => {
  await rpc('save_answers', { p_token: s1, p_id: a1.id, p_answers: { [ids[0]]: 1 }, p_blur: 2 })
  const b = await rpc('start_attempt', { p_token: s1, p_code: ex.code })
  assert.equal(b.id, a1.id); assert.deepEqual(b.answers, { [ids[0]]: 1 }); assert.deepEqual(b.questions, a1.questions)
})
await test('chưa nộp thì không xem được đáp án; học sinh khác không xem được bài', async () => {
  await fails(rpc('get_review', { p_token: s1, p_id: a1.id }), /chưa được nộp/)
  await fails(rpc('get_attempt', { p_token: await login('hs2'), p_id: a1.id }), /Không tìm thấy/)
})
await test('làm đúng hết được 10 điểm, "1.50" khớp "1,5"', async () => {
  await rpc('submit_attempt', { p_token: s1, p_id: a1.id, p_answers: solve(a1) })
  const r = await rpc('get_review', { p_token: s1, p_id: a1.id })
  assert.equal(Number(r.score), 10)
  for (const q of r.questions) if (q.type !== 'short') assert.deepEqual(q.given, q.answer)
})
await test('nộp lần hai không đổi kết quả; hết lượt thì không làm lại được', async () => {
  await rpc('submit_attempt', { p_token: s1, p_id: a1.id, p_answers: {} })
  assert.equal(Number(await score(s1, a1.id)), 10)
  await fails(rpc('start_attempt', { p_token: s1, p_code: ex.code }), /hết số lượt/)
})
await test('thang điểm Đúng/Sai 0 - 0,1 - 0,25 - 0,5 - 1', async () => {
  const e = await mkExam({ question_ids: [ids[2]], max_attempts: 9 })
  for (const [k, want] of [[0, 0], [1, 1], [2, 2.5], [3, 5], [4, 10]]) {
    const a = await rpc('start_attempt', { p_token: s1, p_code: e.code })
    await rpc('submit_attempt', { p_token: s1, p_id: a.id, p_answers: solve(a, k) })
    assert.equal(Number(await score(s1, a.id)), want)
  }
})
await test('dữ liệu bài làm bất thường không làm hỏng việc thu bài', async () => {
  const e = await mkExam({ max_attempts: 9 })
  for (const v of [1e99, -1, 'x', [], {}, null, [1, 2, 3, 4], '9'.repeat(5000)]) {
    const a = await rpc('start_attempt', { p_token: s1, p_code: e.code })
    await rpc('submit_attempt', { p_token: s1, p_id: a.id, p_answers: Object.fromEntries(ids.map((i) => [i, v])) })
    assert.equal(Number(await score(s1, a.id)), 0)
  }
})
await test('hết giờ: tự thu bài đã lưu, không nhận đáp án gửi muộn', async () => {
  const s = await login('hs3'), a = await rpc('start_attempt', { p_token: s, p_code: ex.code })
  await rpc('save_answers', { p_token: s, p_id: a.id, p_answers: { [ids[3]]: '1,5' } })
  await db.query(`update app.attempts set deadline = now() - interval '5 minutes' where id = $1`, [a.id])
  await rpc('submit_attempt', { p_token: s, p_id: a.id, p_answers: solve(a) })
  assert.equal(Number(await score(s, a.id)), 2.5) // 0,5/2 điểm
})
await test('giáo viên đóng đề: thu mọi bài đang làm', async () => {
  const e = await mkExam({ show_result: 'review_after_close' }), s = await login('hs4')
  const a = await rpc('start_attempt', { p_token: s, p_code: e.code })
  const done = await login('hs5'), b = await rpc('start_attempt', { p_token: done, p_code: e.code })
  await rpc('submit_attempt', { p_token: done, p_id: b.id, p_answers: {} })
  const early = await rpc('get_review', { p_token: done, p_id: b.id }) // chưa đóng: biết điểm, câu đúng sai; chưa lộ đáp án
  assert.equal(early.full, false); assert.equal(early.questions.length, 4); assert.ok(early.questions.every((q) => q.ratio === 0))
  assert.ok(!/"answer"|"explanation"|BIMAT/.test(JSON.stringify(early)))
  await rpc('set_exam_status', { p_token: gv, p_id: e.id, p_status: 'closed' })
  assert.equal((await rpc('save_answers', { p_token: s, p_id: a.id, p_answers: {} })).submitted, true)
  const late = await rpc('get_review', { p_token: done, p_id: b.id }); assert.equal(late.full, true); assert.ok(late.questions.every((q) => q.answer != null))
  await fails(rpc('start_attempt', { p_token: await login('hs6'), p_code: e.code }), /đã đóng/)
})
await test('giám sát màn hình: đủ số lần rời đi thì tự thu bài, giáo viên mở lại được', async () => {
  const e = await mkExam({ guard: true, max_leaves: 2, show_result: 'review_after_close' }), s = await login('hs8')
  assert.equal((await rpc('exam_info', { p_token: s, p_code: e.code })).guard, true)
  const a = await rpc('start_attempt', { p_token: s, p_code: e.code }); assert.equal(a.max_leaves, 2)
  const save = (n, ans = solve(a)) => rpc('save_answers', { p_token: s, p_id: a.id, p_answers: ans, p_blur: n })
  assert.equal((await save(1)).submitted, false); assert.equal((await save(2)).submitted, true)
  let r = await rpc('get_review', { p_token: s, p_id: a.id }); assert.equal(r.forced, true); assert.equal(Number(r.score), 10)
  await save(2, {}); assert.equal(Number(await score(s, a.id)), 10) // sau khi thu không sửa được
  await fails(rpc('reopen_attempt', { p_token: gv2, p_id: a.id }), /Không tìm thấy/)
  await assert.rejects(rpc('reopen_attempt', { p_token: s, p_id: a.id }), (x) => x.code === 'PT403')
  await rpc('reopen_attempt', { p_token: gv, p_id: a.id })
  const b = await rpc('start_attempt', { p_token: s, p_code: e.code }); assert.equal(b.id, a.id); assert.equal(b.blur_count, 0); assert.deepEqual(b.answers, solve(a))
  await rpc('submit_attempt', { p_token: s, p_id: a.id, p_answers: solve(a), p_blur: 1 })
  r = (await rpc('exam_results', { p_token: gv, p_id: e.id })).rows[0]; assert.equal(r.forced, false); assert.equal(r.blur_count, 1)
  await fails(rpc('reopen_attempt', { p_token: gv, p_id: a.id }), /Chỉ mở lại/)
})
await test('tắt giám sát hoặc đặt 0 lần: chỉ ghi nhận, không thu bài', async () => {
  for (const d of [{ guard: false, max_leaves: 1 }, { guard: true, max_leaves: 0 }]) {
    const e = await mkExam(d), s = await login('hs8'), a = await rpc('start_attempt', { p_token: s, p_code: e.code })
    assert.equal((await rpc('save_answers', { p_token: s, p_id: a.id, p_answers: {}, p_blur: 9 })).submitted, false)
  }
})
await test('nâng cấp: chỉ bật giám sát cho bài kiểm tra chưa ai làm', async () => {
  const fresh = await mkExam({ guard: false }), prac = await mkExam({ kind: 'practice' })
  await db.exec('alter table app.exams drop column guard, drop column max_leaves; alter table app.attempts drop column forced')
  await db.exec(await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8'))
  const g = async (id) => (await rpc('get_exam', { p_token: gv, p_id: id })).guard
  assert.deepEqual([await g(fresh.id), await g(prac.id), await g(ex.id)], [true, false, false])
})
await test('thi trực tiếp: phòng chờ, bắt đầu cùng lúc, xếp hạng, thu bài khi hết giờ', async () => {
  const mk = async (d = {}) => (await rpc('save_exam', { p_token: gv, p_data: { title: 'Truc tiep', subject_id, question_ids: ids, class_ids: [classId], duration_min: 10, show_result: 'review', ...d } })).id
  const id = await mk(), code = (await rpc('get_exam', { p_token: gv, p_id: id })).code
  const st = async (r) => rpc('room_state', { p_token: gv, p_room: r }), status = async () => (await rpc('get_exam', { p_token: gv, p_id: id })).status
  const [a, b, c] = [await login('hs3'), await login('hs4'), await login('hs5')], join = (tk) => rpc('join_room', { p_token: tk, p_code: code }), begin = (tk) => rpc('start_attempt', { p_token: tk, p_code: code })
  await fails(rpc('open_room', { p_token: gv2, p_exam: id }), /Không tìm thấy/); await assert.rejects(rpc('open_room', { p_token: a, p_exam: id }), (e) => e.code === 'PT403'); await fails(rpc('open_room', { p_token: gv, p_exam: await mk({ question_ids: [] }) }), /chưa có câu hỏi/)
  // Đóng phòng khi chưa bắt đầu: đề trở lại bản nháp
  const r0 = (await rpc('open_room', { p_token: gv, p_exam: id })).id; assert.equal((await rpc('open_room', { p_token: gv, p_exam: id })).id, r0); await rpc('end_room', { p_token: gv, p_room: r0 }); assert.equal(await status(), 'draft'); await fails(st(r0), /đã được đóng/)
  const r = (await rpc('open_room', { p_token: gv, p_exam: id })).id; await fails(rpc('start_room', { p_token: gv, p_room: r }), /Chưa có học sinh/); await fails(rpc('room_state', { p_token: gv2, p_room: r }), /Không tìm thấy/)
  assert.deepEqual(await join(a), { state: 'lobby', count: 1 }); assert.deepEqual(await join(b), { state: 'lobby', count: 2 }); await join(a)
  await fails(begin(a), /chờ thầy cô/); assert.deepEqual((await rpc('exam_info', { p_token: a, p_code: code })).room, { state: 'lobby', done: false })
  let s = await st(r); assert.deepEqual(s.members.map((m) => [m.name, m.online, m.attempt]), [['hs3', true, null], ['hs4', true, null]]); assert.ok(s.absent.includes('hs5') && !s.absent.includes('hs3'))
  await rpc('start_room', { p_token: gv, p_room: r }); await rpc('start_room', { p_token: gv, p_room: r }); assert.equal((await join(a)).state, 'run')
  const pa = await begin(a), pb = await begin(b), pc = await begin(c) // hs5 vào muộn, không qua phòng chờ
  s = await st(r); for (const p of [pa, pb, pc]) assert.ok(+new Date(p.deadline) <= +new Date(s.ends_at)); assert.equal(s.members.length, 3); assert.equal((await begin(a)).id, pa.id)
  await rpc('submit_attempt', { p_token: a, p_id: pa.id, p_answers: solve(pa, 2) }); await rpc('submit_attempt', { p_token: b, p_id: pb.id, p_answers: solve(pb) }); await rpc('save_answers', { p_token: c, p_id: pc.id, p_answers: solve(pc, 0) })
  s = await st(r); const by = (n) => s.members.find((m) => m.name === n); assert.equal(s.state, 'run'); assert.equal(by('hs4').score, 10); assert.ok(by('hs3').score < 10 && by('hs3').submitted_at); assert.deepEqual([by('hs5').score, by('hs5').answered], [null, 4])
  await fails(begin(a), /hết số lượt/); await fails(join(a), /hết số lượt/); assert.equal((await rpc('exam_info', { p_token: a, p_code: code })).room.done, true)
  // Hết giờ: lần hỏi kế tiếp của giáo viên thu nốt bài và công bố, đề đóng lại
  await db.query(`update app.attempts set deadline = now() - interval '8 seconds' where room_id = ${r} and submitted_at is null`); await db.query(`update app.rooms set ends_at = now() - interval '8 seconds' where id = ${r}`); s = await st(r); assert.equal(s.state, 'done'); assert.ok(by('hs5').submitted_at && by('hs5').score > 0); assert.equal(await status(), 'closed'); assert.equal((await st(r)).members.length, 3)
  // Đề đang mở sẵn để tự làm: phòng kết thúc thì vẫn mở; đóng đề thì phòng kết thúc theo; đang có người làm thì không mở phòng được
  const o = await mkExam({ max_attempts: 3 }), go = (tk) => rpc('start_attempt', { p_token: tk, p_code: o.code }), pre = await go(a); await fails(rpc('open_room', { p_token: gv, p_exam: o.id }), /Đang có học sinh làm/); await rpc('submit_attempt', { p_token: a, p_id: pre.id, p_answers: {} })
  const run = async () => { const x = (await rpc('open_room', { p_token: gv, p_exam: o.id })).id; await rpc('join_room', { p_token: a, p_code: o.code }); await rpc('start_room', { p_token: gv, p_room: x }); return x }
  const r2 = await run(), p2 = await go(a); await rpc('submit_attempt', { p_token: a, p_id: p2.id, p_answers: {} }); await fails(go(a), /đã nộp bài trong lượt/); await rpc('end_room', { p_token: gv, p_room: r2 }); assert.equal((await rpc('get_exam', { p_token: gv, p_id: o.id })).status, 'open'); assert.equal((await st(r2)).members[0].attempt, p2.id)
  const r3 = await run(), p3 = await go(a); await rpc('set_exam_status', { p_token: gv, p_id: o.id, p_status: 'closed' }); s = await st(r3); assert.equal(s.state, 'done'); assert.ok(s.members[0].submitted_at); assert.equal(s.members[0].attempt, p3.id); assert.equal((await rpc('get_exam', { p_token: gv, p_id: o.id })).rooms.length, 2)
  await rpc('delete_exam', { p_token: gv, p_id: id }); await rpc('delete_exam', { p_token: gv, p_id: o.id })
})
await test('thi trực tiếp: ra khỏi phòng thì phải xin, giáo viên cho phép mới vào làm lại', async () => {
  const e = await mkExam({ guard: true, max_leaves: 2, show_result: 'review' }), [a, b, c] = [await login('hs3'), await login('hs4'), await login('hs5')]
  const r = (await rpc('open_room', { p_token: gv, p_exam: e.id })).id; for (const t of [a, b, c]) await rpc('join_room', { p_token: t, p_code: e.code }); await rpc('start_room', { p_token: gv, p_room: r })
  const begin = (t) => rpc('start_attempt', { p_token: t, p_code: e.code }), enter = (t, p, k, x = {}) => rpc('enter_attempt', { p_token: t, p_id: p.id, p_key: k, ...x }), askBack = (t, p, w) => rpc('ask_return', { p_token: t, p_id: p.id, p_why: w }), reply = (ok, x, t = gv) => rpc('answer_return', { p_token: t, p_room: r, p_ok: ok, p_ids: x })
  const mem = async (n) => (await rpc('room_state', { p_token: gv, p_room: r })).members.find((m) => m.name === n)
  const pa = await begin(a), pb = await begin(b); await begin(c); assert.equal(pa.room, true); assert.equal((await enter(a, pa, 'trang-so-1')).questions.length, pa.questions.length); assert.deepEqual(await enter(a, pa, 'trang-so-1', { p_full: false }), { submitted: false })
  await rpc('save_answers', { p_token: a, p_id: pa.id, p_answers: solve(pa, 1) })
  // Mở lại bằng trang khác: không đường nào lấy được đề khi chưa được phép
  const o = await enter(a, pa, 'trang-so-2', { p_blur: 1 }); assert.equal(o.out, true); assert.equal(o.asked, false); assert.ok(!('questions' in o)); assert.equal((await begin(a)).questions, null); assert.equal((await rpc('get_attempt', { p_token: a, p_id: pa.id })).questions, null); assert.equal((await enter(a, pa, 'trang-so-1')).out, true)
  let m = await mem('hs3'); assert.deepEqual([m.out, m.ask, m.blur], [true, null, 1]); assert.equal((await reply(true, null)).count, 0)
  await fails(enter(b, pa, 'trang-so-9'), /Không tìm thấy/); await fails(askBack(b, pa, 'x'), /Không tìm thấy/)
  await askBack(a, pa, 'Mất mạng'); m = await mem('hs3'); assert.equal(m.why, 'Mất mạng'); assert.ok(m.ask); assert.equal((await enter(a, pa, 'trang-so-2')).asked, true)
  await fails(reply(true, null, gv2), /Không tìm thấy/); await assert.rejects(reply(true, null, a), (x) => x.code === 'PT403')
  await reply(false, [pa.id]); let q = await enter(a, pa, 'trang-so-2'); assert.deepEqual([q.out, q.asked, q.denied], [true, false, true])
  await askBack(a, pa, 'Mất điện'); assert.equal((await reply(true, [pa.id])).count, 1); q = await enter(a, pa, 'trang-so-2', { p_blur: 1 }); assert.equal(q.questions.length, pa.questions.length); assert.deepEqual(q.answers, solve(pa, 1)); assert.deepEqual([q.back, q.blur_count], [1, 0]); assert.equal(q.deadline, pa.deadline); assert.equal((await enter(a, pa, 'trang-so-3')).out, true)
  // Bị thu do rời màn hình: chưa lộ câu đúng sai, xin được thì làm tiếp; tự nộp thì không xin được
  await enter(b, pb, 'trang-hs4-1'); assert.equal((await rpc('save_answers', { p_token: b, p_id: pb.id, p_answers: solve(pb, 1), p_blur: 2 })).submitted, true)
  let v = await rpc('get_review', { p_token: b, p_id: pb.id }); assert.deepEqual([v.hold, v.score, v.questions, v.full], [true, null, null, false]); assert.equal((await rpc('exam_info', { p_token: b, p_code: e.code })).back, pb.id); assert.ok((await rpc('get_review', { p_token: gv, p_id: pb.id })).questions)
  assert.equal((await enter(b, pb, 'trang-hs4-2')).forced, true); await askBack(b, pb, 'Máy treo'); await askBack(a, pa, 'Mất mạng'); assert.equal((await reply(true, null)).count, 2); m = await mem('hs4'); assert.deepEqual([m.submitted_at, m.score, m.forced, m.back], [null, null, false, 1])
  q = await enter(b, pb, 'trang-hs4-2'); assert.deepEqual(q.answers, solve(pb, 1)); await rpc('submit_attempt', { p_token: b, p_id: pb.id, p_answers: solve(pb) }); await fails(askBack(b, pb, 'x'), /đã nộp bài/); assert.equal((await reply(true, [pb.id])).count, 0); assert.equal((await enter(b, pb, 'trang-hs4-3')).submitted, true); assert.equal(Number((await rpc('get_review', { p_token: b, p_id: pb.id })).score), 10)
  // Mất kết nối; hết giờ khi đang ở ngoài; lượt thi xong thì không cho vào nữa
  await enter(a, pa, 'trang-so-3'); await db.query(`update app.room_members set seen_at = now() - interval '30 seconds' where room_id = ${r}`); assert.equal((await mem('hs3')).lost, true); await enter(a, pa, 'trang-so-3', { p_full: false }); assert.equal((await mem('hs3')).lost, false)
  await enter(a, pa, 'trang-so-4'); await askBack(a, pa, ''); await rpc('end_room', { p_token: gv, p_room: r }); m = await mem('hs3'); assert.ok(m.submitted_at && m.score > 0); await fails(reply(true, null), /đã kết thúc/); await fails(askBack(a, pa, ''), /đã kết thúc/); assert.equal((await enter(a, pa, 'trang-so-4')).submitted, true); await rpc('delete_exam', { p_token: gv, p_id: e.id })
})
await test('thi trực tiếp: bù giờ khi cho vào lại, chờ các em được bù làm xong mới công bố', async () => {
  const e = await mkExam({ guard: true, max_leaves: 2 }), tk = {}; for (const n of ['hs3', 'hs4', 'hs5', 'hs6']) tk[n] = await login(n)
  const r = (await rpc('open_room', { p_token: gv, p_exam: e.id })).id, P = {}; for (const n in tk) await rpc('join_room', { p_token: tk[n], p_code: e.code }); await rpc('start_room', { p_token: gv, p_room: r })
  const enter = (n, k) => rpc('enter_attempt', { p_token: tk[n], p_id: P[n].id, p_key: 'trang-' + n + k }), askB = (n) => rpc('ask_return', { p_token: tk[n], p_id: P[n].id, p_why: 'Mất điện' }), st = () => rpc('room_state', { p_token: gv, p_room: r }), mem = async (n) => (await st()).members.find((m) => m.name === n)
  const reply = (ok, n, b) => rpc('answer_return', { p_token: gv, p_room: r, p_ok: ok, p_ids: n && [P[n].id], p_bonus: b }), secs = (x, y) => Math.round((+new Date(x) - +new Date(y)) / 1000), past = (sql) => db.query(sql)
  for (const n in tk) { P[n] = await rpc('start_attempt', { p_token: tk[n], p_code: e.code }); await enter(n, 1) }
  // Mất điện 120 giây: tính từ tín hiệu cuối cùng của trang cũ
  await past(`update app.attempts set started_at = now() - interval '5 minutes' where room_id = ${r}`); await past(`update app.room_members set seen_at = now() - interval '120 seconds' where room_id = ${r}`)
  for (const n of ['hs3', 'hs4', 'hs5']) { assert.equal((await enter(n, 2)).out, true); await askB(n) }
  let m = await mem('hs3'); assert.ok(m.away >= 119 && m.away <= 123, 'away ' + m.away); await fails(reply(true, 'hs3', 999), /không hợp lệ/)
  await reply(true, 'hs3', -1); m = await mem('hs3'); assert.ok(m.bonus >= 119 && m.bonus <= 124, 'bù ' + m.bonus); assert.equal(secs(m.deadline, P.hs3.deadline), m.bonus); assert.equal((await enter('hs3', 2)).deadline.slice(0, 19), m.deadline.slice(0, 19))
  await reply(true, 'hs4', 5); assert.equal((await mem('hs4')).bonus, 300); await enter('hs4', 2)
  // Hết giờ chung: hs6 bị thu, hs3 và hs4 làm tiếp, hs5 còn đang xin nên cả phòng chờ
  const jump = () => past(`update app.attempts set deadline = deadline - x.d from (select ends_at - now() + interval '10 seconds' d from app.rooms where id = ${r}) x where room_id = ${r}`); await jump(); await past(`update app.rooms set ends_at = now() - interval '10 seconds' where id = ${r}`)
  let s = await st(); assert.equal(s.state, 'run'); assert.ok((await mem('hs6')).submitted_at); for (const n of ['hs3', 'hs4', 'hs5']) assert.equal((await mem(n)).submitted_at, null)
  await rpc('exam_results', { p_token: gv, p_id: e.id }); await rpc('student_home', { p_token: tk.hs5 }); assert.equal((await enter('hs5', 2)).asked, true); await fails(reply(true, 'hs5', 0), /chọn bù giờ/)
  for (const n of ['hs3', 'hs4']) await rpc('submit_attempt', { p_token: tk[n], p_id: P[n].id, p_answers: solve(P[n]) }); assert.equal((await st()).state, 'run'); assert.equal(Number((await mem('hs4')).score), 10)
  await reply(true, 'hs5', -1); assert.ok(+new Date((await mem('hs5')).deadline) > Date.now()); assert.ok((await enter('hs5', 2)).questions.length); assert.equal((await rpc('save_answers', { p_token: tk.hs5, p_id: P.hs5.id, p_answers: solve(P.hs5) })).submitted, false); assert.equal((await st()).state, 'run')
  await rpc('submit_attempt', { p_token: tk.hs5, p_id: P.hs5.id, p_answers: solve(P.hs5) }); s = await st(); assert.equal(s.state, 'done'); assert.equal(Number(s.members.find((x) => x.name === 'hs5').score), 10)
  // Từ chối sau khi hết giờ: thu bài rồi công bố. Không bù quá giờ đóng đề
  const e2 = await mkExam({ closes_at: new Date(Date.now() + 20 * 60e3).toISOString(), duration_min: 15 }), r2 = (await rpc('open_room', { p_token: gv, p_exam: e2.id })).id; for (const n of ['hs3', 'hs4']) await rpc('join_room', { p_token: tk[n], p_code: e2.code }); await rpc('start_room', { p_token: gv, p_room: r2 }); const back = (ok, id, b) => rpc('answer_return', { p_token: gv, p_room: r2, p_ok: ok, p_ids: [id], p_bonus: b })
  for (const n of ['hs3', 'hs4']) { P[n] = await rpc('start_attempt', { p_token: tk[n], p_code: e2.code }); await enter(n, 5); await enter(n, 6); await askB(n) }
  await back(true, P.hs3.id, 60); const q = await enter('hs3', 6); assert.ok(Math.abs(+new Date(q.deadline) - Date.now() - 20 * 60e3) < 5000); await rpc('submit_attempt', { p_token: tk.hs3, p_id: q.id, p_answers: {} })
  await past(`update app.rooms set ends_at = now() - interval '9 seconds' where id = ${r2}`); await past(`update app.attempts set deadline = now() - interval '9 seconds' where id = '${P.hs4.id}'`); const s2 = () => rpc('room_state', { p_token: gv, p_room: r2 }); assert.equal((await s2()).state, 'run'); await back(false, P.hs4.id, 0); s = await s2(); assert.equal(s.state, 'done'); assert.ok(s.members.every((x) => x.submitted_at))
  for (const x of [e, e2]) await rpc('delete_exam', { p_token: gv, p_id: x.id })
})
await test('quản trị viên chỉ đưa vào đề câu của mình và câu giáo viên đã chia sẻ', async () => {
  const T = 'Dong y', mk = async (tk, c) => (await rpc('save_questions', { p_token: tk, p_rows: [{ ...Q[0], grade: 10, topic: T, topic_id: null, lesson_id: null, content: c, shared: false }] })).ids[0], g = await mk(gv, 'dongy gv'), ad = await mk(admin, 'dongy ad')
  const save = (tk, ids, id) => rpc('save_exam', { p_token: tk, p_data: { id, title: 'Dong y', subject_id, grade: 10, question_ids: ids } }), see = async (f) => (await rpc('list_questions', { p_token: admin, p_filter: { grade: 10, search: 'dongy', ...f } })).total, pool = async () => (await rpc('question_pool', { p_token: admin, p_subject: subject_id, p_grade: 10 })).reduce((n, x) => n + Number(x.n), 0)
  assert.equal(await see({}), 2); assert.equal(await see({ usable: true }), 1); assert.equal(await pool(), 1); await fails(save(admin, [ad, g]), /chưa được giáo viên/); const mine = await save(admin, [ad])
  const tg = await save(gv, [g]); await save(admin, [g], tg.id); await fails(rpc('duplicate_exam', { p_token: admin, p_id: tg.id }), /không nhân bản được/); await rpc('delete_exam', { p_token: gv, p_id: (await rpc('duplicate_exam', { p_token: gv, p_id: tg.id })).id })
  await rpc('share_questions', { p_token: admin, p_ids: [g], p_shared: true }); await fails(save(admin, [ad, g], mine.id), /chưa được giáo viên/); await rpc('answer_share', { p_token: gv, p_ok: true })
  assert.equal(await see({ usable: true }), 2); assert.equal(await pool(), 2); await save(admin, [ad, g], mine.id); const c = await rpc('duplicate_exam', { p_token: admin, p_id: tg.id })
  await rpc('share_questions', { p_token: gv, p_ids: [g], p_shared: false }); await save(admin, [ad, g], mine.id) // đã đưa vào đề từ lúc được đồng ý thì đề vẫn giữ
  for (const x of [mine, tg, c]) await rpc('delete_exam', { p_token: admin, p_id: x.id }); await rpc('delete_questions', { p_token: admin, p_ids: [g, ad] })
})
await test('chế độ "không công bố điểm" không lộ điểm', async () => {
  const e = await mkExam({ show_result: 'none' }), s = await login('hs7'), a = await rpc('start_attempt', { p_token: s, p_code: e.code })
  await rpc('submit_attempt', { p_token: s, p_id: a.id, p_answers: solve(a) })
  const r = await rpc('get_review', { p_token: s, p_id: a.id })
  assert.equal(r.score, null); assert.equal(r.questions, null)
  assert.equal((await rpc('student_home', { p_token: s })).attempts[0].score, null)
})
await test('sửa đáp án rồi chấm lại; khóa thay đổi cấu trúc', async () => {
  await fails(rpc('save_questions', { p_token: gv, p_rows: [{ ...Q[0], id: ids[0], options: ['a', 'b'], answer: 0 }] }), /không đổi được/)
  await rpc('save_questions', { p_token: gv, p_rows: [{ ...Q[3], id: ids[3], answer: ['2'] }] })
  await rpc('regrade_exam', { p_token: gv, p_id: ex.id })
  assert.equal(Number(await score(s1, a1.id)), 7.5)
  await rpc('save_questions', { p_token: gv, p_rows: [{ ...Q[3], id: ids[3] }] })
  await fails(rpc('save_exam', { p_token: gv, p_data: { ...ex, question_ids: [ids[0]] } }), /không thay đổi được danh sách/)
})

} else {
console.log('200 học sinh cùng lúc')
await test('cùng đăng nhập, vào thi, lưu bài, nộp bài - không mất bài nào', async () => {
  const e = await mkExam(), lat = []
  const timed = async (f) => { const t = performance.now(); const r = await f(); lat.push(performance.now() - t); return r }
  const t0 = performance.now()
  const toks = await Promise.all(names.map((u) => login(u)))
  const at = await Promise.all(toks.flatMap((t) => [0, 1].map(() => rpc('start_attempt', { p_token: t, p_code: e.code })))) // bấm đúp
  const mine = at.filter((_, i) => i % 2 === 0)
  mine.forEach((a, i) => assert.equal(a.id, at[i * 2 + 1].id))
  for (let k = 0; k < 3; k++) await Promise.all(mine.map((a, i) => rpc('save_answers', { p_token: toks[i], p_id: a.id, p_answers: solve(a, k) })))
  await Promise.all(mine.map((a, i) => rpc('submit_attempt', { p_token: toks[i], p_id: a.id, p_answers: solve(a, i % 5) })))
  const secs = (performance.now() - t0) / 1000
  const r = await timed(() => rpc('exam_results', { p_token: gv, p_id: e.id }))
  assert.equal(r.rows.length, 200); assert.ok(r.rows.every((x) => x.submitted_at && x.score !== null)); assert.equal(r.absent.length, 0)
  const want = [5, 5.5, 6.25, 7.5, 10]
  for (const x of r.rows) assert.equal(Number(x.score), want[(Number(x.username.slice(2)) - 1) % 5])
  console.log(`    1.400 yêu cầu trong ${secs.toFixed(1)}s; tải bảng điểm ${lat[0].toFixed(0)}ms`)
  const st = await rpc('exam_stats', { p_token: gv, p_id: e.id }); assert.equal(st.length, 4); assert.equal(Number(st[0].avg), 1)
})
}
console.log(`Đạt ${n} kiểm thử.`)
await db.close()
