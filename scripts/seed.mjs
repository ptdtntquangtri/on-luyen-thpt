// Dữ liệu mẫu cho bản chạy thử
const mcq = (topic, level, content, options, answer, explanation = '') => ({ type: 'mcq', topic, level, content, options, answer, explanation })
const tf = (topic, level, content, options, answer, explanation = '') => ({ type: 'tf', topic, level, content, options, answer, explanation })
const short = (topic, level, content, answer, explanation = '') => ({ type: 'short', topic, level, content, options: [], answer, explanation })

const toan = [
  mcq('Đạo hàm và khảo sát hàm số', 1, 'Cho hàm số $y = x^3 - 3x + 2$. Hàm số đồng biến trên khoảng nào dưới đây?',
    ['$(-1; 1)$', '$(1; +\\infty)$', '$(-2; 0)$', '$(0; 2)$'], 1, "Ta có $y' = 3x^2 - 3 > 0 \\Leftrightarrow x < -1$ hoặc $x > 1$. Vậy hàm số đồng biến trên $(1; +\\infty)$."),
  mcq('Nguyên hàm - Tích phân', 1, 'Họ nguyên hàm của hàm số $f(x) = 2x + \\cos x$ là',
    ['$x^2 + \\sin x + C$', '$x^2 - \\sin x + C$', '$2 - \\sin x + C$', '$2x^2 + \\sin x + C$'], 0, '$\\int (2x + \\cos x)\\,dx = x^2 + \\sin x + C$.'),
  mcq('Mũ - Lôgarit', 1, 'Nghiệm của phương trình $\\log_2 (x - 1) = 3$ là', ['$x = 7$', '$x = 8$', '$x = 9$', '$x = 10$'], 2,
    '$\\log_2(x-1) = 3 \\Leftrightarrow x - 1 = 2^3 = 8 \\Leftrightarrow x = 9$.'),
  mcq('Hình học Oxyz', 1, 'Trong không gian $Oxyz$, cho mặt phẳng $(P): 2x - y + 2z - 3 = 0$. Vectơ nào dưới đây là một vectơ pháp tuyến của $(P)$?',
    ['$\\vec{n} = (2; 1; 2)$', '$\\vec{n} = (2; -1; 2)$', '$\\vec{n} = (2; -1; -3)$', '$\\vec{n} = (-1; 2; -3)$'], 1, 'Hệ số của $x, y, z$ lần lượt là $2; -1; 2$.'),
  mcq('Xác suất', 2, 'Gieo đồng thời hai con xúc xắc cân đối. Xác suất để tổng số chấm bằng 7 là',
    ['$\\dfrac{1}{12}$', '$\\dfrac{1}{9}$', '$\\dfrac{1}{6}$', '$\\dfrac{5}{36}$'], 2, 'Có 6 kết quả thuận lợi trên 36 kết quả, nên $P = \\dfrac{6}{36} = \\dfrac{1}{6}$.'),
  mcq('Cấp số', 2, 'Cho cấp số cộng $(u_n)$ có $u_1 = 3$ và công sai $d = 4$. Giá trị của $u_{10}$ bằng', ['$36$', '$39$', '$40$', '$43$'], 1,
    '$u_{10} = u_1 + 9d = 3 + 36 = 39$.'),
  tf('Đạo hàm và khảo sát hàm số', 2, 'Cho hàm số $y = \\dfrac{2x + 1}{x - 1}$ có đồ thị $(C)$. Xét tính đúng sai của các khẳng định sau:',
    ['Tập xác định của hàm số là $\\mathbb{R} \\setminus \\{1\\}$.', 'Đồ thị $(C)$ có tiệm cận ngang là đường thẳng $y = 2$.',
      'Hàm số đồng biến trên từng khoảng xác định.', 'Đồ thị $(C)$ cắt trục tung tại điểm có tung độ bằng $-1$.'], [true, true, false, true],
    "$y' = \\dfrac{-3}{(x-1)^2} < 0$ nên hàm số nghịch biến trên từng khoảng xác định. Tại $x = 0$ thì $y = -1$."),
  tf('Xác suất', 3, 'Một lớp có 40 học sinh, trong đó 25 em thích Toán, 20 em thích Vật lí và 10 em thích cả hai môn. Chọn ngẫu nhiên một học sinh.',
    ['Xác suất chọn được em thích Toán là $\\dfrac{5}{8}$.', 'Xác suất chọn được em thích ít nhất một môn là $\\dfrac{7}{8}$.',
      'Xác suất chọn được em không thích môn nào là $\\dfrac{1}{4}$.', 'Biết em được chọn thích Toán, xác suất em đó thích Vật lí là $\\dfrac{2}{5}$.'], [true, true, false, true],
    'Số em thích ít nhất một môn: $25 + 20 - 10 = 35$. Số em không thích môn nào: $5$, xác suất $\\dfrac{1}{8}$. Xác suất có điều kiện: $\\dfrac{10}{25} = \\dfrac{2}{5}$.'),
  short('Ứng dụng đạo hàm', 3, 'Một chất điểm chuyển động theo quy luật $s(t) = -t^3 + 6t^2$ ($t$ tính bằng giây, $s$ tính bằng mét). Vận tốc lớn nhất của chất điểm bằng bao nhiêu m/s?', ['12'],
    '$v(t) = -3t^2 + 12t$ đạt giá trị lớn nhất tại $t = 2$, khi đó $v(2) = 12$ m/s.'),
  short('Nguyên hàm - Tích phân', 2, 'Tính diện tích hình phẳng giới hạn bởi đường thẳng $y = x$, trục hoành và hai đường thẳng $x = 0$, $x = 3$ (viết kết quả dưới dạng số thập phân).', ['4,5'],
    '$S = \\int_0^3 x\\,dx = \\dfrac{9}{2} = 4{,}5$.'),
]
const tin = [
  mcq('Mạng máy tính', 1, 'Thiết bị nào dùng để kết nối các mạng khác nhau và định tuyến gói tin?', ['Hub', 'Switch', 'Router', 'Repeater'], 2, 'Router định tuyến gói tin giữa các mạng.'),
  mcq('HTML và CSS', 1, 'Thẻ HTML nào dùng để tạo một siêu liên kết?', ['<link>', '<a>', '<href>', '<url>'], 1, 'Thẻ <a> kèm thuộc tính href tạo siêu liên kết.'),
  tf('Trí tuệ nhân tạo', 2, 'Các khẳng định sau về trí tuệ nhân tạo (AI) đúng hay sai?',
    ['Học máy là một nhánh của AI.', 'Mọi hệ thống AI đều có ý thức như con người.', 'Chất lượng dữ liệu ảnh hưởng tới kết quả của mô hình học máy.', 'AI tạo sinh có thể đưa ra thông tin sai.'],
    [true, false, true, true]),
]

// Toán 11: nhiều câu theo bài học để thử bốc đề từ ma trận
const DS = 'Dãy số, cấp số cộng và cấp số nhân', LG = 'Hàm số lượng giác'
const four = (right, i, step = 1) => { const o = [right, right + step, right - step, right + 2 * step], k = i % 4; return { options: [...o.slice(4 - k), ...o.slice(0, 4 - k)].map((x) => `$${x}$`), answer: k } }
const pick = (topic, lesson_name, level, content, x) => ({ type: 'mcq', topic, lesson_name, level, content, explanation: '', ...x })
const toan11 = [1, 2, 3, 4, 5].flatMap((i) => [
  pick(DS, 'Cấp số cộng', 1, `Cho cấp số cộng $(u_n)$ có $u_1 = ${i}$ và $u_2 = ${3 * i + 1}$. Công sai của cấp số cộng bằng`, four(2 * i + 1, i)),
  pick(DS, 'Cấp số cộng', 2, `Cho cấp số cộng $(u_n)$ có $u_1 = ${i}$ và công sai $d = 3$. Số hạng $u_{${i + 7}}$ bằng`, four(i + 3 * (i + 6), i, 3)),
  pick(DS, 'Cấp số nhân', 1, `Cho cấp số nhân $(u_n)$ có $u_1 = ${i}$ và $u_2 = ${i * (i + 1)}$. Công bội của cấp số nhân bằng`, four(i + 1, i)),
  pick(LG, 'Giá trị lượng giác', 1, `Giá trị của biểu thức $${i}\\sin\\dfrac{\\pi}{2} + ${i + 2}$ bằng`, four(2 * i + 2, i)),
  { type: 'tf', topic: DS, lesson_name: 'Cấp số cộng', level: 2, content: `Cho cấp số cộng $(u_n)$ có $u_1 = ${i}$ và công sai $d = 2$. Xét tính đúng sai của các khẳng định sau:`,
    options: [`$u_2 = ${i + 2}$.`, `$u_5 = ${i + 10}$.`, 'Dãy số $(u_n)$ là dãy số tăng.', `Tổng ba số hạng đầu bằng $${3 * i + 6}$.`], answer: [true, false, true, true], explanation: '' },
  { type: 'short', topic: DS, lesson_name: 'Cấp số nhân', level: 3, content: `Một tờ giấy dày $${i}$ đơn vị. Sau mỗi lần gấp đôi, độ dày tăng gấp 2 lần. Hỏi sau 4 lần gấp, độ dày là bao nhiêu đơn vị?`, options: [], answer: [String(16 * i)], explanation: '' },
])

export async function seed({ db, rpc }) {
  await db.query(`select app.create_admin('admin', 'admin123', 'Quản trị viên')`)
  const admin = (await rpc('login', { p_username: 'admin', p_password: 'admin123' })).token
  const ho = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi']
  const ten = ['Minh Anh', 'Gia Bảo', 'Ngọc Hà', 'Quang Huy', 'Khánh Linh', 'Đức Long', 'Thảo My', 'Hải Nam', 'Bảo Ngọc', 'Anh Thư']
  await rpc('import_users', { p_token: admin, p_role: 'teacher', p_rows: [{ username: 'giaovien', full_name: 'Cô Thu Trang', password: 'giaovien123' }] })
  await db.query('update app.users set must_change = false')
  await rpc('import_users', { p_token: admin, p_role: 'student', p_rows: Array.from({ length: 24 }, (_, i) => ({
    username: `hs${String(i + 1).padStart(2, '0')}`, full_name: `${ho[i % 8]} ${ten[(i * 3) % 10]}`, password: 'hocsinh123', class: i < 12 ? '12A1' : '12A2' })) })

  const gv = (await rpc('login', { p_username: 'giaovien', p_password: 'giaovien123' })).token
  const cat = await rpc('catalog', { p_token: gv })
  const sid = (n) => cat.subjects.find((s) => s.name === n).id
  const cid = (n) => cat.classes.find((c) => c.name === n).id
  const put = async (rows, s, grade = 12) => (await rpc('save_questions', { p_token: gv, p_rows: rows.map((r) => ({ ...r, subject_id: sid(s), grade, shared: true })) })).ids
  const qToan = await put(toan, 'Toán'), qTin = await put(tin, 'Tin học')

  await put(toan11, 'Toán', 11)
  const c11 = await rpc('catalog', { p_token: gv }), T = (n) => c11.topics.find((t) => t.name === n).id, L = (n) => c11.lessons.find((l) => l.name === n).id
  const zero = [0, 0, 0]
  await rpc('save_blueprint', { p_token: gv, p_data: { name: 'Kiểm tra giữa kì I - Toán 11', subject_id: sid('Toán'), grade: 11, duration_min: 45, pts_mcq: 0.5, pts_tf: 1, pts_short: 2, shared: true, items: [
    { topic_id: T(DS), lesson_id: L('Cấp số cộng'), goal: 'Biết: nhận ra cấp số cộng, công sai.\nHiểu: tính được số hạng tổng quát.', n: { mcq: [2, 2, 0], tf: [0, 1, 0], short: zero } },
    { topic_id: T(DS), lesson_id: L('Cấp số nhân'), goal: 'Biết: nhận ra công bội.\nVận dụng: giải bài toán thực tế.', n: { mcq: [3, 0, 0], tf: zero, short: [0, 0, 2] } },
    { topic_id: T(LG), lesson_id: null, goal: 'Biết: tính giá trị lượng giác của góc đặc biệt.', n: { mcq: [3, 0, 0], tf: zero, short: zero } }] } })

  const mk = async (d) => {
    const { id } = await rpc('save_exam', { p_token: gv, p_data: d })
    await rpc('set_exam_status', { p_token: gv, p_id: id, p_status: 'open' })
    return id
  }
  const exam = await mk({ title: 'Kiểm tra cuối học kỳ I - Toán 12', description: 'Không sử dụng tài liệu. Được dùng máy tính cầm tay.', subject_id: sid('Toán'), grade: 12,
    duration_min: 45, class_ids: [cid('12A1'), cid('12A2')], question_ids: qToan, max_attempts: 1, show_result: 'review_after_close', guard: true, max_leaves: 3, pts_mcq: 0.5, pts_tf: 1, pts_short: 1 })
  await db.query(`update app.exams set code = 'TOAN26' where id = $1`, [exam])
  await mk({ title: 'Luyện tập: Mạng máy tính và Web', kind: 'practice', subject_id: sid('Tin học'), grade: 12, duration_min: 15,
    class_ids: [cid('12A1'), cid('12A2')], question_ids: qTin, max_attempts: 10, show_result: 'review' })

  // Vài bài làm sẵn để trang thống kê có số liệu
  for (let i = 3; i <= 20; i++) {
    const t = (await rpc('login', { p_username: `hs${String(i).padStart(2, '0')}`, p_password: 'hocsinh123' })).token
    const a = await rpc('start_attempt', { p_token: t, p_code: 'TOAN26' })
    const skill = 0.35 + ((i * 7) % 11) / 18
    const answers = {}
    for (const q of a.questions) {
      const src = toan.find((x) => x.content === q.content), good = () => Math.random() < skill
      if (q.type === 'mcq') answers[q.id] = good() ? q.options.indexOf(src.options[src.answer]) : Math.floor(Math.random() * 4)
      else if (q.type === 'tf') answers[q.id] = q.options.map((o) => src.answer[src.options.indexOf(o)] === (good() || Math.random() < 0.3))
      else answers[q.id] = good() ? src.answer[0] : '7'
    }
    if (i > 17) await rpc('save_answers', { p_token: t, p_id: a.id, p_answers: Object.fromEntries(Object.entries(answers).slice(0, i - 13)), p_blur: (i - 18) % 3 })
    else await rpc('submit_attempt', { p_token: t, p_id: a.id, p_answers: answers, p_blur: i % 5 === 0 ? 2 : 0 })
  }
}
