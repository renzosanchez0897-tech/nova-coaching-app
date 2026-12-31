-- =====================================================================
-- 20261208150000_exercise_videos.sql
-- The gym clips, cut to 10 seconds, are added to the exercise library. The files are in the app's public folder
-- (public/exercise-videos) and are served from the app's address, so the links are full https links.
--
-- Matched to library names:
--   Lying Hamstring Curl, Hip thrust, Hip Press, Abduction Machine, Adduction Chair.
-- Added to the account "renzo": RDL Machine (the library had no machine RDL with a clip).
--
-- The rows that already had a link now point to the new clip. The old links, in case they are wanted again:
--   Lying Hamstring Curl: https://www.youtube.com/shorts/MZZdgDdxZWg
-- Safe to run twice.
-- =====================================================================

begin;

update public.exercises
set video_url = 'https://novacoachingapp.vercel.app/exercise-videos/lying-hamstring-curl.mp4',
    thumbnail_url = 'https://novacoachingapp.vercel.app/exercise-videos/lying-hamstring-curl.jpg'
where id = '664ff3c3-31b3-537d-8348-cbbac6fa5c94';

update public.exercises
set video_url = 'https://novacoachingapp.vercel.app/exercise-videos/hip-thrust.mp4',
    thumbnail_url = 'https://novacoachingapp.vercel.app/exercise-videos/hip-thrust.jpg'
where id = 'acffe485-f986-40c8-977b-8f87d44e8383';

update public.exercises
set video_url = 'https://novacoachingapp.vercel.app/exercise-videos/hip-press.mp4',
    thumbnail_url = 'https://novacoachingapp.vercel.app/exercise-videos/hip-press.jpg'
where id = 'c51c6dd9-40ff-5dd8-bc07-7ffb1ec3903e';

update public.exercises
set video_url = 'https://novacoachingapp.vercel.app/exercise-videos/hip-abduction.mp4',
    thumbnail_url = 'https://novacoachingapp.vercel.app/exercise-videos/hip-abduction.jpg'
where id = '05cb2046-4f60-5e26-931c-536d9df4ab61';

update public.exercises
set video_url = 'https://novacoachingapp.vercel.app/exercise-videos/hip-adduction.mp4',
    thumbnail_url = 'https://novacoachingapp.vercel.app/exercise-videos/hip-adduction.jpg'
where id = '5e58ca81-060c-5373-b9ef-c26847a342fe';

-- The machine RDL, in the account "renzo" only.
insert into public.exercises (account_id, name, muscle_group, type, video_url, thumbnail_url, created_by)
select
  '1f81f689-2c55-4d56-9326-a764b7da8b74',
  'RDL Machine',
  'Legs',
  'strength',
  'https://novacoachingapp.vercel.app/exercise-videos/rdl-machine.mp4',
  'https://novacoachingapp.vercel.app/exercise-videos/rdl-machine.jpg',
  (select m.user_id from public.memberships m
    where m.account_id = '1f81f689-2c55-4d56-9326-a764b7da8b74' and m.role = 'owner' and m.status = 'active'
    limit 1)
where exists (select 1 from public.accounts a where a.id = '1f81f689-2c55-4d56-9326-a764b7da8b74')
  and not exists (
  select 1 from public.exercises x
  where x.account_id = '1f81f689-2c55-4d56-9326-a764b7da8b74' and lower(x.name) = 'rdl machine'
);

commit;
