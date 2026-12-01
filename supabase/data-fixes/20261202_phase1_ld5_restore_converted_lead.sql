-- Run once on 2026-12-02 via SQL (not a migration: it targets one specific row).
-- 3) Data fix (LD5): "Jarjis ali khan" was converted (customer exists, lead locked)
--    but later moved back to "contacted" from the Lead Details status menu.
--    Restore it to converted. The conversion trigger sees the existing customer
--    and does not create another one.
update public.leads
set status = 'converted'
where id = '2024a356-83f2-4607-9953-ed50b5672bf5'
  and is_locked = true
  and status::text = 'contacted'
  and exists (select 1 from public.customers c where c.linked_lead_id = '2024a356-83f2-4607-9953-ed50b5672bf5');
