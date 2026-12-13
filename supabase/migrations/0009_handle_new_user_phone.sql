-- 0009_handle_new_user_phone.sql
-- Keep the auth-provided phone when creating a profile (email signup can still
-- pass one through user metadata). Username support was added in 0008.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
begin
  insert into public.profiles (id, email, phone, full_name, username)
  values (
    new.id,
    new.email,
    coalesce(new.phone, nullif(btrim(new.raw_user_meta_data ->> 'phone'), '')),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    case when v_username ~ '^[a-z0-9_]{3,20}$' then v_username else null end
  );
  return new;
end;
$$;
