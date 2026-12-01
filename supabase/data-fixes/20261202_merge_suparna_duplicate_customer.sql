-- Run once on 2026-12-02 (approved by Subhendu: "need single record customer converted from leads").
-- Lead ca211756-93b6-4899-b92a-4940ba2649bd had two customer rows created 18 s apart.
-- Kept 6654b99e-2062-45fb-86ef-c64f1a0d9d78 (has the project + agreement).
-- Moved to it: receipt SG-01113 (₹50,000, was linked to the lead only) and
-- SG-01128 (₹22,000, was on the duplicate) and the duplicate's digital approval.
-- Duplicate 1955df55-ea31-4490-966d-efd07e8d0fa0 soft-deleted and unlinked from the lead.
-- Backup of all touched rows: private.backup_20261202_suparna_merge.
update public.receipts set customer_id = '6654b99e-2062-45fb-86ef-c64f1a0d9d78'
 where id in ('4f580c45-9b20-46e4-a8b2-a06760926ed3','b3271666-647c-4023-b45d-91940cb26517');
update public.digital_approvals set customer_id = '6654b99e-2062-45fb-86ef-c64f1a0d9d78'
 where customer_id = '1955df55-ea31-4490-966d-efd07e8d0fa0';
update public.customers set deleted_at = now(), linked_lead_id = null
 where id = '1955df55-ea31-4490-966d-efd07e8d0fa0';
