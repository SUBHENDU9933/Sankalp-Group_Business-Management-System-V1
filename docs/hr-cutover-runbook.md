# HR merge — cutover runbook

Moves day-to-day HR from emp.sankalpdesign.com (HRMS) to app.sankalpdesign.com (BMS).
Branch: `hr-merge-phase1`. Nothing here deletes HRMS; that is a separate step, and only after the owner says yes.

## Before the day
1. Owner tests the preview link end to end (desktop `/people/*`, phone `/hr`, `/m/visits`, `/careers`).
2. Check that no test rows are left in BMS (the query below should return all zeros).
   Delete nothing from audit or log tables. If test rows exist, list them for the owner first.
3. Tell staff: from the cutover day, check in at `app.sankalpdesign.com/hr` (each person gets a one-time PIN code from Employees).

```sql
select (select count(*) from hr_attendance where legacy_hrms_id is null) att,
       (select count(*) from hr_leave_requests) leave,
       (select count(*) from hr_ledger where legacy_hrms_id is null) ledger,
       (select count(*) from hr_payroll where legacy_hrms_id is null) payroll,
       (select count(*) from hr_job_applications where legacy_hrms_id is null) apps,
       (select count(*) from schedules where visit_started_at is not null) visits;
```

## Cutover (evening, after the last HRMS check-in)
1. Freeze HRMS: owner stops using emp.sankalpdesign.com (no deletion).
2. Final copy: call the HRMS `hr-export` function (key in the session's key file) and store the payload in `private.hr_import_staging`.
3. `select private.hr_import_from_staging(<new staging id>);` — upserts on `legacy_hrms_id`, so it is safe to re-run.
4. Compare counts HRMS vs BMS for employees, attendance, payroll, ledger, applications.
5. `select private.link_legacy_visits();` — old HRMS visits go onto the matching lead timelines (phone match).
6. Copy files of any new HRMS visits/check-ins to Drive: `select cron.schedule('hr-drive-move', '* * * * *', $$select private.hr_drive_move_tick()$$);` (it removes itself when done).
7. Deploy the `send-push` edge function from this branch (phone taps on visit / leave / pay notifications open the right screen).
8. Turn on reminders:
   `update hr_switches set enabled = true where key in ('checkin_reminders','visit_reminders');`
9. Merge `hr-merge-phase1` to `main` (rollback point = the main commit before the merge). Owner says "live করো" first.

## Email to applicants
Set edge-function secrets SMTP_USER=care.sankalpgrp@gmail.com and SMTP_PASSWORD=<Gmail app password> in Supabase (BMS project). Until then emails are recorded as "SMTP not configured".

## Selfie 6-month rule
Switch `selfie_retention` in hr_switches turns it on (nightly sweep deletes Drive selfies older than 6 months).

## Needs owner permission (not done yet)
- Drive edge-function change: Drive subfolders 01–07, moving check-in selfies and CVs to Drive, 6-month selfie retention.
- CVs of the 28 old applicants still point to HRMS storage. They must be copied (to Drive or the `hr-cvs` bucket) before HRMS storage is removed.
- Decommission HRMS (Supabase project, Vercel project, GitHub repo), each one separately.
- Redirect/remove emp.sankalpdesign.com — owner does this.

## Rollback
- Frontend: Vercel "Promote" the previous production deployment.
- Data: HRMS is untouched until decommission, so staff can go back to it the same day.
- Turn reminders off with the same `hr_switches` update set to false.
