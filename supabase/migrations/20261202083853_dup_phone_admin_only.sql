-- Subhendu 2026-12-02: only Admin may save a lead whose phone already exists. RE/RM must tell Admin.
-- Website inserts (no signed-in user) are not blocked: they are marked "Website · Repeat" instead.
create or replace function private.block_dup_phone_non_admin()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_uid uuid := (select auth.uid());
  m jsonb;
  p text;
begin
  if v_uid is null or new.deleted_at is not null then return new; end if;
  if exists (select 1 from public.profiles where id = v_uid and role = 'admin') then return new; end if;

  foreach p in array array[new.phone, new.phone_secondary] loop
    continue when private.phone10(p) is null;
    if tg_op = 'UPDATE'
       and private.phone10(p) in (coalesce(private.phone10(old.phone), '-'), coalesce(private.phone10(old.phone_secondary), '-')) then
      continue;  -- number not changed
    end if;
    m := private.lead_match_info(p, new.id) -> 0;
    if m is not null then
      raise exception 'DUPLICATE_PHONE: % is already saved as "%" (%) — please inform Admin', p, m->>'name', m->>'segment'
        using errcode = 'P0001';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.block_dup_phone_non_admin() from public, anon, authenticated;

drop trigger if exists trg_block_dup_phone_non_admin on public.leads;
create trigger trg_block_dup_phone_non_admin
  before insert or update of phone, phone_secondary on public.leads
  for each row execute function private.block_dup_phone_non_admin();
