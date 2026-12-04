-- ============================================================
-- 辩论赛抽奖 Supabase 热修复 v4
-- 用法：把本文件【全部内容】复制到 Supabase SQL Editor，然后点 Run。
-- 成功标志：最后返回一行 hotfix_status = 'OK - debate hotfix v4 applied'。
-- 说明：只替换函数，不删除题目 / 参与者 / 中奖数据，不重置活动状态。
-- 本次变更：
--   1. 常规抽奖池只允许【全部答对】(score >= 题目总数) 且已提交、未中奖者；
--      测试编号 1226 提交后优先中奖，答题结束 (ended) 后仍可继续抽奖。
--   2. debate_my_status 返回 all_correct / eligible，供手机端区分结果文案。
--   3. 保留 v2 修复：去掉 IF 条件里的 CASE ... THEN（42601 语法错误）、
--      变量统一 v_ 前缀、修正 debate_submit_answers 遍历写法。
--   4. v4：保留测试编号 1226，随机分配永不使用；手机测试端可将本人编号改为 1226，
--      且 1226 的参与者已提交后会在下一轮抽奖中优先中奖。
-- ============================================================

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

do $$
declare
  v_participant record;
  v_new_code integer;
  v_attempts integer;
begin
  for v_participant in
    select id from public.debate_participants where event_id = 1 and code = 1226
  loop
    v_attempts := 0;
    loop
      v_new_code := 1000 + floor(random() * 9000)::integer;
      exit when v_new_code <> 1226 and not exists (
        select 1 from public.debate_participants where event_id = 1 and code = v_new_code
      );
      v_attempts := v_attempts + 1;
      if v_attempts > 200 then raise exception 'CODE_SPACE_EXHAUSTED'; end if;
    end loop;
    update public.debate_participants set code = v_new_code where id = v_participant.id;
  end loop;
end;
$$;

select 'OK - debate hotfix v4 applied' as hotfix_status;
