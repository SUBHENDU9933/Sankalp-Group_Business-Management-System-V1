-- LD9: the guard must also fire when only assigned_to is updated (edit form on a lost lead).
drop trigger if exists trg_capture_lost_lead_owner on public.leads;
create trigger trg_capture_lost_lead_owner
  before update of status, assigned_to on public.leads
  for each row execute function public.capture_lost_lead_owner();
