-- Pilot food aliases. Insert statements only. Run by the user, after approval, against the hosted database.
--
-- Replace the placeholder <PILOT-ACCOUNT-ID> with the owner account's id before you run this (in both inserts).
-- Each food id is a lookup by the library's source id. If a source id is not in the library, that statement fails
-- with "null value in column food_id" and nothing is written by it. Check the two foods first:
--   select source_id, name from public.foods where source_id in (
--     'library-4a0b3a7a-78ac-58b1-b507-9d28285555fe',  -- (cooked) White rice
--     'library-b3d5b3ac-c3b5-5c64-87a2-42e49db82f2f'   -- Clara de Ovo
--   );

insert into public.food_aliases (account_id, alias, food_id)
values (
  '<PILOT-ACCOUNT-ID>'::uuid,
  'cooked rice',
  (select id from public.foods where source_id = 'library-4a0b3a7a-78ac-58b1-b507-9d28285555fe')
);

insert into public.food_aliases (account_id, alias, food_id)
values (
  '<PILOT-ACCOUNT-ID>'::uuid,
  'egg white',
  (select id from public.foods where source_id = 'library-b3d5b3ac-c3b5-5c64-87a2-42e49db82f2f')
);
