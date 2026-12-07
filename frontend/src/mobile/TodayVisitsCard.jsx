import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MapPinned, ChevronRight } from "lucide-react";
import { fetchVisits, visitStage, nameOf } from "@/services/visitService";
import { timeOnly } from "@/components/visits/visitUi";

// Business app Home: today's site visits and reports still due.
export default function TodayVisitsCard() {
  const [d, setD] = useState(null);
  useEffect(() => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    fetchVisits({ from: new Date(Date.now() - 30 * 86400000).toISOString(), to: new Date(Date.now() + 2 * 86400000).toISOString() })
      .then((rows) => { const s = rows.map((v) => ({ v, st: visitStage(v, today) })); setD({ today: s.filter((x) => x.st === "today"), due: s.filter((x) => x.st === "report").length }); })
      .catch(() => setD({ today: [], due: 0 }));
  }, []);
  if (!d || (d.today.length === 0 && d.due === 0)) return null;
  return (
    <Link to="/m/visits" className="block rounded-2xl bg-white p-4 ring-1 ring-slate-200/70" data-testid="m-today-visits">
      <div className="flex items-center gap-3">
        <span className="h-10 w-10 rounded-xl bg-[#16213E] grid place-items-center"><MapPinned className="h-5 w-5 text-white" /></span>
        <span className="flex-1">
          <span className="block text-[15px] font-semibold text-slate-900">{d.today.length ? `${d.today.length} site ${d.today.length === 1 ? "visit" : "visits"} today` : "Site visits"}</span>
          {d.due > 0 && <span className="block text-[13px] text-amber-700">{d.due} {d.due === 1 ? "report" : "reports"} still to write</span>}
        </span>
        <ChevronRight className="h-5 w-5 text-slate-300" />
      </div>
      {d.today.slice(0, 3).map((x) => <div key={x.v.id} className="mt-3 flex justify-between text-sm"><span className="truncate text-slate-700">{nameOf(x.v)}</span><span className="tabular-nums text-slate-500">{timeOnly(x.v.start_at)}</span></div>)}
    </Link>
  );
}
