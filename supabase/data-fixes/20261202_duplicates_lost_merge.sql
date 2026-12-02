-- Applied 2026-12-02 (Subhendu: "lost + same name + same phone -> merge into the Lost dump").
-- Undo data: private.lead_merge_log (full duplicate row + what moved).
select private.merge_leads(keep, dup, 'Same name + phone, both lost (cleanup 2026-12-02)') from (values
 ('08898abf-5c3d-4e1f-9504-c8aab92fab95'::uuid,'542a8ae8-9389-46bb-b40c-fdea98bba0e6'::uuid), -- Biswanath Banerji
 ('08898abf-5c3d-4e1f-9504-c8aab92fab95','e6a75b97-d3ee-4eee-b929-de750d041d3d'),             -- Biswanath Banerji
 ('a114769a-b810-4232-8404-0404624e0105','7786885b-96b5-4d66-bdfd-63c2591e0a34'),             -- Kamal Biswas
 ('d26cf938-1bf0-474a-a31d-0bf152cd2c7a','7a84cb8c-d561-4812-932c-c5e091bb5360'),             -- Pinki Khatun
 ('ff947d85-c5c2-4c87-bb3f-c274992be834','4e11de8b-97f5-4080-8f96-92626df8d4f8')              -- Saroj Samanta
) x(keep, dup);
