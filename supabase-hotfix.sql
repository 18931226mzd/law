-- Supabase 热修复脚本（在 SQL Editor 中整段执行，不会删除任何现有数据）
-- 修复 1：debate_save_settings 中变量 opt 与 SQL 别名 opt 冲突，
--         导致保存设置时报错 column reference "opt" is ambiguous。
-- 修复 2：debate_submit_answers 循环变量类型错误及列名 value 引用，
--         避免真实答题提交时报错。
-- 执行后回到大屏重新点击「保存设置」即可。

create or replace function public.debate_save_settings(
  p_question_count integer,
  p_time_limit integer,
  p_questions jsonb
)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_debate_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  if p_question_count not between 1 and 3 then raise exception 'QUESTION_COUNT_INVALID'; end if;
  if p_time_limit not between 1 and 180 then raise exception 'TIME_LIMIT_INVALID'; end if;
  if coalesce(jsonb_typeof(p_questions), '') <> 'array'
     or case when jsonb_typeof(p_questions) = 'array'
             then jsonb_array_length(p_questions) else -1 end <> p_question_count then
    raise exception 'QUESTIONS_COUNT_MISMATCH';
  end if;
  perform 1 from public.debate_events where id = 1 and status = 'draft' for update;
  if not found then raise exception 'EVENT_NOT_DRAFT'; end if;

  if exists (
    select 1 from jsonb_array_elements(p_questions) as q(value)
    where coalesce(btrim(q.value->>'prompt'), '') = ''
  ) then raise exception 'PROMPT_REQUIRED'; end if;

  if exists (
    select 1 from jsonb_array_elements(p_questions) as q(value)
    where coalesce(jsonb_typeof(q.value->'options'), '') <> 'array'
       or case when jsonb_typeof(q.value->'options') = 'array'
               then jsonb_array_length(q.value->'options') else 0 end not between 2 and 6
  ) then raise exception 'OPTIONS_INVALID'; end if;

  if exists (
    select 1
    from jsonb_array_elements(p_questions) as q(value)
    cross join lateral jsonb_array_elements(q.value->'options') as o(value)
    where upper(coalesce(o.value->>'letter', '')) not in ('A','B','C','D','E','F')
       or coalesce(btrim(o.value->>'text'), '') = ''
  ) then raise exception 'OPTION_INVALID'; end if;

  if exists (
    select 1 from jsonb_array_elements(p_questions) as q(value)
    where upper(coalesce(q.value->>'answer', '')) not in ('A','B','C','D','E','F')
       or not exists (
            select 1 from jsonb_array_elements(q.value->'options') as o(value)
            where upper(coalesce(o.value->>'letter', '')) = upper(coalesce(q.value->>'answer', ''))
       )
  ) then raise exception 'ANSWER_INVALID'; end if;

  if exists (
    select 1 from jsonb_array_elements(p_questions) as q(value)
    where (select count(distinct upper(o.value->>'letter'))
           from jsonb_array_elements(q.value->'options') as o(value))
          <> jsonb_array_length(q.value->'options')
  ) then raise exception 'OPTION_INVALID'; end if;

  delete from public.debate_questions where event_id = 1;
  insert into public.debate_questions(event_id, position, prompt, options, answer)
  select 1, q.ordinality::integer, q.value->>'prompt', q.value->'options', upper(q.value->>'answer')
  from jsonb_array_elements(p_questions) with ordinality as q(value, ordinality);
  update public.debate_events
  set question_count = p_question_count, time_limit = p_time_limit
  where id = 1;
end;
$$;

revoke all on function public.debate_save_settings(integer, integer, jsonb) from public;
grant execute on function public.debate_save_settings(integer, integer, jsonb) to authenticated;

create or replace function public.debate_submit_answers(p_token uuid, p_answers jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  participant record;
  event record;
  correct_count integer := 0;
  item record;
  expected text;
  total integer;
begin
  select * into participant from public.debate_participants
  where event_id = 1 and token = p_token for update;
  if not found then raise exception 'PARTICIPANT_NOT_FOUND'; end if;
  if participant.submitted_at is not null then raise exception 'ALREADY_SUBMITTED'; end if;
  select * into event from public.debate_events where id = 1;
  if event.status <> 'live' or now() > event.ends_at then raise exception 'ACTIVITY_NOT_OPEN'; end if;
  if jsonb_typeof(p_answers) <> 'object' then raise exception 'ANSWERS_INVALID'; end if;
  select count(*) into total from public.debate_questions where event_id = 1;
  if (select count(*) from jsonb_object_keys(p_answers)) <> total then raise exception 'ANSWERS_COUNT_MISMATCH'; end if;
  for item in select je.key, je.value from jsonb_each(p_answers) as je(key, value) loop
    if upper(item.value #>> '{}') not in ('A','B','C','D','E','F') then raise exception 'ANSWER_INVALID'; end if;
    select q.answer into expected from public.debate_questions q
    where q.event_id = 1 and q.id::text = item.key;
    if expected is null then raise exception 'QUESTION_NOT_FOUND'; end if;
    if expected = upper(item.value #>> '{}') then correct_count := correct_count + 1; end if;
  end loop;
  update public.debate_participants
  set answers = p_answers, score = correct_count, submitted_at = now()
  where id = participant.id;
  return jsonb_build_object('code', participant.code, 'score', correct_count, 'total', total);
end;
$$;

revoke all on function public.debate_submit_answers(uuid, jsonb) from public;
grant execute on function public.debate_submit_answers(uuid, jsonb) to anon, authenticated;
