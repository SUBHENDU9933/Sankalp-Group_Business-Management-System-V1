import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import HrGate from "@/components/hr/HrGate";
import { SubHeader, Spinner } from "@/mobile/ui";
import { DecideRow } from "@/pages/hr/HrLeavePage";
import { titleCase } from "@/pages/hr/HrAttendancePage";
import { leaveRequests, listEmployees, myEmployee } from "@/services/hrService";
import { useAuth } from "@/contexts/AuthContext";

// Admin approves everyone's leave, RM approves their own RE team (server checks this).
function Approvals() {
  const { profile } = useAuth();
  const [rows, setRows] = useState(null);
  const [emps, setEmps] = useState([]);
  const load = useCallback(async () => {
    try {
      const [all, e, me] = await Promise.all([leaveRequests(), listEmployees(), myEmployee(profile.id)]);
      setRows(all.filter((r) => r.status === "pending" && r.employee_id !== me?.id)); setEmps(e);
    } catch (err) { toast.error(err.message); setRows([]); }
  }, [profile.id]);
  useEffect(() => { load(); }, [load]);
  const nameOf = (id) => titleCase(emps.find((e) => e.id === id)?.full_name || "—");
  return (
    <div className="min-h-screen bg-[#F3F6FB] pb-24">
      <SubHeader title="Leave requests" />
      <div className="px-4 pt-3">
        {!rows ? <Spinner /> : rows.length === 0 ? <p className="py-16 text-center text-sm text-slate-500">No leave requests waiting.</p> : (
          <ul className="rounded-2xl bg-white ring-1 ring-slate-200/70 divide-y divide-slate-100 overflow-hidden" data-testid="m-leave-list">
            {rows.map((r) => <DecideRow key={r.id} r={r} name={nameOf(r.employee_id)} onDone={load} />)}
          </ul>)}
      </div>
    </div>
  );
}

export default function MLeaveApprovals() {
  return <HrGate homePath="/m/more" homeLabel="Back"><Approvals /></HrGate>;
}
