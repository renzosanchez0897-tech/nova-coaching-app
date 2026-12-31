-- =====================================================================
-- 20261221100000_exercise_videos_bucket.sql
-- Exercise clips in the coach's library. A coach uploads a short video for an exercise. The file goes to the
-- exercise-videos bucket, under the coach's own account folder. The bucket is public, so the clip can be played from its
-- address in the app and in a client's workout, the same as a link. Only the coaches of that account can add, replace or
-- remove a clip. Limits: 100 MB and video/mp4, video/quicktime or video/webm, in the bucket and in the app before upload.
-- =====================================================================

-- 1. Bucket: public, with the size and type limits. The guard keeps this working where the bucket table has no such columns.
insert into storage.buckets (id, name, public) values ('exercise-videos', 'exercise-videos', true)
  on conflict (id) do update set public = true;

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    execute $sql$
      update storage.buckets set file_size_limit = 104857600 where id = 'exercise-videos'
    $sql$;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $sql$
      update storage.buckets
         set allowed_mime_types = array['video/mp4', 'video/quicktime', 'video/webm']
       where id = 'exercise-videos'
    $sql$;
  end if;
end;
$$;

-- 2. Storage rules: the coaches of the account, in that account's folder. The public address needs no policy to play.
drop policy if exists exercise_videos_coach_read on storage.objects;
create policy exercise_videos_coach_read on storage.objects for select to authenticated
  using (bucket_id = 'exercise-videos' and public.is_coach_of(public.account_id_from_path(name)));

drop policy if exists exercise_videos_coach_insert on storage.objects;
create policy exercise_videos_coach_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'exercise-videos' and public.is_coach_of(public.account_id_from_path(name)));

drop policy if exists exercise_videos_coach_update on storage.objects;
create policy exercise_videos_coach_update on storage.objects for update to authenticated
  using (bucket_id = 'exercise-videos' and public.is_coach_of(public.account_id_from_path(name)))
  with check (bucket_id = 'exercise-videos' and public.is_coach_of(public.account_id_from_path(name)));

drop policy if exists exercise_videos_coach_delete on storage.objects;
create policy exercise_videos_coach_delete on storage.objects for delete to authenticated
  using (bucket_id = 'exercise-videos' and public.is_coach_of(public.account_id_from_path(name)));
