import { useEffect, useState } from "react";
import { Camera, ChevronRight } from "lucide-react";
import { myCheckInToday, timeIST } from "@/services/hrService";
import { STATUS, useSelfie } from "@/components/hr/hrUi";

// Business app Home: today's check-in from the HR app, with a link to it. Check-in itself happens in the HR app.
export default function HrTodayCard() {
  const [row, setRow] = useState(undefined);
  useEffect(() => { myCheckInToday().then((r) => setRow(r || null)).catch(() => setRow(null)); }, []);
  const selfie = useSelfie(row || null);
  if (row === undefined) return null;
  return (
    <a href="/hr/" className="flex items-center gap-3.5 rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/70" data-testid="m-hr-today">
      {row && selfie ? <img src={selfie} alt="" className="h-11 w-11 rounded-xl object-cover" />
        : <span className="h-11 w-11 rounded-xl bg-[#16213E] grid place-items-center"><Camera className="h-5 w-5 text-white" /></span>}
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-semibold text-slate-900">{row ? `Checked in ${timeIST(row.check_in_at)}` : "Not checked in today"}</span>
        <span className="block text-[13px] text-slate-500">{row ? `${STATUS[row.status]?.label || ""}${row.under_review ? " · waiting for review" : ""}` : "Open Sankalp HR to check in"}</span>
      </span>
      <ChevronRight className="h-5 w-5 text-slate-300" />
    </a>
  );
}
