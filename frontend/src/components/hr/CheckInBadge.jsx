import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { myCheckInToday, timeIST } from "@/services/hrService";
import { STATUS } from "@/components/hr/hrUi";

// Today's check-in beside the profile button. Needs no PIN (only today's own row is readable without it).
export default function CheckInBadge() {
  const [row, setRow] = useState(undefined);
  useEffect(() => {
    let alive = true;
    const load = () => myCheckInToday().then((r) => alive && setRow(r || null)).catch(() => alive && setRow(null));
    load();
    const t = setInterval(load, 5 * 60 * 1000);
    window.addEventListener("focus", load);
    return () => { alive = false; clearInterval(t); window.removeEventListener("focus", load); };
  }, []);
  if (row === undefined) return null;
  const selfie = row?.selfie_thumb_url || row?.legacy_selfie_url;
  return (
    <Link to="/people" data-testid="checkin-badge"
      className="hidden md:flex items-center gap-2.5 h-10 rounded-xl border border-slate-200 dark:border-slate-700 pl-1 pr-3 hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
      title={row ? "Today's check-in" : "Not checked in today — use the employee app on your phone"}>
      {row && selfie ? <img src={selfie} alt="" className="h-8 w-8 rounded-lg object-cover" />
        : <span className={cn("h-8 w-8 rounded-lg grid place-items-center", row ? "bg-emerald-50" : "bg-slate-100 dark:bg-slate-800")}><span className={cn("h-2.5 w-2.5 rounded-full", row ? STATUS[row.status]?.cell : "bg-slate-300")} /></span>}
      <span className="leading-tight">
        <span className="block text-[11px] text-slate-500">{row ? (STATUS[row.status]?.label || "Checked in") : "Not checked in"}</span>
        <span className="block text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">{row ? timeIST(row.check_in_at) : "Today"}</span>
      </span>
    </Link>
  );
}
