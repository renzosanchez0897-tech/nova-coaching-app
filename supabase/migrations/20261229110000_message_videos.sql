-- =====================================================================
-- 20261229110000_message_videos.sql
-- Screen recordings in Messages. A coach records their screen (Record, under Tools) and sends the video to one client.
-- The file goes to the private message-videos bucket, in the account's folder: <account_id>/<file id>.webm or .mp4.
-- The message points at it (video_path) and says how long it is (video_seconds). The app makes a signed address on the
-- server, for the coaches of the account and for the client whose thread it is in.
-- Limits, in the bucket and again in the app: 50 MB a file (the project's own cap), WebM or MP4, 5 minutes. The app removes
-- a video 14 days after it was sent, and an upload that was never sent, and stops at 600 MB of videos per account, so the
-- project's 1 GB of storage does not fill up.
-- Writers: send_video_message() (coaches only), delete_message() (sender, 15 minutes; now clears the video too).
-- Clients cannot send a video. Safe to run twice.
-- =====================================================================

begin;

-- 1. A message may now be a video, with or without words. A deleted message keeps neither.
alter table public.messages add column if not exists video_path text;
alter table public.messages add column if not exists video_seconds integer;

alter table public.messages drop constraint if exists messages_check;
alter table public.messages drop constraint if exists messages_check1;
alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages drop constraint if exists messages_deleted_empty_check;
alter table public.messages drop constraint if exists messages_video_check;
alter table public.messages add constraint messages_content_check
  check (deleted_at is not null or body is not null or video_path is not null);
alter table public.messages add constraint messages_deleted_empty_check
  check (deleted_at is null or (body is null and video_path is null and video_seconds is null));
alter table public.messages add constraint messages_video_check
  check ((video_path is null) = (video_seconds is null) and (video_seconds is null or video_seconds between 1 and 300));

-- One file belongs to one message, so deleting a message never takes away another client's video.
create unique index if not exists messages_video_path on public.messages (video_path) where video_path is not null;

-- 2. Bucket: private, 50 MB, WebM or MP4. The guard keeps this working where the bucket table has no such columns.
insert into storage.buckets (id, name, public) values ('message-videos', 'message-videos', false)
  on conflict (id) do update set public = false;

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    execute $sql$
      update storage.buckets set file_size_limit = 52428800 where id = 'message-videos'
    $sql$;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $sql$
      update storage.buckets set allowed_mime_types = array['video/mp4', 'video/webm'] where id = 'message-videos'
    $sql$;
  end if;
end;
$$;

-- 3. Storage rules. The coaches of the account add, read and remove files in the account's folder; no one replaces one.
--    A client reads only a file that a message in their own thread points at.
drop policy if exists message_videos_coach_read on storage.objects;
create policy message_videos_coach_read on storage.objects for select to authenticated
  using (bucket_id = 'message-videos' and public.is_coach_of(public.account_id_from_path(name)));

drop policy if exists message_videos_coach_insert on storage.objects;
create policy message_videos_coach_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'message-videos' and public.is_coach_of(public.account_id_from_path(name)));

drop policy if exists message_videos_coach_delete on storage.objects;
create policy message_videos_coach_delete on storage.objects for delete to authenticated
  using (bucket_id = 'message-videos' and public.is_coach_of(public.account_id_from_path(name)));

drop policy if exists message_videos_client_read on storage.objects;
create policy message_videos_client_read on storage.objects for select to authenticated
  using (bucket_id = 'message-videos' and exists (
    select 1
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
    where m.video_path = storage.objects.name and c.client_id = public.my_client_id()
  ));

-- 4. A coach sends a video that is already in the bucket, in the account's folder, and not sent before.
--    The words are optional. The client gets a notification, as with a written message from the coach.
create or replace function public.send_video_message(p_conversation_id uuid, p_video_path text, p_seconds integer, p_body text default null)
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
  if cv.id is null or not public.is_coach_of(cv.account_id) then
    raise exception 'not_allowed';
  end if;
  if p_video_path is null
     or p_video_path !~ ('^' || cv.account_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webm|mp4)$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'message-videos' and o.name = p_video_path) then
    raise exception 'video_not_found';
  end if;
  if exists (select 1 from public.messages m where m.video_path = p_video_path) then
    raise exception 'video_already_sent';
  end if;
  if p_seconds is null or p_seconds < 1 or p_seconds > 300 then
    raise exception 'video_too_long';
  end if;
  v_body := nullif(btrim(coalesce(p_body, ''), ' ' || chr(9) || chr(10) || chr(13)), '');
  if char_length(v_body) > 5000 then
    raise exception 'message_too_long';
  end if;

  insert into public.messages (account_id, conversation_id, sender_id, body, video_path, video_seconds)
  values (cv.account_id, cv.id, auth.uid(), v_body, p_video_path, p_seconds)
  returning id into v_id;

  insert into public.notifications (account_id, client_id, kind, title, body, link)
  values (cv.account_id, cv.client_id, 'coach_message', 'New video from your coach', coalesce(left(v_body, 140), 'Watch it in Messages.'), '/app/messages');

  return v_id;
end;
$$;

-- 5. Deleting a message within the 15 minutes now clears its video as well. The app then removes the file.
create or replace function public.delete_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.messages%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into m from public.messages where id = p_message_id;
  if m.id is null or m.sender_id <> auth.uid() or not public.can_access_conversation(m.conversation_id) then
    raise exception 'not_allowed';
  end if;
  if m.deleted_at is not null then
    raise exception 'not_found';
  end if;
  if now() - m.created_at > interval '15 minutes' then
    raise exception 'edit_window_closed';
  end if;
  update public.messages set body = null, video_path = null, video_seconds = null, deleted_at = now() where id = m.id;
end;
$$;

revoke execute on function public.send_video_message(uuid, text, integer, text) from public, anon;
grant execute on function public.send_video_message(uuid, text, integer, text) to authenticated;
revoke execute on function public.delete_message(uuid) from public, anon;
grant execute on function public.delete_message(uuid) to authenticated;

commit;
