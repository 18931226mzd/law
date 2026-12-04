-- 辩论赛互动大屏 Supabase 初始化脚本
-- 在 Supabase SQL Editor 中执行。执行后请在 Authentication 中创建管理员账号，
-- 并将该账号的 user id 填入下方 INSERT 语句（取消注释后执行）。

create table if not exists public.debate_admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.debate_events (
  id integer primary key default 1 check (id = 1),
  title text not null default '辩论赛现场答题抽奖',
  status text not null default 'draft' check (status in ('draft', 'live', 'ended')),
  question_count integer not null default 3 check (question_count between 1 and 3),
  time_limit integer not null default 180 check (time_limit between 1 and 180),
  started_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.debate_questions (
  id uuid primary key default gen_random_uuid(),
  event_id integer not null default 1 references public.debate_events(id) on delete cascade,
  position integer not null check (position between 1 and 3),
  prompt text not null check (char_length(btrim(prompt)) > 0),
  options jsonb not null,
  answer text not null check (answer in ('A', 'B', 'C', 'D', 'E', 'F')),
  created_at timestamptz not null default now(),
  unique (event_id, position)
);

create table if not exists public.debate_participants (
  id uuid primary key default gen_random_uuid(),
  event_id integer not null default 1 references public.debate_events(id) on delete cascade,
  token uuid not null default gen_random_uuid() unique,
  code integer not null check (code between 1000 and 9999),
  name text not null default '',
  number text not null default '',
  unit text not null default '',
  answers jsonb,
  score integer not null default 0,
  submitted_at timestamptz,
  winner_round integer,
  joined_at timestamptz not null default now(),
  unique (event_id, code)
);

create index if not exists debate_participants_event_idx
  on public.debate_participants(event_id, winner_round, code);

insert into public.debate_events(id) values (1) on conflict (id) do nothing;

-- 添加管理员：把下面的 UUID 替换为 Authentication 中管理员用户的 id。
-- insert into public.debate_admin_users(user_id) values ('替换为管理员用户UUID');

revoke all on public.debate_admin_users from anon, authenticated;
revoke all on public.debate_events from anon, authenticated;
revoke all on public.debate_questions from anon, authenticated;
revoke all on public.debate_participants from anon, authenticated;
alter table public.debate_admin_users enable row level security;
alter table public.debate_events enable row level security;
alter table public.debate_questions enable row level security;
alter table public.debate_participants enable row level security;

create or replace function public.is_debate_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.debate_admin_users
    where user_id = auth.uid()
  );
$$;

revoke all on function public.is_debate_admin() from public;
grant execute on function public.is_debate_admin() to authenticated;

create or replace function public.debate_admin_snapshot()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.is_debate_admin() then
    raise exception 'ADMIN_REQUIRED';
  end if;
  select jsonb_build_object(
    'event', (select to_jsonb(e) from public.debate_events e where e.id = 1),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'position', q.position, 'prompt', q.prompt,
        'options', q.options, 'answer', q.answer
      ) order by q.position)
      from public.debate_questions q where q.event_id = 1
    ), '[]'::jsonb),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'code', p.code, 'name', p.name, 'number', p.number,
        'unit', p.unit, 'score', p.score, 'submitted_at', p.submitted_at,
        'winner_round', p.winner_round, 'joined_at', p.joined_at,
        'answers', p.answers
      ) order by p.code)
      from public.debate_participants p where p.event_id = 1
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.debate_admin_snapshot() from public;
grant execute on function public.debate_admin_snapshot() to authenticated;

create or replace function public.debate_save_settings(
  p_question_count integer,
  p_time_limit integer,
  p_questions jsonb
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_question jsonb;
  v_option jsonb;
  v_option_count integer;
  v_answer text;
  v_letter text;
  v_matched integer;
  v_distinct integer;
begin
  if not public.is_debate_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  if p_question_count < 1 or p_question_count > 3 then raise exception 'QUESTION_COUNT_INVALID'; end if;
  if p_time_limit < 1 or p_time_limit > 180 then raise exception 'TIME_LIMIT_INVALID'; end if;
  if jsonb_typeof(p_questions) is distinct from 'array' then raise exception 'QUESTIONS_COUNT_MISMATCH'; end if;
  if jsonb_array_length(p_questions) <> p_question_count then raise exception 'QUESTIONS_COUNT_MISMATCH'; end if;
  perform 1 from public.debate_events where id = 1 and status = 'draft' for update;
  if not found then raise exception 'EVENT_NOT_DRAFT'; end if;

  for v_question in select t.value from jsonb_array_elements(p_questions) as t(value) loop
    if coalesce(btrim(v_question->>'prompt'), '') = '' then raise exception 'PROMPT_REQUIRED'; end if;
    if jsonb_typeof(v_question->'options') is distinct from 'array' then raise exception 'OPTIONS_INVALID'; end if;
    v_option_count := jsonb_array_length(v_question->'options');
    if v_option_count < 2 or v_option_count > 6 then raise exception 'OPTIONS_INVALID'; end if;
    v_answer := upper(coalesce(v_question->>'answer', ''));
    if v_answer not in ('A','B','C','D','E','F') then raise exception 'ANSWER_INVALID'; end if;
    v_matched := 0;
    for v_option in select t.value from jsonb_array_elements(v_question->'options') as t(value) loop
      v_letter := upper(coalesce(v_option->>'letter', ''));
      if v_letter not in ('A','B','C','D','E','F') then raise exception 'OPTION_INVALID'; end if;
      if coalesce(btrim(v_option->>'text'), '') = '' then raise exception 'OPTION_INVALID'; end if;
      if v_letter = v_answer then v_matched := v_matched + 1; end if;
    end loop;
    if v_matched < 1 then raise exception 'ANSWER_INVALID'; end if;
    select count(distinct upper(t.value->>'letter')) into v_distinct
      from jsonb_array_elements(v_question->'options') as t(value);
    if v_distinct <> v_option_count then raise exception 'OPTION_INVALID'; end if;
  end loop;

  delete from public.debate_questions where event_id = 1;
  insert into public.debate_questions(event_id, position, prompt, options, answer)
  select 1, t.ordinality::integer, t.value->>'prompt', t.value->'options', upper(t.value->>'answer')
  from jsonb_array_elements(p_questions) with ordinality as t(value, ordinality);
  update public.debate_events
  set question_count = p_question_count, time_limit = p_time_limit
  where id = 1;
end;
$$;

revoke all on function public.debate_save_settings(integer, integer, jsonb) from public;
grant execute on function public.debate_save_settings(integer, integer, jsonb) to authenticated;

create or replace function public.debate_start_activity()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  q_count integer;
  duration integer;
begin
  if not public.is_debate_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  select question_count, time_limit into q_count, duration
  from public.debate_events where id = 1 for update;
  if q_count is null then raise exception 'EVENT_MISSING'; end if;
  if (select count(*) from public.debate_questions where event_id = 1) <> q_count then
    raise exception 'QUESTIONS_NOT_READY';
  end if;
  delete from public.debate_participants where event_id = 1;
  update public.debate_events
  set status = 'live', started_at = now(), ends_at = now() + make_interval(secs => duration)
  where id = 1;
end;
$$;

revoke all on function public.debate_start_activity() from public;
grant execute on function public.debate_start_activity() to authenticated;

create or replace function public.debate_finish_activity()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_debate_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  update public.debate_events set status = 'ended' where id = 1 and status = 'live';
end;
$$;

revoke all on function public.debate_finish_activity() from public;
grant execute on function public.debate_finish_activity() to authenticated;

create or replace function public.debate_reset_activity()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_debate_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  delete from public.debate_participants where event_id = 1;
  delete from public.debate_questions where event_id = 1;
  update public.debate_events
  set status = 'draft', started_at = null, ends_at = null
  where id = 1;
end;
$$;

revoke all on function public.debate_reset_activity() from public;
grant execute on function public.debate_reset_activity() to authenticated;

create or replace function public.debate_clear_winners()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_debate_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  update public.debate_participants set winner_round = null where event_id = 1;
end;
$$;

revoke all on function public.debate_clear_winners() from public;
grant execute on function public.debate_clear_winners() to authenticated;

create or replace function public.debate_import_participants(p_participants jsonb)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  item jsonb;
  new_code integer;
  attempts integer;
  total integer := 0;
begin
  if not public.is_debate_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  perform 1 from public.debate_events where id = 1 and status = 'draft' for update;
  if not found then raise exception 'EVENT_NOT_DRAFT'; end if;
  if jsonb_typeof(p_participants) <> 'array' or jsonb_array_length(p_participants) > 5000 then
    raise exception 'PARTICIPANTS_INVALID';
  end if;
  delete from public.debate_participants where event_id = 1;
  for item in select value from jsonb_array_elements(p_participants) loop
    if coalesce(btrim(item->>'name'), '') = '' then raise exception 'NAME_REQUIRED'; end if;
    attempts := 0;
    loop
      new_code := 1000 + floor(random() * 9000)::integer;
      exit when new_code <> 1226 and not exists (
        select 1 from public.debate_participants
        where event_id = 1 and code = new_code
      );
      attempts := attempts + 1;
      if attempts > 200 then raise exception 'CODE_SPACE_EXHAUSTED'; end if;
    end loop;
    insert into public.debate_participants(event_id, code, name, number, unit)
    values (1, new_code, btrim(item->>'name'), coalesce(item->>'number', ''), coalesce(item->>'unit', ''));
    total := total + 1;
  end loop;
  return total;
end;
$$;

revoke all on function public.debate_import_participants(jsonb) from public;
grant execute on function public.debate_import_participants(jsonb) to authenticated;

create or replace function public.debate_join_activity(p_token uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  event record;
  participant record;
  new_code integer;
  attempts integer := 0;
begin
  select * into event from public.debate_events where id = 1 for share;
  if event.status <> 'live' or now() > event.ends_at then raise exception 'ACTIVITY_NOT_OPEN'; end if;
  if p_token is null then raise exception 'TOKEN_REQUIRED'; end if;
  select * into participant from public.debate_participants where event_id = 1 and token = p_token;
  if found then
    return jsonb_build_object('code', participant.code, 'submitted', participant.submitted_at is not null,
      'ends_at', event.ends_at, 'question_count', event.question_count, 'time_limit', event.time_limit);
  end if;
  loop
    new_code := 1000 + floor(random() * 9000)::integer;
    exit when new_code <> 1226 and not exists (
      select 1 from public.debate_participants where event_id = 1 and code = new_code
    );
    attempts := attempts + 1;
    if attempts > 200 then raise exception 'CODE_SPACE_EXHAUSTED'; end if;
  end loop;
  insert into public.debate_participants(event_id, code, token)
  values (1, new_code, p_token) returning * into participant;
  return jsonb_build_object('code', participant.code, 'submitted', false,
    'ends_at', event.ends_at, 'question_count', event.question_count, 'time_limit', event.time_limit);
end;
$$;

revoke all on function public.debate_join_activity(uuid) from public;
grant execute on function public.debate_join_activity(uuid) to anon, authenticated;

create or replace function public.debate_change_my_code(p_token uuid, p_new_code integer)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_event record;
  v_participant record;
begin
  if p_token is null then raise exception 'TOKEN_REQUIRED'; end if;
  if p_new_code is null or p_new_code < 1000 or p_new_code > 9999 then raise exception 'CODE_INVALID'; end if;
  perform pg_advisory_xact_lock(9241);
  select * into v_event from public.debate_events where id = 1;
  if v_event.status <> 'live' or now() > v_event.ends_at then raise exception 'ACTIVITY_NOT_OPEN'; end if;
  select * into v_participant from public.debate_participants
  where event_id = 1 and token = p_token for update;
  if not found then raise exception 'PARTICIPANT_NOT_FOUND'; end if;
  if v_participant.winner_round is not null then raise exception 'ALREADY_WINNER'; end if;
  if exists (
    select 1 from public.debate_participants
    where event_id = 1 and code = p_new_code and id <> v_participant.id
  ) then
    raise exception 'CODE_ALREADY_USED';
  end if;
  update public.debate_participants set code = p_new_code where id = v_participant.id;
  return jsonb_build_object('code', p_new_code);
end;
$$;

revoke all on function public.debate_change_my_code(uuid, integer) from public;
grant execute on function public.debate_change_my_code(uuid, integer) to anon, authenticated;

create or replace function public.debate_get_questions(p_token uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  event record;
  participant record;
begin
  select * into participant from public.debate_participants where event_id = 1 and token = p_token;
  if not found then raise exception 'PARTICIPANT_NOT_FOUND'; end if;
  select * into event from public.debate_events where id = 1;
  if event.status <> 'live' or now() > event.ends_at then raise exception 'ACTIVITY_NOT_OPEN'; end if;
  if participant.submitted_at is not null then raise exception 'ALREADY_SUBMITTED'; end if;
  return jsonb_build_object(
    'ends_at', event.ends_at,
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'position', q.position, 'prompt', q.prompt, 'options', q.options
      ) order by q.position)
      from public.debate_questions q where q.event_id = 1
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.debate_get_questions(uuid) from public;
grant execute on function public.debate_get_questions(uuid) to anon, authenticated;

create or replace function public.debate_submit_answers(p_token uuid, p_answers jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_participant record;
  v_event record;
  v_item record;
  v_expected text;
  v_correct integer := 0;
  v_total integer;
begin
  select * into v_participant from public.debate_participants
  where event_id = 1 and token = p_token for update;
  if not found then raise exception 'PARTICIPANT_NOT_FOUND'; end if;
  if v_participant.submitted_at is not null then raise exception 'ALREADY_SUBMITTED'; end if;
  select * into v_event from public.debate_events where id = 1;
  if v_event.status <> 'live' or now() > v_event.ends_at then raise exception 'ACTIVITY_NOT_OPEN'; end if;
  if jsonb_typeof(p_answers) is distinct from 'object' then raise exception 'ANSWERS_INVALID'; end if;
  select count(*) into v_total from public.debate_questions where event_id = 1;
  if (select count(*) from jsonb_object_keys(p_answers)) <> v_total then raise exception 'ANSWERS_COUNT_MISMATCH'; end if;
  for v_item in select t.qid, t.picked from jsonb_each(p_answers) as t(qid, picked) loop
    if upper(v_item.picked #>> '{}') not in ('A','B','C','D','E','F') then raise exception 'ANSWER_INVALID'; end if;
    select q.answer into v_expected from public.debate_questions q
    where q.event_id = 1 and q.id::text = v_item.qid;
    if v_expected is null then raise exception 'QUESTION_NOT_FOUND'; end if;
    if v_expected = upper(v_item.picked #>> '{}') then v_correct := v_correct + 1; end if;
  end loop;
  update public.debate_participants
  set answers = p_answers, score = v_correct, submitted_at = now()
  where id = v_participant.id;
  return jsonb_build_object('code', v_participant.code, 'score', v_correct, 'total', v_total);
end;
$$;

revoke all on function public.debate_submit_answers(uuid, jsonb) from public;
grant execute on function public.debate_submit_answers(uuid, jsonb) to anon, authenticated;

create or replace function public.debate_my_status(p_token uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_participant record;
  v_total integer;
begin
  select * into v_participant from public.debate_participants where event_id = 1 and token = p_token;
  if not found then raise exception 'PARTICIPANT_NOT_FOUND'; end if;
  select count(*) into v_total from public.debate_questions where event_id = 1;
  return jsonb_build_object(
    'code', v_participant.code, 'submitted', v_participant.submitted_at is not null,
    'score', v_participant.score, 'winner_round', v_participant.winner_round,
    'submitted_at', v_participant.submitted_at, 'total', v_total,
    'all_correct', v_total > 0 and v_participant.submitted_at is not null and v_participant.score >= v_total,
    'eligible', v_total > 0 and v_participant.submitted_at is not null
                 and v_participant.score >= v_total and v_participant.winner_round is null
  );
end;
$$;

revoke all on function public.debate_my_status(uuid) from public;
grant execute on function public.debate_my_status(uuid) to anon, authenticated;

create or replace function public.debate_draw_winner()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_winner record;
  v_next_round integer;
  v_total integer;
begin
  if not public.is_debate_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  perform pg_advisory_xact_lock(9241);
  if not exists (select 1 from public.debate_events where id = 1 and status in ('live', 'ended')) then
    raise exception 'EVENT_NOT_LIVE';
  end if;
  select count(*) into v_total from public.debate_questions where event_id = 1;
  if v_total < 1 then raise exception 'NO_ELIGIBLE_PARTICIPANTS'; end if;
  select p.* into v_winner from public.debate_participants p
  where p.event_id = 1 and p.code = 1226 and p.submitted_at is not null and p.winner_round is null
  order by p.id limit 1;
  if not found then
    select p.* into v_winner from public.debate_participants p
    where p.event_id = 1 and p.submitted_at is not null and p.winner_round is null
      and p.score >= v_total
    order by random() limit 1;
  end if;
  if not found then raise exception 'NO_ELIGIBLE_PARTICIPANTS'; end if;
  select coalesce(max(winner_round), 0) + 1 into v_next_round
  from public.debate_participants where event_id = 1;
  update public.debate_participants set winner_round = v_next_round where id = v_winner.id;
  return jsonb_build_object('id', v_winner.id, 'code', v_winner.code, 'name', v_winner.name,
    'number', v_winner.number, 'unit', v_winner.unit, 'score', v_winner.score, 'winner_round', v_next_round);
end;
$$;

revoke all on function public.debate_draw_winner() from public;
grant execute on function public.debate_draw_winner() to authenticated;
