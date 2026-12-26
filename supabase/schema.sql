-- =====================================================================
--  ÔN LUYỆN THPT - Cơ sở dữ liệu (PostgreSQL / Supabase)
--  Cách dùng: Supabase > SQL Editor > dán toàn bộ file này > Run.
--  Chạy lại nhiều lần không mất dữ liệu.
--
--  Nguyên tắc bảo mật
--   * Mọi bảng nằm trong schema "app", KHÔNG mở ra API.
--   * Trình duyệt chỉ gọi được các hàm public.* ở cuối file; mỗi hàm tự kiểm
--     tra phiên đăng nhập và vai trò trước khi làm việc.
--   * Đáp án chỉ được trả về khi giáo viên cho phép xem lại bài.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;

-- ---------------------------------------------------------------- BẢNG
create table if not exists app.classes (
  id         bigint generated always as identity primary key,
  name       text not null unique check (length(name) between 1 and 40),
  grade      int  not null default 12 check (grade between 1 and 12),
  created_at timestamptz not null default now()
);

create table if not exists app.users (
  id            uuid primary key default gen_random_uuid(),
  username      text not null unique check (username ~ '^[a-z0-9._-]{3,40}$'),
  password_hash text not null,
  full_name     text not null check (length(full_name) between 1 and 100),
  role          text not null check (role in ('admin','teacher','student')),
  class_id      bigint references app.classes(id) on delete set null,
  is_active     boolean not null default true,
  must_change   boolean not null default false,
  failed_logins int not null default 0,
  locked_until  timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists users_class_idx on app.users(class_id);

create table if not exists app.sessions (
  token_hash text primary key,
  user_id    uuid not null references app.users(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on app.sessions(user_id);

create table if not exists app.subjects (
  id   bigint generated always as identity primary key,
  name text not null unique check (length(name) between 1 and 60)
);

create table if not exists app.questions (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null references app.users(id),
  subject_id  bigint not null references app.subjects(id),
  grade       int  not null default 12,
  topic       text not null default '', -- bản cũ; nay dùng topic_id (bảng app.topics)
  level       int  not null default 1 check (level between 1 and 3), -- 1 Biết, 2 Hiểu, 3 Vận dụng
  type        text not null check (type in ('mcq','tf','short')),
  content     text not null check (length(content) between 1 and 10000),
  image       text check (image is null or (image like 'data:image/%' and length(image) <= 600000)),
  options     jsonb not null default '[]',
  answer      jsonb not null,
  explanation text not null default '',
  shared      boolean not null default false,
  archived    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists questions_owner_idx on app.questions(owner_id);
create index if not exists questions_filter_idx on app.questions(subject_id, grade, type);

create table if not exists app.exams (
  id                bigint generated always as identity primary key,
  owner_id          uuid not null references app.users(id),
  code              text not null unique,
  title             text not null check (length(title) between 1 and 200),
  description       text not null default '',
  kind              text not null default 'test' check (kind in ('test','practice')),
  subject_id        bigint not null references app.subjects(id),
  grade             int not null default 12,
  duration_min      int not null default 50 check (duration_min between 1 and 300),
  opens_at          timestamptz,
  closes_at         timestamptz,
  status            text not null default 'draft' check (status in ('draft','open','closed')),
  shuffle_questions boolean not null default true,
  shuffle_options   boolean not null default true,
  max_attempts      int not null default 1 check (max_attempts between 1 and 100),
  show_result       text not null default 'review_after_close'
                    check (show_result in ('none','score','review','review_after_close')),
  pts_mcq           numeric not null default 0.25 check (pts_mcq > 0),
  pts_tf            numeric not null default 1    check (pts_tf > 0),
  pts_short         numeric not null default 0.5  check (pts_short > 0),
  created_at        timestamptz not null default now()
);
create index if not exists exams_owner_idx on app.exams(owner_id);

create table if not exists app.exam_classes (
  exam_id  bigint references app.exams(id) on delete cascade,
  class_id bigint references app.classes(id) on delete cascade,
  primary key (exam_id, class_id)
);

create table if not exists app.exam_questions (
  exam_id     bigint references app.exams(id) on delete cascade,
  question_id bigint references app.questions(id),
  position    int not null,
  primary key (exam_id, question_id)
);
create index if not exists exam_questions_q_idx on app.exam_questions(question_id);

create table if not exists app.attempts (
  id           uuid primary key default gen_random_uuid(),
  exam_id      bigint not null references app.exams(id) on delete cascade,
  student_id   uuid   not null references app.users(id) on delete cascade,
  no           int    not null,
  started_at   timestamptz not null default now(),
  deadline     timestamptz not null,
  submitted_at timestamptz,
  layout       jsonb not null,               -- [{q: id câu, o: [thứ tự phương án]}]
  answers      jsonb not null default '{}',  -- {id câu: câu trả lời theo thứ tự hiển thị}
  score        numeric,                      -- thang 10
  detail       jsonb,                        -- {id câu: tỉ lệ điểm đạt 0..1}
  blur_count   int not null default 0,
  saved_at     timestamptz,
  unique (exam_id, student_id, no)
);
create index if not exists attempts_student_idx on app.attempts(student_id);
create index if not exists attempts_open_idx on app.attempts(exam_id) where submitted_at is null;

-- Phòng thủ nhiều lớp: bật RLS, không có policy nào => không ai đọc trực tiếp được.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t);
  end loop;
end $$;

-- Chủ đề của từng môn, từng khối
create table if not exists app.topics (
  id         bigint generated always as identity primary key,
  subject_id bigint not null references app.subjects(id) on delete cascade,
  grade      int  not null check (grade between 1 and 12),
  name       text not null check (length(name) between 1 and 150),
  owner_id   uuid references app.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists topics_name_idx on app.topics(subject_id, grade, lower(name));
alter table app.topics enable row level security;
alter table app.questions add column if not exists topic_id bigint references app.topics(id);
create index if not exists questions_topic_idx on app.questions(topic_id);

-- Bài học trong từng chủ đề. Câu hỏi có thể chỉ xếp chủ đề mà chưa xếp bài.
create table if not exists app.lessons (
  id         bigint generated always as identity primary key,
  topic_id   bigint not null references app.topics(id) on delete cascade,
  name       text not null check (length(name) between 1 and 150),
  owner_id   uuid references app.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists lessons_name_idx on app.lessons(topic_id, lower(name));
alter table app.lessons enable row level security;
alter table app.questions add column if not exists lesson_id bigint references app.lessons(id) on delete set null;
create index if not exists questions_lesson_idx on app.questions(lesson_id);
-- Câu cắt từ đề PDF: cả câu và các phương án nằm trong ảnh. options chỉ là chữ cái A, B, C, D nên không được trộn phương án.
alter table app.questions add column if not exists pic boolean not null default false;

-- Quản trị viên xin chia sẻ câu của giáo viên: 'wait' = chờ giáo viên ra câu trả lời, 'no' = giáo viên không đồng ý
alter table app.questions add column if not exists share_ask text check (share_ask in ('wait','no'));
create index if not exists questions_ask_idx on app.questions(owner_id) where share_ask = 'wait';

-- Ma trận đề. items = [{topic_id, lesson_id (null: cả chủ đề), goal: yêu cầu cần đạt, n: {mcq|tf|short: [Biết, Hiểu, Vận dụng]}}]
create table if not exists app.blueprints (
  id           bigint generated always as identity primary key,
  owner_id     uuid not null references app.users(id) on delete cascade,
  name         text not null check (length(name) between 1 and 200),
  subject_id   bigint not null references app.subjects(id) on delete cascade,
  grade        int not null,
  duration_min int not null default 50 check (duration_min between 1 and 300),
  pts_mcq      numeric not null default 0.25 check (pts_mcq > 0),
  pts_tf       numeric not null default 1    check (pts_tf > 0),
  pts_short    numeric not null default 0.5  check (pts_short > 0),
  items        jsonb not null default '[]',
  shared       boolean not null default false,
  updated_at   timestamptz not null default now()
);
create index if not exists blueprints_owner_idx on app.blueprints(owner_id);
alter table app.blueprints enable row level security;

-- Nâng cấp từ bản cũ: chủ đề gõ tay ở từng câu được chuyển thành danh mục chủ đề
insert into app.topics(subject_id, grade, name)
  select subject_id, grade, min(left(trim(topic), 150)) from app.questions
   where topic_id is null and trim(topic) <> '' group by subject_id, grade, lower(left(trim(topic), 150))
on conflict do nothing;
update app.questions q set topic_id = t.id, topic = '' from app.topics t
 where q.topic_id is null and trim(q.topic) <> '' and t.subject_id = q.subject_id and t.grade = q.grade and lower(t.name) = lower(left(trim(q.topic), 150));

-- Giám sát màn hình làm bài: guard = bật; max_leaves = rời màn hình đến lần thứ mấy thì tự thu bài (0: chỉ ghi nhận)
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'app' and table_name = 'exams' and column_name = 'guard') then
    alter table app.exams add column guard boolean not null default false,
      add column max_leaves int not null default 3 check (max_leaves between 0 and 50);
    -- Bài kiểm tra đã có trước khi nâng cấp: chỉ bật với đề chưa ai làm, không đổi luật giữa chừng
    update app.exams e set guard = true where kind = 'test' and not exists (select 1 from app.attempts where exam_id = e.id);
  end if;
end $$;
alter table app.attempts add column if not exists forced boolean not null default false; -- bị thu do rời màn hình quá số lần

-- Phòng thi trực tiếp trên lớp: lobby = đang chờ cả lớp vào, run = đang làm bài, done = đã công bố kết quả
create table if not exists app.rooms (
  id          bigint generated always as identity primary key,
  exam_id     bigint not null references app.exams(id) on delete cascade,
  state       text not null default 'lobby' check (state in ('lobby','run','done')),
  prev_status text not null,                 -- trạng thái đề trước khi mở phòng, để trả lại khi đóng phòng
  opened_at   timestamptz not null default now(),
  started_at  timestamptz,
  ends_at     timestamptz                    -- giờ kết thúc chung của cả lớp
);
create unique index if not exists rooms_active_idx on app.rooms(exam_id) where state <> 'done';
create index if not exists rooms_exam_idx on app.rooms(exam_id);
alter table app.rooms enable row level security;
create table if not exists app.room_members (
  room_id    bigint references app.rooms(id) on delete cascade,
  student_id uuid   references app.users(id) on delete cascade,
  joined_at  timestamptz not null default now(),
  seen_at    timestamptz not null default now(),
  primary key (room_id, student_id)
);
create index if not exists room_members_student_idx on app.room_members(student_id);
alter table app.room_members enable row level security;
alter table app.attempts add column if not exists room_id bigint references app.rooms(id) on delete set null;
create index if not exists attempts_room_idx on app.attempts(room_id) where room_id is not null;
-- Ra khỏi phòng giữa chừng (mất điện, tắt trang...) thì phải được giáo viên cho phép mới vào làm lại
alter table app.attempts add column if not exists entry text;                            -- khóa của trang đang mở bài; trống: ai vào trước thì nhận
alter table app.attempts add column if not exists out_at timestamptz;                    -- đang ở ngoài phòng từ lúc nào
alter table app.attempts add column if not exists ask_at timestamptz;                    -- đã xin vào lại lúc nào
alter table app.attempts add column if not exists ask_why text check (length(ask_why) <= 100);
alter table app.attempts add column if not exists ask_no boolean not null default false; -- giáo viên vừa từ chối
alter table app.attempts add column if not exists back_count int not null default 0;     -- số lần đã được cho vào lại
alter table app.attempts add column if not exists bonus_secs int not null default 0;     -- tổng số giây được bù khi vào lại

insert into app.subjects(name) values
  ('Toán'),('Ngữ văn'),('Tiếng Anh'),('Vật lí'),('Hóa học'),('Sinh học'),
  ('Lịch sử'),('Địa lí'),('Giáo dục kinh tế và pháp luật'),('Tin học'),('Công nghệ')
on conflict do nothing;

-- ------------------------------------------------------- HÀM NỘI BỘ
create or replace function app.hash_token(t text) returns text language sql immutable as
$$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

create or replace function app.fail(msg text) returns void language plpgsql as
$$ begin raise exception '%', msg using errcode = 'P0001'; end $$;

-- Xác thực phiên + vai trò
create or replace function app.auth(p_token text, variadic roles text[]) returns app.users
language plpgsql stable set search_path = app, extensions, pg_temp as $$
declare u app.users;
begin
  select us.* into u from sessions s join users us on us.id = s.user_id
   where s.token_hash = hash_token(coalesce(p_token,'')) and s.expires_at > now() and us.is_active;
  if u.id is null then
    raise exception 'Phiên đăng nhập đã hết hạn hoặc tài khoản đã đăng nhập ở thiết bị khác.' using errcode = 'PT401';
  end if;
  if not (u.role = any(roles)) then
    raise exception 'Bạn không có quyền thực hiện thao tác này.' using errcode = 'PT403';
  end if;
  return u;
end $$;

create or replace function app.check_password(p text) returns void language plpgsql as $$
begin
  if p is null or length(p) < 6 or length(p) > 72 then
    raise exception 'Mật khẩu phải có từ 6 đến 72 ký tự.';
  end if;
end $$;

create or replace function app.hash_password(p text) returns text
language sql set search_path = app, extensions, pg_temp as
$$ select crypt(p, gen_salt('bf', 8)) $$;

-- Chạy trong SQL Editor để tạo (hoặc đặt lại) tài khoản quản trị
create or replace function app.create_admin(p_username text, p_password text, p_name text default 'Quản trị viên')
returns text language plpgsql set search_path = app, extensions, pg_temp as $$
begin
  perform check_password(p_password);
  insert into users(username, password_hash, full_name, role)
  values (lower(trim(p_username)), hash_password(p_password), p_name, 'admin')
  on conflict (username) do update
    set password_hash = excluded.password_hash, role = 'admin', is_active = true, locked_until = null, failed_logins = 0;
  return 'Đã tạo tài khoản quản trị: ' || lower(trim(p_username));
end $$;

create or replace function app.new_code() returns text
language plpgsql set search_path = app, extensions, pg_temp as $$
declare c text; abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; -- 32 ký tự, bỏ I O 0 1 dễ nhầm
begin
  loop
    b := gen_random_bytes(6);
    select string_agg(substr(abc, get_byte(b, i) % 32 + 1, 1), '') into c from generate_series(0,5) i;
    exit when not exists (select 1 from exams where code = c);
  end loop;
  return c;
end $$;

-- Chuẩn hoá câu trả lời ngắn: "1,50" = "1.5" = " 1.5 "
create or replace function app.norm_short(t text) returns text language plpgsql immutable as $$
declare s text := regexp_replace(replace(replace(lower(coalesce(t,'')), ',', '.'), '−', '-'), '\s', '', 'g');
begin
  if length(s) <= 40 and s ~ '^[+-]?(\d+\.?\d*|\.\d+)$' then
    return trim_scale(s::numeric)::text;
  end if;
  return s;
end $$;

-- Tỉ lệ điểm đạt của một câu (0..1). perm: thứ tự phương án đã hiển thị cho học sinh.
create or replace function app.ratio(q app.questions, perm jsonb, given jsonb) returns numeric
language plpgsql immutable set search_path = app, pg_temp as $$
declare i int; ok int := 0; v jsonb;
begin
  if given is null or given = 'null'::jsonb then return 0; end if;
  if q.type = 'mcq' then
    if given::text !~ '^\d$' then return 0; end if; -- dữ liệu lạ không được làm hỏng việc chấm cả lớp
    v := perm -> given::text::int;
    return case when v = q.answer then 1 else 0 end;
  elsif q.type = 'tf' then
    if jsonb_typeof(given) <> 'array' then return 0; end if;
    for i in 0..3 loop
      if given -> i = q.answer -> ((perm ->> i)::int) then ok := ok + 1; end if;
    end loop;
    -- Thang điểm Đúng/Sai của Bộ GD&ĐT: đúng 1, 2, 3, 4 ý được 10%, 25%, 50%, 100%
    return (array[0, 0.1, 0.25, 0.5, 1])[ok + 1];
  else
    if jsonb_typeof(given) not in ('string','number') then return 0; end if;
    if norm_short(given #>> '{}') = '' then return 0; end if;
    return case when exists (select 1 from jsonb_array_elements_text(q.answer) a
                              where norm_short(a) = norm_short(given #>> '{}')) then 1 else 0 end;
  end if;
end $$;

-- Chấm điểm (dùng khi nộp bài và khi chấm lại)
create or replace function app.grade(p_attempt uuid) returns void
language plpgsql set search_path = app, pg_temp as $$
begin
  update attempts a set score = g.score, detail = g.detail
  from (
    select round(10 * sum(x.r * x.p) / sum(x.p), 2) score, jsonb_object_agg(x.qid, x.r) detail
    from (
      select q.id qid, ratio(q, l.item->'o', at.answers -> q.id::text) r,
             case q.type when 'mcq' then e.pts_mcq when 'tf' then e.pts_tf else e.pts_short end p
      from attempts at
      join exams e on e.id = at.exam_id
      cross join lateral jsonb_array_elements(at.layout) l(item)
      join questions q on q.id = (l.item->>'q')::bigint
      where at.id = p_attempt
    ) x
  ) g
  where a.id = p_attempt;
end $$;

create or replace function app.finalize(p_attempt uuid) returns void
language plpgsql set search_path = app, pg_temp as $$
begin
  update attempts set submitted_at = least(now(), deadline) where id = p_attempt and submitted_at is null;
  if found then perform grade(p_attempt); end if;
end $$;

-- Tự thu bài của những học sinh đã hết giờ (tắt máy, mất mạng...). Có 60 giây trễ mạng.
create or replace function app.sweep(p_exam bigint, p_all boolean default false) returns void
language plpgsql set search_path = app, pg_temp as $$
declare r record;
begin
  for r in select id from attempts a where exam_id = p_exam and submitted_at is null
            and (p_all or (deadline + interval '60 seconds' < now() and not is_waiting(a))) for update loop
    perform finalize(r.id);
  end loop;
end $$;

create or replace function app.can_review(e app.exams) returns boolean language sql stable as $$
  select e.show_result = 'review'
      or (e.show_result = 'review_after_close' and (e.status = 'closed' or coalesce(e.closes_at < now(), false))) $$;

create or replace function app.can_score(e app.exams) returns boolean language sql stable
set search_path = app, pg_temp as $$ select e.show_result <> 'none' $$;

-- Đề của một lượt làm bài; reveal = true mới kèm đáp án
create or replace function app.paper(a app.attempts, reveal boolean) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', q.id, 'type', q.type, 'content', q.content, 'image', q.image, 'pic', q.pic,
      'options', (select coalesce(jsonb_agg(q.options -> (p.v::int) order by p.n), '[]')
                    from jsonb_array_elements_text(l.item->'o') with ordinality p(v,n)))
    || case when not reveal then '{}'::jsonb else jsonb_build_object(
      'explanation', q.explanation,
      'given', a.answers -> q.id::text,
      'ratio', a.detail -> q.id::text,
      'answer', case q.type
        when 'mcq' then (select to_jsonb(p.n - 1) from jsonb_array_elements(l.item->'o') with ordinality p(v,n) where p.v = q.answer)
        when 'tf'  then (select jsonb_agg(q.answer -> (p.v::int) order by p.n) from jsonb_array_elements_text(l.item->'o') with ordinality p(v,n))
        else q.answer end) end
    order by l.n), '[]')
  from jsonb_array_elements(a.layout) with ordinality l(item, n)
  join questions q on q.id = (l.item->>'q')::bigint $$;

-- Từng câu đúng hay sai, nhưng chưa cho biết đáp án đúng và lời giải (dùng khi đề còn mở cho bạn khác làm)
create or replace function app.paper_marks(a app.attempts) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(x - 'answer' - 'explanation' order by n), '[]') from jsonb_array_elements(paper(a, true)) with ordinality t(x, n) $$;

-- Lượt thi trực tiếp đang diễn ra của bài làm (trống: bài thường, hoặc lượt thi đã xong)
create or replace function app.live_room(a app.attempts) returns bigint language sql stable set search_path = app, pg_temp as
$$ select id from rooms where id = a.room_id and state = 'run' $$;

-- Đang xin vào lại và chờ giáo viên trả lời: chưa thu bài, cả phòng chờ (tối đa 30 phút, phòng khi giáo viên tắt máy)
create or replace function app.is_waiting(a app.attempts) returns boolean language sql stable set search_path = app, pg_temp as
$$ select a.ask_at is not null and a.ask_at > now() - interval '30 minutes' and live_room(a) is not null $$;

create or replace function app.attempt_payload(p_id uuid) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('id', a.id, 'title', e.title, 'subject', s.name, 'code', e.code,
    'started_at', a.started_at, 'deadline', a.deadline, 'server_now', clock_timestamp(),
    'submitted', a.submitted_at is not null, 'answers', a.answers, 'blur_count', a.blur_count, 'guard', e.guard, 'max_leaves', e.max_leaves,
    'pts', jsonb_build_object('mcq', e.pts_mcq, 'tf', e.pts_tf, 'short', e.pts_short),
    'room', live_room(a) is not null, 'back', a.back_count,
    -- Bài thi trực tiếp đã có trang mở thì chỉ enter_attempt mới đưa đề, sau khi kiểm tra quyền vào lại
    'questions', case when a.submitted_at is null and (a.entry is null or live_room(a) is null) then paper(a, false) end)
  from attempts a join exams e on e.id = a.exam_id join subjects s on s.id = e.subject_id where a.id = p_id $$;

-- Lấy đề thi mà giáo viên có quyền quản lý
create or replace function app.own_exam(u app.users, p_id bigint) returns app.exams
language plpgsql stable set search_path = app, pg_temp as $$
declare e app.exams;
begin
  select * into e from exams where id = p_id and (owner_id = u.id or u.role = 'admin');
  if e.id is null then raise exception 'Không tìm thấy đề thi.'; end if;
  return e;
end $$;

create or replace function app.topic_name(p_id bigint) returns text language sql stable set search_path = app, pg_temp as
$$ select coalesce((select name from topics where id = p_id), '') $$;

create or replace function app.clean_name(t text) returns text language sql immutable as
$$ select trim(regexp_replace(normalize(coalesce(t,''), NFC), '\s+', ' ', 'g')) $$;

-- Tìm chủ đề theo tên trong môn và khối, chưa có thì tạo
create or replace function app.topic_for(u app.users, p_subject bigint, p_grade int, p_name text) returns bigint
language plpgsql set search_path = app, pg_temp as $$
declare n text := clean_name(p_name); r bigint;
begin
  if n = '' then return null; end if;
  if length(n) > 150 then raise exception 'Tên chủ đề dài quá 150 ký tự.'; end if;
  insert into topics(subject_id, grade, name, owner_id) values (p_subject, p_grade, n, u.id) on conflict do nothing;
  select id into r from topics where subject_id = p_subject and grade = p_grade and lower(name) = lower(n);
  return r;
end $$;

create or replace function app.lesson_name(p_id bigint) returns text language sql stable set search_path = app, pg_temp as
$$ select coalesce((select name from lessons where id = p_id), '') $$;

-- Tìm bài học theo tên trong chủ đề, chưa có thì tạo
create or replace function app.lesson_for(u app.users, p_topic bigint, p_name text) returns bigint
language plpgsql set search_path = app, pg_temp as $$
declare n text := clean_name(p_name); r bigint;
begin
  if n = '' or p_topic is null then return null; end if;
  if length(n) > 150 then raise exception 'Tên bài học dài quá 150 ký tự.'; end if;
  insert into lessons(topic_id, name, owner_id) values (p_topic, n, u.id) on conflict do nothing;
  select id into r from lessons where topic_id = p_topic and lower(name) = lower(n);
  return r;
end $$;

-- Kiểm tra và lưu một câu hỏi
create or replace function app.put_question(u app.users, d jsonb) returns bigint
language plpgsql set search_path = app, pg_temp as $$
declare
  v_id bigint := (d->>'id')::bigint; old app.questions; t text := d->>'type';
  o jsonb := coalesce(d->'options', '[]'); ans jsonb := d->'answer'; n int;
  g int := coalesce((d->>'grade')::int, 12); sid bigint := (d->>'subject_id')::bigint; tid bigint := (d->>'topic_id')::bigint; lid bigint := (d->>'lesson_id')::bigint;
begin
  if coalesce(trim(d->>'content'), '') = '' then raise exception 'Chưa nhập nội dung câu hỏi.'; end if;
  if t is null or t not in ('mcq','tf','short') then raise exception 'Dạng câu hỏi không hợp lệ.'; end if;
  if jsonb_typeof(o) <> 'array' then raise exception 'Phương án không hợp lệ.'; end if;
  if t = 'short' then
    o := '[]';
    if jsonb_typeof(ans) is distinct from 'array' or jsonb_array_length(ans) = 0
       or exists (select 1 from jsonb_array_elements_text(ans) x where coalesce(trim(x),'') = '') then
      raise exception 'Câu trả lời ngắn cần ít nhất một đáp án.';
    end if;
  else
    n := jsonb_array_length(o);
    if exists (select 1 from jsonb_array_elements_text(o) x where coalesce(trim(x),'') = '') then
      raise exception 'Có phương án/ý đang để trống.';
    end if;
    if t = 'mcq' then
      if n < 2 or n > 6 then raise exception 'Câu nhiều phương án cần từ 2 đến 6 phương án.'; end if;
      if jsonb_typeof(ans) is distinct from 'number' or ans::text !~ '^\d+$' or ans::text::int >= n then
        raise exception 'Chưa chọn đáp án đúng.';
      end if;
    else
      if n <> 4 then raise exception 'Câu đúng/sai cần đủ 4 ý a, b, c, d.'; end if;
      if jsonb_typeof(ans) is distinct from 'array' or jsonb_array_length(ans) <> 4
         or exists (select 1 from jsonb_array_elements(ans) x where jsonb_typeof(x) <> 'boolean') then
        raise exception 'Chưa chọn đúng/sai cho đủ 4 ý.';
      end if;
    end if;
  end if;

  if (d->>'pic')::boolean and coalesce(d->>'image','') = '' then raise exception 'Câu cắt từ PDF cần có ảnh.'; end if;
  if sid is null then raise exception 'Chưa chọn môn học.'; end if;
  if tid is null then tid := topic_for(u, sid, g, d->>'topic');
  elsif not exists (select 1 from topics where id = tid and subject_id = sid and grade = g) then
    raise exception 'Chủ đề không thuộc môn và khối đã chọn.';
  end if;
  if lid is null then lid := lesson_for(u, tid, d->>'lesson_name');
  elsif not exists (select 1 from lessons where id = lid and topic_id = tid) then
    raise exception 'Bài học không thuộc chủ đề đã chọn.';
  end if;

  if v_id is null then
    insert into questions(owner_id, subject_id, grade, topic_id, lesson_id, level, type, content, image, options, answer, explanation, shared, pic)
    values (u.id, sid, g, tid, lid,
            coalesce((d->>'level')::int, 1), t, trim(d->>'content'), nullif(d->>'image',''), o, ans,
            trim(coalesce(d->>'explanation','')), coalesce((d->>'shared')::boolean, false), coalesce((d->>'pic')::boolean, false))
    returning id into v_id;
  else
    select * into old from questions where id = v_id and (owner_id = u.id or u.role = 'admin') for update;
    if old.id is null then raise exception 'Bạn chỉ sửa được câu hỏi của mình.'; end if;
    if (old.type <> t or jsonb_array_length(old.options) <> jsonb_array_length(o))
       and exists (select 1 from exam_questions eq join attempts a on a.exam_id = eq.exam_id where eq.question_id = v_id) then
      raise exception 'Câu hỏi đã có học sinh làm: không đổi được dạng câu hoặc số phương án (vẫn sửa được nội dung và đáp án).';
    end if;
    update questions set subject_id = sid, grade = g, topic_id = tid, lesson_id = lid, level = coalesce((d->>'level')::int, 1), type = t,
      content = trim(d->>'content'), image = nullif(d->>'image',''), options = o, answer = ans,
      explanation = trim(coalesce(d->>'explanation','')), pic = coalesce((d->>'pic')::boolean, old.pic),
      -- Chỉ người ra câu mới quyết định được việc dùng chung; quản trị viên sửa hộ thì giữ nguyên
      shared = case when old.owner_id = u.id then coalesce((d->>'shared')::boolean, false) else old.shared end,
      share_ask = case when old.owner_id = u.id and (d->>'shared')::boolean then null else old.share_ask end
    where id = v_id;
  end if;
  return v_id;
end $$;

-- =====================================================================
--  API: TÀI KHOẢN
-- =====================================================================
create or replace function public.login(p_username text, p_password text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users; tok text; bad jsonb := jsonb_build_object('error', 'Tên đăng nhập hoặc mật khẩu không đúng.');
begin
  select * into u from users where username = lower(trim(p_username));
  if u.id is null then perform crypt(coalesce(p_password,''), gen_salt('bf', 8)); return bad; end if;
  if u.locked_until > now() then
    return jsonb_build_object('error', 'Đăng nhập sai nhiều lần. Vui lòng thử lại sau 2 phút.');
  end if;
  -- Trả về lỗi thay vì raise, để số lần đăng nhập sai được lưu lại.
  if u.password_hash <> crypt(coalesce(p_password,''), u.password_hash) then
    update users set failed_logins = case when failed_logins >= 7 then 0 else failed_logins + 1 end,
      locked_until = case when failed_logins >= 7 then now() + interval '2 minutes' end where id = u.id;
    return bad;
  end if;
  if not u.is_active then return jsonb_build_object('error', 'Tài khoản đang bị khóa. Hãy liên hệ quản trị viên.'); end if;

  if u.failed_logins > 0 or u.locked_until is not null then
    update users set failed_logins = 0, locked_until = null where id = u.id;
  end if;
  -- Học sinh chỉ đăng nhập trên một thiết bị tại một thời điểm
  delete from sessions where user_id = u.id and (u.role = 'student' or expires_at < now());
  tok := encode(gen_random_bytes(32), 'hex');
  insert into sessions values (hash_token(tok), u.id,
    now() + case when u.role = 'student' then interval '1 day' else interval '7 days' end);
  return jsonb_build_object('token', tok, 'user', public.me(tok));
end $$;

create or replace function public.me(p_token text) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher','student');
begin
  return jsonb_build_object('id', u.id, 'username', u.username, 'full_name', u.full_name, 'role', u.role,
    'must_change', u.must_change, 'class', (select name from classes where id = u.class_id));
end $$;

create or replace function public.logout(p_token text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
begin
  delete from sessions where token_hash = hash_token(coalesce(p_token,''));
  return '{}';
end $$;

create or replace function public.change_password(p_token text, p_old text, p_new text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher','student');
begin
  if u.password_hash <> crypt(coalesce(p_old,''), u.password_hash) then raise exception 'Mật khẩu hiện tại không đúng.'; end if;
  perform check_password(p_new);
  if p_new = p_old then raise exception 'Mật khẩu mới phải khác mật khẩu cũ.'; end if;
  update users set password_hash = hash_password(p_new), must_change = false where id = u.id;
  delete from sessions where user_id = u.id and token_hash <> hash_token(p_token);
  return '{}';
end $$;

create or replace function public.list_users(p_token text, p_role text default null, p_class bigint default null,
  p_search text default '', p_page int default 0) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); s text := '%' || lower(trim(coalesce(p_search,''))) || '%';
begin
  if u.role = 'teacher' then p_role := 'student'; end if;
  return (
    with f as (select us.*, c.name class_name from users us left join classes c on c.id = us.class_id
      where (p_role is null or us.role = p_role) and (p_class is null or us.class_id = p_class)
        and (lower(us.full_name) like s or us.username like s))
    select jsonb_build_object('total', (select count(*) from f), 'rows', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'username', username, 'full_name', full_name, 'role', role,
        'class_id', class_id, 'class', class_name, 'is_active', is_active) order by rn)
      from (select f.*, row_number() over (order by role, class_name nulls first, full_name, username) rn from f) z
      where rn > greatest(p_page,0) * 50 and rn <= (greatest(p_page,0) + 1) * 50), '[]')));
end $$;

create or replace function public.save_user(p_token text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin'); v_id uuid := (p_data->>'id')::uuid;
  n text := lower(trim(p_data->>'username')); r text := p_data->>'role'; act boolean := coalesce((p_data->>'is_active')::boolean, true);
begin
  if coalesce(n,'') !~ '^[a-z0-9._-]{3,40}$' then
    raise exception 'Tên đăng nhập gồm 3-40 ký tự: chữ không dấu, số, dấu chấm, gạch ngang.'; end if;
  if coalesce(trim(p_data->>'full_name'),'') = '' then raise exception 'Chưa nhập họ tên.'; end if;
  if r is null or r not in ('admin','teacher','student') then raise exception 'Vai trò không hợp lệ.'; end if;
  if exists (select 1 from users where username = n and id is distinct from v_id) then raise exception 'Tên đăng nhập "%" đã tồn tại.', n; end if;
  if v_id is null then
    perform check_password(p_data->>'password');
    insert into users(username, password_hash, full_name, role, class_id, is_active, must_change)
    values (n, hash_password(p_data->>'password'), trim(p_data->>'full_name'), r,
      case when r = 'student' then (p_data->>'class_id')::bigint end, act, r <> 'student') returning id into v_id;
  else
    if v_id = u.id and (r <> 'admin' or not act) then raise exception 'Không thể tự khóa hoặc tự hạ quyền của mình.'; end if;
    update users set username = n, full_name = trim(p_data->>'full_name'), role = r, is_active = act,
      class_id = case when r = 'student' then (p_data->>'class_id')::bigint end where id = v_id;
    if not act then delete from sessions where user_id = v_id; end if;
  end if;
  return jsonb_build_object('id', v_id);
end $$;

-- Nhập nhiều học sinh/giáo viên. Dòng lỗi được bỏ qua và báo lại, dòng đúng vẫn được tạo.
create or replace function public.import_users(p_token text, p_role text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin'); r jsonb; n text; c text; cid bigint; ok int := 0; errs jsonb := '[]'; msg text;
begin
  if p_role is null or p_role not in ('teacher','student') then raise exception 'Vai trò không hợp lệ.'; end if;
  if jsonb_array_length(p_rows) > 50 then raise exception 'Mỗi lần gửi tối đa 50 dòng.'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    n := lower(trim(coalesce(r->>'username',''))); c := trim(coalesce(r->>'class','')); cid := null; msg := null;
    if n !~ '^[a-z0-9._-]{3,40}$' then msg := 'Tên đăng nhập không hợp lệ';
    elsif coalesce(trim(r->>'full_name'),'') = '' then msg := 'Thiếu họ tên';
    elsif length(coalesce(r->>'password','')) not between 6 and 72 then msg := 'Mật khẩu phải từ 6 ký tự';
    elsif exists (select 1 from users where username = n) then msg := 'Tên đăng nhập đã tồn tại';
    elsif length(c) > 40 then msg := 'Tên lớp quá dài'; end if;
    if msg is not null then
      errs := errs || jsonb_build_object('username', n, 'full_name', r->>'full_name', 'error', msg); continue;
    end if;
    if p_role = 'student' and c <> '' then
      insert into classes(name, grade) values (c, case when c ~ '^1[0-2]' then left(c,2)::int else 12 end) on conflict (name) do nothing;
      select id into cid from classes where name = c;
    end if;
    insert into users(username, password_hash, full_name, role, class_id, must_change)
    values (n, hash_password(r->>'password'), left(trim(r->>'full_name'),100), p_role, cid, p_role <> 'student');
    ok := ok + 1;
  end loop;
  return jsonb_build_object('created', ok, 'errors', errs);
end $$;

create or replace function public.reset_password(p_token text, p_id uuid, p_password text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher');
begin
  perform check_password(p_password);
  update users set password_hash = hash_password(p_password), failed_logins = 0, locked_until = null, must_change = (role <> 'student')
   where id = p_id and (u.role = 'admin' or role = 'student');
  if not found then raise exception 'Không tìm thấy tài khoản.'; end if;
  delete from sessions where user_id = p_id;
  return '{}';
end $$;

create or replace function public.delete_user(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin');
begin
  if p_id = u.id then raise exception 'Không thể tự xóa tài khoản của mình.'; end if;
  if exists (select 1 from questions where owner_id = p_id) or exists (select 1 from exams where owner_id = p_id) then
    raise exception 'Tài khoản này đang có câu hỏi hoặc đề thi. Hãy khóa tài khoản thay vì xóa.';
  end if;
  delete from users where id = p_id;
  return '{}';
end $$;

-- ------------------------------------------------ LỚP, MÔN, TỔNG QUAN
create or replace function public.catalog(p_token text) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher');
begin
  return jsonb_build_object(
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'grade', c.grade,
        'students', (select count(*) from users where class_id = c.id)) order by c.grade desc, c.name), '[]') from classes c),
    'subjects', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by id), '[]') from subjects),
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'subject_id', t.subject_id, 'grade', t.grade, 'name', t.name,
        'questions', (select count(*) from questions where topic_id = t.id and not archived),
        'mine', u.role = 'admin' or t.owner_id = u.id) order by t.id), '[]') from topics t),
    'lessons', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'topic_id', l.topic_id, 'name', l.name,
        'questions', (select count(*) from questions where lesson_id = l.id and not archived),
        'mine', u.role = 'admin' or l.owner_id = u.id or t.owner_id = u.id) order by l.id), '[]') from lessons l join topics t on t.id = l.topic_id));
end $$;

-- ------------------------------------------------------------ CHỦ ĐỀ
create or replace function public.add_topics(p_token text, p_subject bigint, p_grade int, p_names jsonb) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); x text; ids jsonb := '[]'; r bigint; c0 bigint; c1 bigint;
begin
  if not exists (select 1 from subjects where id = p_subject) then raise exception 'Chưa chọn môn học.'; end if;
  if jsonb_array_length(p_names) > 100 then raise exception 'Mỗi lần thêm tối đa 100 chủ đề.'; end if;
  select count(*) into c0 from topics;
  for x in select * from jsonb_array_elements_text(p_names) loop
    r := topic_for(u, p_subject, p_grade, x);
    if r is not null then ids := ids || to_jsonb(r); end if;
  end loop;
  if ids = '[]' then raise exception 'Chưa nhập tên chủ đề.'; end if;
  select count(*) into c1 from topics;
  return jsonb_build_object('ids', ids, 'added', c1 - c0);
end $$;

-- Giáo viên sửa được chủ đề mình tạo; quản trị sửa được tất cả
create or replace function app.own_topic(u app.users, p_id bigint) returns app.topics
language plpgsql stable set search_path = app, pg_temp as $$
declare t app.topics;
begin
  select * into t from topics where id = p_id;
  if t.id is null then raise exception 'Không tìm thấy chủ đề.'; end if;
  if u.role <> 'admin' and t.owner_id is distinct from u.id then raise exception 'Chủ đề này do người khác tạo. Hãy nhờ quản trị viên sửa.'; end if;
  return t;
end $$;

create or replace function public.rename_topic(p_token text, p_id bigint, p_name text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); t app.topics := app.own_topic(u, p_id); n text := app.clean_name(p_name);
begin
  if length(n) not between 1 and 150 then raise exception 'Tên chủ đề cần từ 1 đến 150 ký tự.'; end if;
  if exists (select 1 from topics where subject_id = t.subject_id and grade = t.grade and lower(name) = lower(n) and id <> t.id) then
    raise exception 'Môn và khối này đã có chủ đề cùng tên.'; end if;
  update topics set name = n where id = t.id;
  return '{}';
end $$;

-- Xóa chủ đề; nếu còn câu hỏi thì phải chuyển sang chủ đề khác cùng môn, cùng khối (cũng là cách gộp hai chủ đề)
create or replace function public.delete_topic(p_token text, p_id bigint, p_move_to bigint default null) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); t app.topics := app.own_topic(u, p_id); l app.lessons; same bigint;
begin
  if exists (select 1 from questions where topic_id = t.id) then
    if p_move_to is null then raise exception 'Chủ đề còn câu hỏi. Hãy chọn chủ đề để chuyển các câu này sang.'; end if;
    if u.role <> 'admin' and exists (select 1 from questions where topic_id = t.id and owner_id <> u.id) then
      raise exception 'Chủ đề có câu hỏi của giáo viên khác. Hãy nhờ quản trị viên xóa.'; end if;
    if p_move_to = t.id or not exists (select 1 from topics where id = p_move_to and subject_id = t.subject_id and grade = t.grade) then
      raise exception 'Chủ đề nhận câu hỏi phải cùng môn và cùng khối.'; end if;
    -- Bài học đi theo câu hỏi; bài trùng tên ở chủ đề nhận thì gộp làm một
    for l in select * from lessons where topic_id = t.id loop
      select id into same from lessons where topic_id = p_move_to and lower(name) = lower(l.name);
      if same is null then update lessons set topic_id = p_move_to where id = l.id;
      else
        update questions set lesson_id = same where lesson_id = l.id;
        update blueprints b set items = (select jsonb_agg(case when x->'lesson_id' = to_jsonb(l.id) then x || jsonb_build_object('lesson_id', same) else x end order by o)
          from jsonb_array_elements(b.items) with ordinality e(x, o)) where b.items @> jsonb_build_array(jsonb_build_object('lesson_id', l.id));
      end if;
    end loop;
    update questions set topic_id = p_move_to where topic_id = t.id;
    update blueprints b set items = (select jsonb_agg(case when x->'topic_id' = to_jsonb(t.id) then x || jsonb_build_object('topic_id', p_move_to) else x end order by o)
      from jsonb_array_elements(b.items) with ordinality e(x, o)) where b.items @> jsonb_build_array(jsonb_build_object('topic_id', t.id));
  end if;
  delete from topics where id = t.id;
  return '{}';
end $$;

-- Thêm nhiều chủ đề kèm bài học: p_rows = [{topic, lesson}], lesson để trống thì chỉ thêm chủ đề
create or replace function public.add_lessons(p_token text, p_subject bigint, p_grade int, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); x jsonb; ids jsonb := '[]'; t bigint; r bigint;
  t0 bigint := (select count(*) from app.topics); l0 bigint := (select count(*) from app.lessons);
begin
  if not exists (select 1 from subjects where id = p_subject) then raise exception 'Chưa chọn môn học.'; end if;
  if jsonb_array_length(p_rows) > 100 then raise exception 'Mỗi lần thêm tối đa 100 dòng.'; end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    t := topic_for(u, p_subject, p_grade, x->>'topic');
    if t is null then raise exception 'Chưa có tên chủ đề.'; end if;
    r := lesson_for(u, t, x->>'lesson');
    if r is not null then ids := ids || to_jsonb(r); end if;
  end loop;
  return jsonb_build_object('ids', ids, 'topics', (select count(*) from topics) - t0, 'lessons', (select count(*) from lessons) - l0);
end $$;

-- Sửa, xóa được bài học mình tạo hoặc nằm trong chủ đề của mình
create or replace function app.own_lesson(u app.users, p_id bigint) returns app.lessons
language plpgsql stable set search_path = app, pg_temp as $$
declare l app.lessons;
begin
  select * into l from lessons where id = p_id;
  if l.id is null then raise exception 'Không tìm thấy bài học.'; end if;
  if u.role <> 'admin' and l.owner_id is distinct from u.id and not exists (select 1 from topics where id = l.topic_id and owner_id = u.id) then
    raise exception 'Bài học này do người khác tạo. Hãy nhờ quản trị viên sửa.'; end if;
  return l;
end $$;

create or replace function public.rename_lesson(p_token text, p_id bigint, p_name text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); l app.lessons := app.own_lesson(u, p_id); n text := app.clean_name(p_name);
begin
  if length(n) not between 1 and 150 then raise exception 'Tên bài học cần từ 1 đến 150 ký tự.'; end if;
  if exists (select 1 from lessons where topic_id = l.topic_id and lower(name) = lower(n) and id <> l.id) then
    raise exception 'Chủ đề này đã có bài cùng tên.'; end if;
  update lessons set name = n where id = l.id;
  return '{}';
end $$;

-- Xóa bài học: câu hỏi vẫn còn trong chủ đề, chỉ trở về trạng thái chưa xếp bài
create or replace function public.delete_lesson(p_token text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); l app.lessons := app.own_lesson(u, p_id);
begin
  delete from lessons where id = l.id;
  return '{}';
end $$;

create or replace function public.save_class(p_token text, p_id bigint, p_name text, p_grade int) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin');
begin
  if coalesce(trim(p_name),'') = '' then raise exception 'Chưa nhập tên lớp.'; end if;
  if exists (select 1 from classes where name = trim(p_name) and id is distinct from p_id) then raise exception 'Lớp này đã có.'; end if;
  if p_id is null then insert into classes(name, grade) values (trim(p_name), p_grade);
  else update classes set name = trim(p_name), grade = p_grade where id = p_id; end if;
  return '{}';
end $$;

create or replace function public.delete_class(p_token text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin');
begin
  if exists (select 1 from users where class_id = p_id) then raise exception 'Lớp còn học sinh. Hãy chuyển lớp hoặc xóa học sinh trước.'; end if;
  -- Xóa lớp cuối cùng của một đề sẽ khiến đề mở cho mọi lớp, nên phải chặn.
  if exists (select 1 from exam_classes where class_id = p_id) then raise exception 'Lớp đang được giao đề thi. Hãy bỏ lớp khỏi các đề trước.'; end if;
  delete from classes where id = p_id;
  return '{}';
end $$;

create or replace function public.save_subject(p_token text, p_id bigint, p_name text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin');
begin
  if coalesce(trim(p_name),'') = '' then raise exception 'Chưa nhập tên môn.'; end if;
  if exists (select 1 from subjects where name = trim(p_name) and id is distinct from p_id) then raise exception 'Môn này đã có.'; end if;
  if p_id is null then insert into subjects(name) values (trim(p_name)); else update subjects set name = trim(p_name) where id = p_id; end if;
  return '{}';
end $$;

create or replace function public.delete_subject(p_token text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin');
begin
  if exists (select 1 from questions where subject_id = p_id) or exists (select 1 from exams where subject_id = p_id) then
    raise exception 'Môn đang có câu hỏi hoặc đề thi nên không xóa được.'; end if;
  delete from subjects where id = p_id;
  return '{}';
end $$;

create or replace function public.dashboard(p_token text) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); adm boolean := u.role = 'admin';
begin
  return jsonb_build_object(
    'students', (select count(*) from users where role = 'student'),
    'teachers', (select count(*) from users where role = 'teacher'),
    'classes', (select count(*) from classes),
    'questions', (select count(*) from questions where not archived and (adm or owner_id = u.id)),
    'asks', (select count(*) from questions where owner_id = u.id and share_ask = 'wait' and not archived),
    'exams', (select count(*) from exams where adm or owner_id = u.id),
    'taking', (select count(*) from attempts a join exams e on e.id = a.exam_id
                where a.submitted_at is null and a.deadline > now() and (adm or e.owner_id = u.id)),
    'recent', (select coalesce(jsonb_agg(x order by x->>'last' desc), '[]') from (
       select jsonb_build_object('id', e.id, 'title', e.title, 'code', e.code, 'status', e.status, 'subject', s.name,
         'done', count(a.submitted_at), 'taking', count(*) filter (where a.submitted_at is null),
         'avg', round(avg(a.score),2), 'last', max(a.started_at)) x
       from exams e join attempts a on a.exam_id = e.id join subjects s on s.id = e.subject_id
       where adm or e.owner_id = u.id group by e.id, s.name order by max(a.started_at) desc limit 6) z));
end $$;

-- =====================================================================
--  API: NGÂN HÀNG CÂU HỎI
-- =====================================================================
create or replace function app.find_questions(u app.users, p_filter jsonb) returns setof app.questions
language plpgsql stable set search_path = app, pg_temp as $$
declare s text := '%' || lower(trim(coalesce(p_filter->>'search',''))) || '%';
begin
  return query select q.* from questions q
   where not q.archived and (q.owner_id = u.id or q.shared or (u.role = 'admin' and not coalesce((p_filter->>'usable')::boolean, false))) -- usable: chỉ câu được đưa vào đề
     and (p_filter->>'subject_id' is null or q.subject_id = (p_filter->>'subject_id')::bigint)
     and (p_filter->>'grade' is null or q.grade = (p_filter->>'grade')::int)
     and (p_filter->>'topic_id' is null or q.topic_id = (p_filter->>'topic_id')::bigint)
     and (p_filter->>'lesson_id' is null or case when p_filter->>'lesson_id' = 'none' then q.lesson_id is null else q.lesson_id = (p_filter->>'lesson_id')::bigint end)
     and (p_filter->>'type' is null or q.type = p_filter->>'type')
     and (p_filter->>'level' is null or q.level = (p_filter->>'level')::int)
     and (not coalesce((p_filter->>'mine')::boolean, false) or q.owner_id = u.id)
     and (lower(q.content) like s or lower(topic_name(q.topic_id)) like s or lower(lesson_name(q.lesson_id)) like s)
     and case p_filter->>'share' when 'yes' then q.shared when 'no' then not q.shared when 'wait' then q.share_ask = 'wait' else true end;
end $$;

create or replace function public.list_questions(p_token text, p_filter jsonb default '{}', p_page int default 0) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher');
begin
  return (
    with f as (select * from find_questions(u, p_filter)),
    pg as (select f.* from f order by id desc limit 30 offset greatest(p_page,0) * 30)
    select jsonb_build_object('total', (select count(*) from f), 'asks', (select count(*) from questions where owner_id = u.id and share_ask = 'wait' and not archived), 'rows', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'subject_id', p.subject_id, 'subject', sb.name, 'grade', p.grade,
        'topic_id', p.topic_id, 'topic', topic_name(p.topic_id), 'lesson_id', p.lesson_id, 'lesson', lesson_name(p.lesson_id), 'level', p.level, 'type', p.type, 'content', p.content, 'image', p.image, 'pic', p.pic, 'options', p.options,
        'answer', p.answer, 'explanation', p.explanation, 'shared', p.shared, 'owner', o.full_name,
        'mine', p.owner_id = u.id or u.role = 'admin', 'own', p.owner_id = u.id, 'share_ask', p.share_ask,
        'used', (select count(*) from exam_questions where question_id = p.id)) order by p.id desc)
      from pg p join subjects sb on sb.id = p.subject_id join users o on o.id = p.owner_id), '[]')));
end $$;

create or replace function public.save_questions(p_token text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); r jsonb; ids jsonb := '[]'; i int := 0;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      ids := ids || to_jsonb(put_question(u, r));
    exception when others then
      if jsonb_array_length(p_rows) = 1 then raise; end if;
      raise exception 'Câu %: %', i, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('ids', ids);
end $$;

-- Xếp nhiều câu vào chủ đề, bài học hoặc đổi mức độ cùng lúc. p_topic trống: giữ nguyên chủ đề và bài; p_level trống: giữ mức độ
create or replace function public.assign_questions(p_token text, p_ids jsonb, p_topic bigint default null, p_lesson bigint default null, p_level int default null) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); t app.topics; ids bigint[] := array(select distinct x::bigint from jsonb_array_elements_text(p_ids) x);
begin
  if cardinality(ids) not between 1 and 500 then raise exception 'Mỗi lần xếp từ 1 đến 500 câu.'; end if;
  if p_topic is null and p_level is null then raise exception 'Chưa chọn chủ đề hoặc mức độ mới.'; end if;
  if p_level not between 1 and 3 then raise exception 'Mức độ không hợp lệ.'; end if;
  if (select count(*) from questions where id = any(ids) and (owner_id = u.id or u.role = 'admin')) <> cardinality(ids) then
    raise exception 'Bạn chỉ sửa được câu hỏi của mình.'; end if;
  if p_topic is not null then
    select * into t from topics where id = p_topic;
    if t.id is null or exists (select 1 from questions where id = any(ids) and (subject_id <> t.subject_id or grade <> t.grade)) then
      raise exception 'Chủ đề không thuộc môn và khối của các câu đã chọn.'; end if;
    if p_lesson is not null and not exists (select 1 from lessons where id = p_lesson and topic_id = p_topic) then
      raise exception 'Bài học không thuộc chủ đề đã chọn.'; end if;
  end if;
  update questions set topic_id = coalesce(p_topic, topic_id), lesson_id = case when p_topic is null then lesson_id else p_lesson end, level = coalesce(p_level, level) where id = any(ids);
  return jsonb_build_object('count', cardinality(ids));
end $$;

-- Mọi câu khớp bộ lọc mà người gọi được sửa, để chọn tất cả các trang
create or replace function public.question_ids(p_token text, p_filter jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher');
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'subject_id', q.subject_id, 'grade', q.grade, 'topic_id', q.topic_id, 'shared', q.shared, 'share_ask', q.share_ask,
      'own', q.owner_id = u.id, 'used', (select count(*) from exam_questions where question_id = q.id)) order by q.id desc), '[]')
    from find_questions(u, p_filter) q where q.owner_id = u.id or u.role = 'admin');
end $$;

create or replace function app.id_list(p_ids jsonb) returns bigint[] language plpgsql immutable as $$
declare r bigint[] := array(select distinct x::bigint from jsonb_array_elements_text(p_ids) x);
begin
  if cardinality(r) not between 1 and 500 then raise exception 'Mỗi lần xử lý từ 1 đến 500 câu.'; end if;
  return r;
end $$;

-- Chia sẻ hoặc ngừng chia sẻ nhiều câu. Câu của mình: có hiệu lực ngay.
-- Quản trị viên với câu của giáo viên khác: chỉ gửi (hoặc rút) yêu cầu, giáo viên ra câu đồng ý thì câu mới dùng chung.
create or replace function public.share_questions(p_token text, p_ids jsonb, p_shared boolean) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); ids bigint[] := app.id_list(p_ids); done int; asked int := 0;
begin
  if p_shared is null then raise exception 'Chưa chọn chia sẻ hay ngừng chia sẻ.'; end if;
  if u.role <> 'admin' and exists (select 1 from questions where id = any(ids) and owner_id <> u.id) then raise exception 'Bạn chỉ chia sẻ được câu hỏi của mình.'; end if;
  update questions set shared = p_shared, share_ask = null where id = any(ids) and owner_id = u.id and not archived and shared <> p_shared;
  get diagnostics done = row_count;
  if u.role = 'admin' then
    if p_shared then update questions set share_ask = 'wait' where id = any(ids) and owner_id <> u.id and not archived and not shared and share_ask is distinct from 'wait';
    else update questions set share_ask = null where id = any(ids) and owner_id <> u.id and share_ask = 'wait'; end if;
    get diagnostics asked = row_count;
  end if;
  return jsonb_build_object('done', done, 'asked', asked);
end $$;

-- Giáo viên ra câu trả lời yêu cầu chia sẻ. p_ids trống: trả lời mọi câu đang chờ
create or replace function public.answer_share(p_token text, p_ok boolean, p_ids jsonb default null) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); ids bigint[] := case when p_ids is not null then app.id_list(p_ids) end; n int;
begin
  if p_ok is null then raise exception 'Chưa chọn đồng ý hay không.'; end if;
  update questions set shared = p_ok, share_ask = case when p_ok then null else 'no' end
   where owner_id = u.id and share_ask = 'wait' and not archived and (ids is null or id = any(ids));
  get diagnostics n = row_count;
  return jsonb_build_object('count', n);
end $$;

-- Xóa nhiều câu một lần: được cả hoặc không xóa câu nào. Câu đã nằm trong đề thì chỉ ẩn khỏi ngân hàng.
create or replace function public.delete_questions(p_token text, p_ids jsonb) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); ids bigint[] := app.id_list(p_ids);
begin
  if u.role <> 'admin' and exists (select 1 from questions where id = any(ids) and owner_id <> u.id) then raise exception 'Bạn chỉ xóa được câu hỏi của mình.'; end if;
  update questions set archived = true where id = any(ids) and exists (select 1 from exam_questions where question_id = questions.id);
  delete from questions where id = any(ids) and not exists (select 1 from exam_questions where question_id = questions.id);
  return jsonb_build_object('count', cardinality(ids));
end $$;

create or replace function public.delete_question(p_token text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher');
begin
  if not exists (select 1 from questions where id = p_id and (owner_id = u.id or u.role = 'admin')) then
    raise exception 'Bạn chỉ xóa được câu hỏi của mình.'; end if;
  -- Câu đã nằm trong đề thì chỉ ẩn khỏi ngân hàng, đề cũ vẫn nguyên vẹn.
  if exists (select 1 from exam_questions where question_id = p_id) then update questions set archived = true where id = p_id;
  else delete from questions where id = p_id; end if;
  return '{}';
end $$;

-- =====================================================================
--  API: MA TRẬN ĐỀ
-- =====================================================================
-- Số câu cần ở từng ô của ma trận (các dòng trùng chủ đề, bài được cộng lại)
create or replace function app.blueprint_need(p_items jsonb) returns table (topic_id bigint, lesson_id bigint, type text, level int, need int)
language sql immutable as $$
  select (x->>'topic_id')::bigint, (x->>'lesson_id')::bigint, k.key, c.o::int, sum(c.v::int)::int
    from jsonb_array_elements(p_items) x, jsonb_each(x->'n') k, jsonb_array_elements_text(k.value) with ordinality c(v, o)
   where c.v::int > 0 group by 1, 2, 3, 4 $$;

create or replace function app.check_items(p_subject bigint, p_grade int, p_items jsonb) returns void
language plpgsql stable set search_path = app, pg_temp as $$
declare r record; total int;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Ma trận chưa có dòng nào.'; end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'Ma trận tối đa 100 dòng.'; end if;
  for r in select x, o from jsonb_array_elements(p_items) with ordinality e(x, o) loop
    if r.x->>'topic_id' is null then raise exception 'Dòng %: chưa chọn chủ đề.', r.o; end if;
    if not exists (select 1 from topics where id = (r.x->>'topic_id')::bigint and subject_id = p_subject and grade = p_grade) then
      raise exception 'Dòng %: chủ đề đã bị xóa hoặc không thuộc môn, khối của ma trận.', r.o; end if;
    if r.x->>'lesson_id' is not null and not exists (select 1 from lessons where id = (r.x->>'lesson_id')::bigint and topic_id = (r.x->>'topic_id')::bigint) then
      raise exception 'Dòng %: bài học đã bị xóa hoặc không thuộc chủ đề.', r.o; end if;
    if length(r.x->>'goal') > 3000 then raise exception 'Dòng %: yêu cầu cần đạt quá dài.', r.o; end if;
    if jsonb_typeof(r.x->'n') is distinct from 'object' or exists (select 1 from jsonb_each(r.x->'n') k
        where k.key not in ('mcq','tf','short') or jsonb_typeof(k.value) <> 'array' or k.value::text !~ '^\[\d{1,2}, \d{1,2}, \d{1,2}\]$') then
      raise exception 'Dòng %: số câu không hợp lệ.', r.o; end if;
  end loop;
  select coalesce(sum(need), 0) into total from blueprint_need(p_items);
  if total > 200 then raise exception 'Ma trận có % câu, tối đa là 200 câu.', total; end if;
end $$;

-- Các câu được phép bốc. Câu bị nhập trùng (giống hệt nhau) chỉ tính một lần để đề không có hai câu như nhau;
-- p_exclude: bỏ các câu này và mọi bản trùng của chúng. So độ dài hình thay vì nội dung hình để khỏi đọc dữ liệu lớn.
create or replace function app.pool(u app.users, p_subject bigint, p_grade int, p_exclude bigint[] default '{}')
returns table (id bigint, topic_id bigint, lesson_id bigint, type text, level int, used bigint)
language sql stable set search_path = app, pg_temp as $$
  select z.*, (select count(*) from exam_questions eq where eq.question_id = z.id) from (
    select min(q.id) id, q.topic_id, q.lesson_id, q.type, q.level from questions q
     where not q.archived and q.subject_id = p_subject and q.grade = p_grade and q.topic_id is not null
       and (q.owner_id = u.id or q.shared) -- quản trị viên cũng cần giáo viên ra câu đồng ý chia sẻ
     group by q.topic_id, q.lesson_id, q.type, q.level, q.content, q.options, octet_length(q.image)
    having not bool_or(q.id = any(p_exclude))) z $$;

-- Số câu đang có trong ngân hàng, để đối chiếu khi lập ma trận
create or replace function public.question_pool(p_token text, p_subject bigint, p_grade int) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher');
begin
  return (select coalesce(jsonb_agg(z), '[]') from (select topic_id, lesson_id, type, level, count(*) n from pool(u, p_subject, p_grade) group by 1, 2, 3, 4) z);
end $$;

create or replace function public.list_blueprints(p_token text) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher');
begin
  return (select coalesce(jsonb_agg(to_jsonb(b) - 'owner_id' || jsonb_build_object('subject', s.name, 'owner', o.full_name,
      'mine', b.owner_id = u.id or u.role = 'admin') order by b.updated_at desc, b.id desc), '[]')
    from blueprints b join subjects s on s.id = b.subject_id join users o on o.id = b.owner_id
    where b.owner_id = u.id or b.shared or u.role = 'admin');
end $$;

create or replace function public.save_blueprint(p_token text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); d jsonb := p_data; v_id bigint := (p_data->>'id')::bigint; sid bigint := (p_data->>'subject_id')::bigint; g int := (p_data->>'grade')::int;
begin
  if coalesce(trim(d->>'name'), '') = '' then raise exception 'Chưa nhập tên ma trận.'; end if;
  if length(trim(d->>'name')) > 200 then raise exception 'Tên ma trận dài quá 200 ký tự.'; end if;
  if (d->>'duration_min')::int not between 1 and 300 then raise exception 'Thời gian làm bài cần từ 1 đến 300 phút.'; end if;
  if least((d->>'pts_mcq')::numeric, (d->>'pts_tf')::numeric, (d->>'pts_short')::numeric) <= 0 then raise exception 'Điểm mỗi câu phải lớn hơn 0.'; end if;
  perform check_items(sid, g, d->'items');
  if v_id is null then insert into blueprints(owner_id, name, subject_id, grade) values (u.id, trim(d->>'name'), sid, g) returning id into v_id;
  elsif not exists (select 1 from blueprints where id = v_id and (owner_id = u.id or u.role = 'admin')) then raise exception 'Bạn chỉ sửa được ma trận của mình.'; end if;
  update blueprints set name = trim(d->>'name'), subject_id = sid, grade = g, duration_min = coalesce((d->>'duration_min')::int, duration_min),
    pts_mcq = coalesce((d->>'pts_mcq')::numeric, pts_mcq), pts_tf = coalesce((d->>'pts_tf')::numeric, pts_tf), pts_short = coalesce((d->>'pts_short')::numeric, pts_short),
    items = d->'items', shared = coalesce((d->>'shared')::boolean, false), updated_at = now() where id = v_id;
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.delete_blueprint(p_token text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher');
begin
  delete from blueprints where id = p_id and (owner_id = u.id or u.role = 'admin');
  if not found then raise exception 'Bạn chỉ xóa được ma trận của mình.'; end if;
  return '{}';
end $$;

-- Bốc ngẫu nhiên câu hỏi theo ma trận. Dòng ghi rõ bài học được bốc trước, dòng cả chủ đề bốc sau trong phần còn lại,
-- nhờ vậy hễ ngân hàng đủ câu thì luôn bốc đủ. p_fresh: ưu tiên câu ít dùng trong các đề đã có.
create or replace function public.draw_questions(p_token text, p_subject bigint, p_grade int, p_items jsonb, p_exclude jsonb default '[]', p_fresh boolean default true) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); ex bigint[] := array(select x::bigint from jsonb_array_elements_text(p_exclude) x);
  a bigint[]; b bigint[]; total int;
begin
  perform check_items(p_subject, p_grade, p_items);
  select coalesce(sum(need), 0) into total from blueprint_need(p_items);
  if total = 0 then raise exception 'Ma trận chưa đặt số câu ở ô nào.'; end if;
  a := array(select z.id from (
    select p.id, n.need, row_number() over (partition by p.lesson_id, p.type, p.level order by case when p_fresh then p.used end, random()) r
      from pool(u, p_subject, p_grade, ex) p join blueprint_need(p_items) n on n.lesson_id = p.lesson_id and n.type = p.type and n.level = p.level) z where z.r <= z.need);
  b := array(select z.id from (
    select p.id, n.need, row_number() over (partition by p.topic_id, p.type, p.level order by case when p_fresh then p.used end, random()) r
      from pool(u, p_subject, p_grade, ex) p join blueprint_need(p_items) n on n.lesson_id is null and n.topic_id = p.topic_id and n.type = p.type and n.level = p.level
     where p.id <> all(a)) z where z.r <= z.need);
  return jsonb_build_object('need', total, 'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'type', q.type, 'content', q.content, 'image', q.image, 'pic', q.pic,
      'options', q.options, 'answer', q.answer, 'explanation', q.explanation, 'topic_id', q.topic_id, 'topic', topic_name(q.topic_id),
      'lesson_id', q.lesson_id, 'lesson', lesson_name(q.lesson_id), 'level', q.level) order by array_position(array['mcq','tf','short'], q.type), q.level, random()), '[]')
    from questions q where q.id = any(a || b)));
end $$;

-- =====================================================================
--  API: ĐỀ THI
-- =====================================================================
create or replace function public.list_exams(p_token text) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher');
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'code', e.code, 'title', e.title, 'kind', e.kind,
      'subject', s.name, 'grade', e.grade, 'duration_min', e.duration_min, 'status', e.status, 'opens_at', e.opens_at,
      'closes_at', e.closes_at, 'owner', o.full_name,
      'questions', (select count(*) from exam_questions where exam_id = e.id),
      'attempts', (select count(*) from attempts where exam_id = e.id),
      'room', (select id from rooms where exam_id = e.id and state <> 'done'),
      'classes', (select coalesce(jsonb_agg(c.name order by c.name), '[]') from exam_classes ec join classes c on c.id = ec.class_id where ec.exam_id = e.id)
    ) order by e.id desc), '[]')
    from exams e join subjects s on s.id = e.subject_id join users o on o.id = e.owner_id
    where e.owner_id = u.id or u.role = 'admin');
end $$;

create or replace function public.get_exam(p_token text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); e app.exams := app.own_exam(u, p_id);
begin
  return to_jsonb(e) || jsonb_build_object(
    'subject', (select name from subjects where id = e.subject_id),
    'has_attempts', exists (select 1 from attempts where exam_id = e.id),
    'rooms', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'state', r.state, 'opened_at', r.opened_at,
        'n', (select count(*) from attempts where room_id = r.id)) order by r.id desc), '[]') from rooms r where r.exam_id = e.id),
    'class_ids', (select coalesce(jsonb_agg(class_id), '[]') from exam_classes where exam_id = e.id),
    'class_names', (select coalesce(jsonb_agg(c.name order by c.name), '[]') from exam_classes ec join classes c on c.id = ec.class_id where ec.exam_id = e.id),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'type', q.type, 'content', q.content, 'image', q.image, 'pic', q.pic,
        'options', q.options, 'answer', q.answer, 'explanation', q.explanation, 'topic_id', q.topic_id, 'topic', topic_name(q.topic_id), 'lesson_id', q.lesson_id, 'lesson', lesson_name(q.lesson_id), 'level', q.level) order by eq.position), '[]')
      from exam_questions eq join questions q on q.id = eq.question_id where eq.exam_id = e.id));
end $$;

create or replace function public.save_exam(p_token text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); v_id bigint := (p_data->>'id')::bigint; e app.exams;
  qids bigint[] := array(select x::bigint from jsonb_array_elements_text(coalesce(p_data->'question_ids','[]')) x);
  cur bigint[]; d jsonb := p_data;
begin
  if coalesce(trim(d->>'title'),'') = '' then raise exception 'Chưa nhập tên đề thi.'; end if;
  if d->>'subject_id' is null then raise exception 'Chưa chọn môn học.'; end if;
  if (d->>'closes_at')::timestamptz <= (d->>'opens_at')::timestamptz then raise exception 'Thời điểm đóng đề phải sau thời điểm mở đề.'; end if;
  if exists (select 1 from unnest(qids) x left join questions q on q.id = x
              where q.id is null or not (q.owner_id = u.id or q.shared
                or exists (select 1 from exam_questions where exam_id = v_id and question_id = x))) then
    raise exception 'Có câu hỏi đã bị xóa hoặc chưa được giáo viên ra câu chia sẻ.'; end if;

  if v_id is null then
    insert into exams(owner_id, code, title, subject_id) values (u.id, new_code(), trim(d->>'title'), (d->>'subject_id')::bigint) returning * into e;
    v_id := e.id;
  else e := own_exam(u, v_id); end if;

  update exams set title = trim(d->>'title'), description = trim(coalesce(d->>'description','')),
    kind = coalesce(d->>'kind', e.kind), subject_id = (d->>'subject_id')::bigint, grade = coalesce((d->>'grade')::int, e.grade),
    duration_min = coalesce((d->>'duration_min')::int, e.duration_min),
    opens_at = (d->>'opens_at')::timestamptz, closes_at = (d->>'closes_at')::timestamptz,
    shuffle_questions = coalesce((d->>'shuffle_questions')::boolean, e.shuffle_questions),
    shuffle_options = coalesce((d->>'shuffle_options')::boolean, e.shuffle_options),
    max_attempts = coalesce((d->>'max_attempts')::int, e.max_attempts), show_result = coalesce(d->>'show_result', e.show_result),
    pts_mcq = coalesce((d->>'pts_mcq')::numeric, e.pts_mcq), pts_tf = coalesce((d->>'pts_tf')::numeric, e.pts_tf),
    pts_short = coalesce((d->>'pts_short')::numeric, e.pts_short),
    guard = coalesce((d->>'guard')::boolean, e.guard), max_leaves = coalesce((d->>'max_leaves')::int, e.max_leaves)
  where id = v_id;

  delete from exam_classes where exam_id = v_id;
  insert into exam_classes select v_id, x::bigint from jsonb_array_elements_text(coalesce(d->'class_ids','[]')) x;

  cur := array(select question_id from exam_questions where exam_id = v_id order by position);
  if cur is distinct from qids then
    if exists (select 1 from attempts where exam_id = v_id) then raise exception 'Đề đã có học sinh làm nên không thay đổi được danh sách câu hỏi.'; end if;
    if e.status = 'open' and cardinality(qids) = 0 then raise exception 'Đề đang mở phải có ít nhất một câu hỏi.'; end if;
    delete from exam_questions where exam_id = v_id;
    insert into exam_questions select v_id, x, n from unnest(qids) with ordinality t(x, n);
  end if;
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.set_exam_status(p_token text, p_id bigint, p_status text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); e app.exams := app.own_exam(u, p_id);
begin
  if p_status = 'open' and not exists (select 1 from exam_questions where exam_id = e.id) then raise exception 'Đề chưa có câu hỏi nào.'; end if;
  if p_status = 'open' and e.closes_at <= now() then raise exception 'Thời điểm đóng đề đã qua. Hãy sửa lại thời gian trước khi mở.'; end if;
  update exams set status = p_status where id = e.id;
  if p_status <> 'open' then -- đóng đề = thu tất cả bài đang làm, kết thúc luôn phòng thi trực tiếp nếu có
    perform sweep(e.id, true);
    delete from rooms where exam_id = e.id and state = 'lobby';
    update rooms set state = 'done' where exam_id = e.id and state = 'run';
  end if;
  return '{}';
end $$;

create or replace function public.delete_exam(p_token text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); e app.exams := app.own_exam(u, p_id);
begin delete from exams where id = e.id; return '{}'; end $$;

create or replace function public.duplicate_exam(p_token text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); e app.exams := app.own_exam(u, p_id); n bigint;
begin
  if e.owner_id <> u.id and exists (select 1 from exam_questions eq join questions q on q.id = eq.question_id where eq.exam_id = e.id and q.owner_id <> u.id and not q.shared) then
    raise exception 'Đề này có câu hỏi chưa được giáo viên chia sẻ nên không nhân bản được. Hãy xin chia sẻ các câu đó trước.'; end if;
  insert into exams(owner_id, code, title, description, kind, subject_id, grade, duration_min, shuffle_questions, shuffle_options,
                    max_attempts, show_result, pts_mcq, pts_tf, pts_short, guard, max_leaves)
  values (u.id, new_code(), left(e.title,190) || ' (bản sao)', e.description, e.kind, e.subject_id, e.grade, e.duration_min, e.shuffle_questions,
          e.shuffle_options, e.max_attempts, e.show_result, e.pts_mcq, e.pts_tf, e.pts_short, e.guard, e.max_leaves) returning id into n;
  insert into exam_questions select n, question_id, position from exam_questions where exam_id = e.id;
  return jsonb_build_object('id', n);
end $$;

-- Theo dõi trực tiếp + bảng điểm
create or replace function public.exam_results(p_token text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); e app.exams := app.own_exam(u, p_id);
begin
  perform sweep(e.id);
  return jsonb_build_object('server_now', clock_timestamp(),
    'exam', jsonb_build_object('id', e.id, 'title', e.title, 'code', e.code, 'status', e.status, 'duration_min', e.duration_min,
      'opens_at', e.opens_at, 'closes_at', e.closes_at, 'guard', e.guard, 'max_leaves', e.max_leaves, 'subject', (select name from subjects where id = e.subject_id),
      'questions', (select count(*) from exam_questions where exam_id = e.id)),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'student_id', us.id, 'full_name', us.full_name, 'username', us.username,
        'class', c.name, 'no', a.no, 'started_at', a.started_at, 'submitted_at', a.submitted_at, 'deadline', a.deadline, 'score', a.score,
        'answered', (select count(*) from jsonb_object_keys(a.answers)), 'blur_count', a.blur_count, 'forced', a.forced) order by c.name, us.full_name, a.no), '[]')
      from attempts a join users us on us.id = a.student_id left join classes c on c.id = us.class_id where a.exam_id = e.id),
    'absent', (select coalesce(jsonb_agg(jsonb_build_object('full_name', us.full_name, 'username', us.username, 'class', c.name) order by c.name, us.full_name), '[]')
      from exam_classes ec join users us on us.class_id = ec.class_id and us.role = 'student' and us.is_active join classes c on c.id = ec.class_id
      where ec.exam_id = e.id and not exists (select 1 from attempts where exam_id = e.id and student_id = us.id)));
end $$;

create or replace function public.exam_stats(p_token text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); e app.exams := app.own_exam(u, p_id);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'type', q.type, 'content', q.content, 'topic', topic_name(q.topic_id), 'lesson', lesson_name(q.lesson_id), 'level', q.level,
      'position', eq.position, 'n', st.n, 'avg', st.avg, 'full', st.full_n, 'blank', st.blank) order by eq.position), '[]')
    from exam_questions eq join questions q on q.id = eq.question_id
    cross join lateral (select count(*) n, round(avg((a.detail->>(q.id::text))::numeric), 3) avg,
        count(*) filter (where (a.detail->>(q.id::text))::numeric = 1) full_n,
        count(*) filter (where not a.answers ? q.id::text) blank
      from attempts a where a.exam_id = e.id and a.submitted_at is not null) st
    where eq.exam_id = e.id);
end $$;

create or replace function public.regrade_exam(p_token text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); e app.exams := app.own_exam(u, p_id); r record; n int := 0;
begin
  for r in select id from attempts where exam_id = e.id and submitted_at is not null loop perform grade(r.id); n := n + 1; end loop;
  return jsonb_build_object('count', n);
end $$;

create or replace function public.delete_attempt(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); x bigint;
begin
  select exam_id into x from attempts where id = p_id;
  perform own_exam(u, x);
  delete from attempts where id = p_id;
  return '{}';
end $$;

-- Cho vào làm lại: giữ câu đã làm, số lần rời màn hình tính lại từ đầu. p_deadline: hạn mới nếu được bù giờ
drop function if exists app.let_back(uuid);
create or replace function app.let_back(p_id uuid, p_deadline timestamptz default null) returns void language sql set search_path = app, pg_temp as $$
  update attempts set submitted_at = null, score = null, detail = null, forced = false, blur_count = 0,
    entry = null, out_at = null, ask_at = null, ask_why = null, ask_no = false, back_count = back_count + 1,
    bonus_secs = bonus_secs + coalesce(greatest(0, extract(epoch from p_deadline - deadline)::int), 0), deadline = coalesce(p_deadline, deadline) where id = p_id $$;

-- Mở lại bài bị thu do rời màn hình (thu nhầm, máy trục trặc): giữ câu đã làm, đồng hồ vẫn chạy theo giờ cũ
create or replace function public.reopen_attempt(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); a app.attempts; e app.exams;
begin
  select * into a from attempts where id = p_id for update;
  e := own_exam(u, a.exam_id);
  if a.submitted_at is null or not a.forced then raise exception 'Chỉ mở lại được bài bị thu do rời màn hình.'; end if;
  if e.status <> 'open' or a.deadline <= now() then raise exception 'Bài đã hết giờ hoặc đề đã đóng nên không mở lại được.'; end if;
  if exists (select 1 from attempts where exam_id = a.exam_id and student_id = a.student_id and submitted_at is null) then
    raise exception 'Học sinh đang làm một lượt khác của đề này.'; end if;
  perform let_back(p_id);
  return '{}';
end $$;

-- =====================================================================
--  API: THI TRỰC TIẾP TRÊN LỚP
-- =====================================================================
create or replace function app.own_room(u app.users, p_room bigint) returns app.rooms
language plpgsql stable set search_path = app, pg_temp as $$
declare r app.rooms;
begin
  select rm.* into r from rooms rm join exams e on e.id = rm.exam_id where rm.id = p_room and (e.owner_id = u.id or u.role = 'admin');
  if r.id is null then raise exception 'Không tìm thấy phòng thi. Có thể phòng đã được đóng.'; end if;
  return r;
end $$;

-- Mở phòng chờ. Từ lúc này học sinh vào bằng mã hoặc QR sẽ chờ đến khi giáo viên bấm bắt đầu.
create or replace function public.open_room(p_token text, p_exam bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); e app.exams := app.own_exam(u, p_exam); r bigint;
begin
  perform 1 from exams where id = e.id for update; -- bấm hai lần cũng chỉ có một phòng
  select id into r from rooms where exam_id = e.id and state <> 'done';
  if r is not null then return jsonb_build_object('id', r); end if;
  if not exists (select 1 from exam_questions where exam_id = e.id) then raise exception 'Đề chưa có câu hỏi nào.'; end if;
  if e.opens_at > now() then raise exception 'Đề chưa đến giờ mở. Hãy sửa lại thời gian mở đề trước.'; end if;
  if e.closes_at <= now() then raise exception 'Thời điểm đóng đề đã qua. Hãy sửa lại thời gian trước khi mở phòng.'; end if;
  perform sweep(e.id);
  if exists (select 1 from attempts where exam_id = e.id and submitted_at is null) then
    raise exception 'Đang có học sinh làm đề này. Hãy đóng và thu bài, hoặc nhân bản đề rồi mở phòng ở bản mới.'; end if;
  insert into rooms(exam_id, prev_status) values (e.id, e.status) returning id into r;
  update exams set status = 'open' where id = e.id;
  return jsonb_build_object('id', r);
end $$;

create or replace function public.start_room(p_token text, p_room bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); r app.rooms := app.own_room(u, p_room);
begin
  if r.state = 'lobby' then
    if not exists (select 1 from room_members where room_id = r.id) then raise exception 'Chưa có học sinh nào vào phòng.'; end if;
    -- Cộng 5 giây để bù thời gian các máy nhận hiệu lệnh
    update rooms set state = 'run', started_at = now(), ends_at = (select least(now() + make_interval(mins => e.duration_min, secs => 5), e.closes_at) from exams e where e.id = r.exam_id)
     where id = r.id and state = 'lobby';
  end if;
  return '{}';
end $$;

-- Thu các bài còn lại rồi công bố. Đề mở riêng cho phòng thì đóng lại để không ai vào làm sau.
create or replace function app.finish_room(p_room bigint) returns void
language plpgsql set search_path = app, pg_temp as $$
declare r app.rooms; x record;
begin
  update rooms set state = 'done' where id = p_room and state = 'run' returning * into r;
  if r.id is null then return; end if;
  for x in select id from attempts where room_id = r.id and submitted_at is null for update loop perform finalize(x.id); end loop;
  if r.prev_status <> 'open' then update exams set status = 'closed' where id = r.exam_id; end if;
end $$;

-- Đang chờ: đóng phòng, trả đề về như cũ. Đang làm: thu bài và công bố kết quả.
create or replace function public.end_room(p_token text, p_room bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); r app.rooms := app.own_room(u, p_room);
begin
  if r.state = 'lobby' then
    delete from rooms where id = r.id and state = 'lobby';
    if found then update exams set status = r.prev_status where id = r.exam_id; end if;
  else perform finish_room(r.id); end if;
  return '{}';
end $$;

-- Hết giờ chung: thu bài của các em đã hết hạn riêng; em được bù giờ thì làm tiếp, em đang xin vào lại thì chờ giáo viên trả lời.
-- Không còn ai phải chờ mới công bố kết quả.
create or replace function app.close_due(p_room bigint) returns boolean
language plpgsql set search_path = app, pg_temp as $$
declare x record;
begin
  for x in select id from attempts a where room_id = p_room and submitted_at is null and deadline + interval '7 seconds' < now() and not is_waiting(a) for update loop perform finalize(x.id); end loop;
  if exists (select 1 from attempts a where room_id = p_room and (submitted_at is null or (forced and is_waiting(a)))) then return false; end if;
  perform finish_room(p_room);
  return true;
end $$;

-- Màn hình của giáo viên: ai đã vào, ai đang làm, điểm các bài đã nộp
create or replace function public.room_state(p_token text, p_room bigint) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); r app.rooms := app.own_room(u, p_room); e app.exams;
begin
  -- Hết giờ: chờ thêm vài giây cho các máy tự nộp rồi thu nốt
  if r.state = 'run' and now() > r.ends_at + interval '7 seconds' and close_due(r.id) then r.state := 'done'; end if;
  select * into e from exams where id = r.exam_id;
  return jsonb_build_object('id', r.id, 'state', r.state, 'started_at', r.started_at, 'ends_at', r.ends_at, 'opened_at', r.opened_at, 'server_now', clock_timestamp(),
    'exam', jsonb_build_object('id', e.id, 'title', e.title, 'code', e.code, 'duration_min', e.duration_min, 'subject', (select name from subjects where id = e.subject_id),
      'questions', (select count(*) from exam_questions where exam_id = e.id)),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', us.id, 'name', us.full_name, 'class', c.name, 'online', m.seen_at > now() - interval '15 seconds',
        'attempt', a.id, 'answered', (select count(*) from jsonb_object_keys(a.answers)), 'submitted_at', a.submitted_at, 'score', a.score, 'blur', a.blur_count, 'forced', a.forced,
        'lost', r.state = 'run' and a.entry is not null and a.submitted_at is null and m.seen_at < now() - interval '25 seconds',
        'out', a.out_at is not null and a.submitted_at is null, 'ask', a.ask_at, 'why', a.ask_why, 'back', a.back_count,
        'deadline', a.deadline, 'bonus', a.bonus_secs, 'away', case when a.ask_at is not null then greatest(0, extract(epoch from now() - coalesce(a.out_at, a.submitted_at))::int) end) order by m.joined_at, us.id), '[]')
      from room_members m join users us on us.id = m.student_id left join classes c on c.id = us.class_id
      left join attempts a on a.room_id = r.id and a.student_id = m.student_id where m.room_id = r.id),
    'absent', case when r.state = 'done' then '[]' else (select coalesce(jsonb_agg(us.full_name order by c.name, us.full_name), '[]')
      from exam_classes ec join users us on us.class_id = ec.class_id and us.role = 'student' and us.is_active join classes c on c.id = ec.class_id
      where ec.exam_id = e.id and not exists (select 1 from room_members where room_id = r.id and student_id = us.id)) end);
end $$;

-- Trả lời các em xin vào làm lại. p_ids: danh sách bài làm; trống: mọi em đang xin.
-- p_bonus: số phút bù; -1: bù đúng thời gian từ lúc ra ngoài đến lúc được cho vào. Không bù quá giờ đóng đề.
drop function if exists public.answer_return(text, bigint, boolean, jsonb);
create or replace function public.answer_return(p_token text, p_room bigint, p_ok boolean, p_ids jsonb default null, p_bonus int default 0) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher'); r app.rooms := app.own_room(u, p_room); x app.attempts; n int := 0; due timestamptz; shut timestamptz;
begin
  if p_ok is null then raise exception 'Chưa chọn cho vào hay không.'; end if;
  if p_bonus is null or p_bonus not between -1 and 120 then raise exception 'Số phút bù giờ không hợp lệ.'; end if;
  if r.state <> 'run' then raise exception 'Lượt thi đã kết thúc nên không cho vào lại được.'; end if;
  select closes_at into shut from exams where id = r.exam_id;
  for x in select * from attempts where room_id = r.id and (ask_at is not null or (p_ids is not null and out_at is not null)) and (submitted_at is null or forced)
      and (p_ids is null or to_jsonb(id::text) <@ p_ids) for update loop
    if p_ok then
      due := case when p_bonus < 0 then x.deadline + greatest(interval '0', now() - coalesce(x.out_at, x.submitted_at, now()))
                  when p_bonus > 0 then greatest(x.deadline, now()) + make_interval(mins => p_bonus) else x.deadline end;
      due := greatest(x.deadline, least(due, shut));
      if due <= now() then raise exception 'Đã hết giờ làm bài. Hãy chọn bù giờ rồi mới cho vào lại, hoặc bấm Không để thu bài.'; end if;
      perform let_back(x.id, due);
    else update attempts set ask_at = null, ask_no = true where id = x.id; end if;
    n := n + 1;
  end loop;
  return jsonb_build_object('count', n);
end $$;

-- =====================================================================
--  API: HỌC SINH LÀM BÀI
-- =====================================================================
create or replace function app.exam_for(u app.users, p_code text) returns app.exams
language plpgsql stable set search_path = app, pg_temp as $$
declare e app.exams;
begin
  select * into e from exams where code = upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g')) and status <> 'draft';
  if e.id is null then raise exception 'Không tìm thấy bài kiểm tra với mã này. Hãy kiểm tra lại mã.'; end if;
  if exists (select 1 from exam_classes where exam_id = e.id)
     and not exists (select 1 from exam_classes where exam_id = e.id and class_id = u.class_id) then
    raise exception 'Bài kiểm tra này không dành cho lớp của em.'; end if;
  return e;
end $$;

create or replace function public.student_home(p_token text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'student'); r record;
begin
  for r in select id from attempts a where student_id = u.id and submitted_at is null and deadline + interval '60 seconds' < now() and not is_waiting(a) loop
    perform finalize(r.id); end loop;
  return jsonb_build_object(
    'practice', (select coalesce(jsonb_agg(jsonb_build_object('code', e.code, 'title', e.title, 'subject', s.name, 'duration_min', e.duration_min,
        'closes_at', e.closes_at, 'max_attempts', e.max_attempts,
        'questions', (select count(*) from exam_questions where exam_id = e.id),
        'used', (select count(*) from attempts where exam_id = e.id and student_id = u.id)) order by e.id desc), '[]')
      from exams e join subjects s on s.id = e.subject_id
      where e.kind = 'practice' and e.status = 'open' and (e.opens_at is null or e.opens_at <= now()) and (e.closes_at is null or e.closes_at > now())
        and exists (select 1 from exam_classes where exam_id = e.id and class_id = u.class_id)),
    'attempts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', e.title, 'code', e.code, 'subject', s.name, 'kind', e.kind, 'no', a.no,
        'started_at', a.started_at, 'submitted_at', a.submitted_at, 'deadline', a.deadline,
        'score', case when can_score(e) then a.score end, 'can_review', can_review(e)) order by a.started_at desc), '[]')
      from attempts a join exams e on e.id = a.exam_id join subjects s on s.id = e.subject_id where a.student_id = u.id));
end $$;

create or replace function public.exam_info(p_token text, p_code text) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'student'); e app.exams := app.exam_for(u, p_code);
begin
  return jsonb_build_object('code', e.code, 'title', e.title, 'description', e.description, 'kind', e.kind, 'duration_min', e.duration_min,
    'opens_at', e.opens_at, 'closes_at', e.closes_at, 'status', e.status, 'max_attempts', e.max_attempts, 'show_result', e.show_result, 'guard', e.guard, 'max_leaves', e.max_leaves,
    'server_now', clock_timestamp(), 'subject', (select name from subjects where id = e.subject_id),
    'teacher', (select full_name from users where id = e.owner_id),
    'counts', (select jsonb_object_agg(type, n) from (select q.type, count(*) n from exam_questions eq join questions q on q.id = eq.question_id where eq.exam_id = e.id group by q.type) z),
    'used', (select count(*) from attempts where exam_id = e.id and student_id = u.id),
    'room', (select jsonb_build_object('state', r.state, 'done', exists (select 1 from attempts where room_id = r.id and student_id = u.id and submitted_at is not null)) from rooms r where r.exam_id = e.id and r.state <> 'done'),
    -- Bài bị thu do rời màn hình trong lượt thi đang diễn ra: còn xin vào làm lại được
    'back', (select a.id from attempts a where a.exam_id = e.id and a.student_id = u.id and a.forced and a.submitted_at is not null and (a.deadline > now() or is_waiting(a)) and live_room(a) is not null),
    'open_attempt', (select id from attempts where exam_id = e.id and student_id = u.id and submitted_at is null and deadline > now()));
end $$;

-- Học sinh vào phòng chờ và hỏi lại vài giây một lần xem đã bắt đầu chưa. state trống: đề không có phòng nào.
create or replace function public.join_room(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'student'); e app.exams := app.exam_for(u, p_code); r app.rooms;
begin
  select * into r from rooms where exam_id = e.id and state <> 'done';
  if r.id is null then return jsonb_build_object('state', null); end if;
  if (select count(*) from attempts where exam_id = e.id and student_id = u.id and (submitted_at is not null or room_id is distinct from r.id)) >= e.max_attempts then
    raise exception 'Em đã dùng hết số lượt làm bài.'; end if;
  insert into room_members(room_id, student_id) values (r.id, u.id)
    on conflict (room_id, student_id) do update set seen_at = now() where room_members.seen_at < now() - interval '6 seconds'; -- bớt ghi khi cả lớp cùng hỏi
  return jsonb_build_object('state', r.state, 'count', (select count(*) from room_members where room_id = r.id));
end $$;

create or replace function public.start_attempt(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'student'); e app.exams := app.exam_for(u, p_code); a app.attempts; n int; lay jsonb; r app.rooms;
begin
  perform pg_advisory_xact_lock(hashtextextended(u.id::text || e.id::text, 0)); -- chống bấm "Bắt đầu" hai lần
  select * into a from attempts where exam_id = e.id and student_id = u.id and submitted_at is null;
  if a.id is not null then
    if a.deadline > now() then return attempt_payload(a.id); end if; -- vào lại bài đang làm
    perform finalize(a.id);
  end if;
  if e.status <> 'open' then raise exception 'Bài kiểm tra đã đóng.'; end if;
  if e.opens_at > now() then raise exception 'Bài kiểm tra chưa đến giờ mở.'; end if;
  if e.closes_at <= now() then raise exception 'Bài kiểm tra đã hết hạn làm.'; end if;
  select count(*) into n from attempts where exam_id = e.id and student_id = u.id;
  if n >= e.max_attempts then raise exception 'Em đã dùng hết số lượt làm bài.'; end if;
  select * into r from rooms where exam_id = e.id and state <> 'done';
  if r.id is not null then
    if r.state = 'lobby' then raise exception 'Hãy chờ thầy cô bấm bắt đầu.'; end if;
    if r.ends_at <= now() then raise exception 'Lượt thi trên lớp đã hết giờ.'; end if;
    if exists (select 1 from attempts where room_id = r.id and student_id = u.id) then raise exception 'Em đã nộp bài trong lượt thi này.'; end if;
    insert into room_members(room_id, student_id) values (r.id, u.id) on conflict do nothing;
  end if;

  select jsonb_agg(jsonb_build_object('q', x.id, 'o', x.perm) order by x.part, x.k) into lay from (
    select q.id, array_position(array['mcq','tf','short'], q.type) part,
      case when e.shuffle_questions then random() else eq.position end k,
      (select coalesce(jsonb_agg(i order by case when e.shuffle_options and not q.pic then random() else i end), '[]')
         from generate_series(0, jsonb_array_length(q.options) - 1) i) perm
    from exam_questions eq join questions q on q.id = eq.question_id where eq.exam_id = e.id) x;

  insert into attempts(exam_id, student_id, no, deadline, layout, room_id)
  values (e.id, u.id, n + 1, least(now() + make_interval(mins => e.duration_min), e.closes_at, r.ends_at), lay, r.id) returning * into a;
  return attempt_payload(a.id);
end $$;

create or replace function public.get_attempt(p_token text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'student');
begin
  if not exists (select 1 from attempts where id = p_id and student_id = u.id) then raise exception 'Không tìm thấy bài làm.'; end if;
  return attempt_payload(p_id);
end $$;

-- Mở bài để làm, cũng là tín hiệu "vẫn đang ở trong phòng" gửi vài giây một lần (p_full = false: không cần gửi lại đề).
-- Thi trực tiếp: mỗi lần mở trang là một khóa p_key khác nhau. Trang đầu tiên được nhận bài; mở lại bằng trang khác nghĩa là
-- đã ra khỏi phòng, phải xin và được giáo viên cho phép (let_back xóa khóa cũ) thì mới nhận được đề.
create or replace function public.enter_attempt(p_token text, p_id uuid, p_key text, p_full boolean default true, p_blur int default 0) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'student'); a app.attempts; room bigint; seen timestamptz;
begin
  select * into a from attempts where id = p_id and student_id = u.id for update;
  if a.id is null then raise exception 'Không tìm thấy bài làm.'; end if;
  room := live_room(a);
  if room is null or (a.submitted_at is not null and not a.forced) then
    return case when p_full then attempt_payload(a.id) else jsonb_build_object('submitted', a.submitted_at is not null) end; end if;
  if length(coalesce(p_key, '')) not between 8 and 60 then raise exception 'Trang làm bài không hợp lệ. Em hãy tải lại trang.'; end if;
  if a.deadline <= now() and a.submitted_at is null and a.entry is distinct from p_key and not is_waiting(a) then perform finalize(a.id); return jsonb_build_object('submitted', true); end if;
  if a.deadline <= now() and a.submitted_at is not null and not is_waiting(a) then return jsonb_build_object('submitted', true); end if;
  select seen_at into seen from room_members where room_id = room and student_id = u.id;
  update room_members set seen_at = now() where room_id = room and student_id = u.id;
  if a.submitted_at is null and a.out_at is null and (a.entry is null or a.entry = p_key) then
    if a.entry is null then update attempts set entry = p_key where id = a.id; end if;
    if not p_full then return jsonb_build_object('submitted', false); end if;
    return attempt_payload(a.id) || jsonb_build_object('questions', paper(a, false));
  end if;
  if a.submitted_at is null then
    -- Tính là ra ngoài từ tín hiệu cuối cùng của trang cũ, để bù giờ đúng khoảng máy hỏng
    update attempts set out_at = coalesce(out_at, greatest(started_at, least(now(), seen))), blur_count = greatest(blur_count, least(coalesce(p_blur, 0), 1000)) where id = a.id;
  end if;
  return jsonb_build_object('id', a.id, 'out', true, 'submitted', a.submitted_at is not null, 'forced', a.forced, 'asked', a.ask_at is not null, 'denied', a.ask_no,
    'title', (select title from exams where id = a.exam_id), 'deadline', a.deadline, 'server_now', clock_timestamp());
end $$;

create or replace function public.ask_return(p_token text, p_id uuid, p_why text default '') returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'student'); a app.attempts;
begin
  select * into a from attempts where id = p_id and student_id = u.id for update;
  if a.id is null then raise exception 'Không tìm thấy bài làm.'; end if;
  if live_room(a) is null or (a.deadline <= now() and not is_waiting(a)) then raise exception 'Lượt thi đã kết thúc nên không vào làm lại được.'; end if;
  if a.submitted_at is not null and not a.forced then raise exception 'Em đã nộp bài trong lượt thi này.'; end if;
  update attempts set ask_at = coalesce(ask_at, now()), ask_why = left(clean_name(p_why), 100), ask_no = false,
    out_at = case when a.submitted_at is null then coalesce(out_at, now()) end where id = a.id;
  return '{}';
end $$;

create or replace function app.store_answers(u app.users, p_id uuid, p_answers jsonb, p_blur int) returns app.attempts
language plpgsql set search_path = app, pg_temp as $$
declare a app.attempts;
begin
  select * into a from attempts where id = p_id and student_id = u.id for update;
  if a.id is null then raise exception 'Không tìm thấy bài làm.'; end if;
  if a.submitted_at is null and now() <= a.deadline + interval '60 seconds' and p_answers is not null then
    if jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 60000 then raise exception 'Dữ liệu bài làm không hợp lệ.'; end if;
    update attempts set answers = p_answers, saved_at = now(), blur_count = greatest(blur_count, coalesce(p_blur,0)),
      forced = exists (select 1 from exams e where e.id = exam_id and e.guard and e.max_leaves > 0 and greatest(blur_count, coalesce(p_blur,0)) >= e.max_leaves)
     where id = p_id returning * into a;
  end if;
  return a;
end $$;

create or replace function public.save_answers(p_token text, p_id uuid, p_answers jsonb, p_blur int default 0) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'student'); a app.attempts;
begin
  a := store_answers(u, p_id, p_answers, p_blur);
  if a.forced and a.submitted_at is null then perform finalize(p_id); end if; -- rời màn hình quá số lần: thu bài
  return jsonb_build_object('submitted', a.submitted_at is not null or a.forced, 'server_now', clock_timestamp());
end $$;

create or replace function public.submit_attempt(p_token text, p_id uuid, p_answers jsonb, p_blur int default 0) returns jsonb
language plpgsql security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'student');
begin
  perform store_answers(u, p_id, p_answers, p_blur);
  perform finalize(p_id); -- nộp lại lần hai không đổi kết quả
  return '{}';
end $$;

-- Học sinh xem bài của mình; giáo viên xem bài thuộc đề của mình
create or replace function public.get_review(p_token text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = app, extensions, pg_temp as $$
declare u app.users := app.auth(p_token, 'admin','teacher','student'); a app.attempts; e app.exams; st app.users; rev boolean; sc boolean; hold boolean;
begin
  select * into a from attempts where id = p_id;
  select * into e from exams where id = a.exam_id;
  if a.id is null or (u.role = 'student' and a.student_id <> u.id) or (u.role = 'teacher' and e.owner_id <> u.id) then
    raise exception 'Không tìm thấy bài làm.'; end if;
  if a.submitted_at is null then raise exception 'Bài làm chưa được nộp.'; end if;
  select * into st from users where id = a.student_id;
  -- Bị thu do rời màn hình mà lượt thi còn chạy: có thể được vào làm lại, nên chưa cho biết câu nào đúng, câu nào sai
  hold := u.role = 'student' and a.forced and (a.deadline > now() or is_waiting(a)) and live_room(a) is not null;
  rev := u.role <> 'student' or (can_review(e) and not hold); sc := u.role <> 'student' or (can_score(e) and not hold);
  return jsonb_build_object('id', a.id, 'title', e.title, 'code', e.code, 'subject', (select name from subjects where id = e.subject_id),
    'student', st.full_name, 'class', (select name from classes where id = st.class_id), 'no', a.no,
    'started_at', a.started_at, 'submitted_at', a.submitted_at, 'show_result', e.show_result, 'closes_at', e.closes_at,
    'answered', (select count(*) from jsonb_object_keys(a.answers)), 'total', jsonb_array_length(a.layout),
    'score', case when sc then a.score end,
    'pts', jsonb_build_object('mcq', e.pts_mcq, 'tf', e.pts_tf, 'short', e.pts_short),
    'blur_count', a.blur_count, 'forced', a.forced, 'full', rev, 'hold', hold,
    'questions', case when rev then paper(a, true) when hold then null when e.show_result = 'review_after_close' then paper_marks(a) end);
end $$;

-- ------------------------------------------------------------- QUYỀN GỌI
revoke all on schema app from public;
revoke all on all tables in schema app from public;
revoke all on all functions in schema app from public;
do $$
declare f record;
  api text[] := array['login','me','logout','change_password','list_users','save_user','import_users','reset_password','delete_user','catalog','add_topics','rename_topic','delete_topic','add_lessons','rename_lesson','delete_lesson',
    'question_pool','list_blueprints','save_blueprint','delete_blueprint','draw_questions',
    'save_class','delete_class','save_subject','delete_subject','dashboard','list_questions','save_questions','assign_questions','question_ids','share_questions','answer_share','delete_questions','delete_question','list_exams',
    'get_exam','save_exam','set_exam_status','delete_exam','duplicate_exam','exam_results','exam_stats','regrade_exam','delete_attempt','reopen_attempt',
    'open_room','start_room','end_room','room_state','join_room','answer_return','enter_attempt','ask_return',
    'student_home','exam_info','start_attempt','get_attempt','save_answers','submit_attempt','get_review'];
begin
  execute 'revoke all on schema app from anon, authenticated';
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = any(api) loop
    execute format('revoke all on function %s from public', f.sig);
    execute format('grant execute on function %s to anon, authenticated', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
