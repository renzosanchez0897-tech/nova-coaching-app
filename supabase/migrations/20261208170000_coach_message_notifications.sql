-- =====================================================================
-- 20261208170000_coach_message_notifications.sql
-- A message from the coach writes a notification for the client, so the client sees a pop-up in the app. A message from
-- the client does not write one. The rest of send_message is unchanged.
-- Safe to run twice.
-- =====================================================================

begin;

create or replace function public.send_message(p_conversation_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cv public.conversations%rowtype;
  v_body text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into cv from public.conversations where id = p_conversation_id;
  if cv.id is null or not public.can_access_conversation(cv.id) then
    raise exception 'not_allowed';
  end if;
  v_body := btrim(coalesce(p_body, ''), ' ' || chr(9) || chr(10) || chr(13));
  if char_length(v_body) = 0 then
    raise exception 'message_required';
  end if;
  if char_length(v_body) > 5000 then
    raise exception 'message_too_long';
  end if;
  insert into public.messages (account_id, conversation_id, sender_id, body)
  values (cv.account_id, cv.id, auth.uid(), v_body)
  returning id into v_id;

  -- The sender is not this conversation's client, so it is the coach: the client gets a notification.
  if public.my_client_id() is distinct from cv.client_id then
    insert into public.notifications (account_id, client_id, kind, title, body, link)
    values (cv.account_id, cv.client_id, 'coach_message', 'New message from your coach', left(v_body, 140), '/app/messages');
  end if;

  return v_id;
end;
$$;

revoke execute on function public.send_message(uuid, text) from public, anon;
grant execute on function public.send_message(uuid, text) to authenticated;

commit;
