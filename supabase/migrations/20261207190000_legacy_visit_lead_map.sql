-- Manual matches for old HRMS visits whose phone didn't match a lead (decided by the owner, 7 Dec 2026).
-- private.link_legacy_visits() checks this table first, then falls back to the phone match.
create table if not exists private.hr_legacy_visit_lead_map (
  legacy_hrms_id text primary key,
  lead_id uuid not null references public.leads(id),
  note text,
  created_at timestamptz not null default now()
);
-- Rows (8 visits): Sabyasachi Sarkar x2, Sagnik Chaudhuri, Sukanta Kabiraj, Yasmin Ahasan, Sunil Kumar (converted leads / customers),
-- Manik Choudhary, Asmina Khatun (lost leads). Inserted by matching HRMS lead_name + lead_phone; see session notes.
