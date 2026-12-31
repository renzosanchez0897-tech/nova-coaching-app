-- Weight is in pounds by default. New accounts and new client preferences start in lb, and existing accounts move to lb too.
-- Each check-in and workout log keeps the unit it was saved in, so older entries are not converted.
alter table public.accounts alter column weight_unit set default 'lb';
alter table public.client_preferences alter column weight_unit set default 'lb';
alter table public.client_preferences alter column workout_weight_unit set default 'lb';
update public.accounts set weight_unit = 'lb' where weight_unit = 'kg';
