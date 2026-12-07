// Daily Activity (Admin) — redesigned for phones (v1.1.1).
// Same drawing approach as the rebuilt More page, which fixed the iPhone home-screen app
// going blank: its own fixed scroll panel, plain bordered blocks, inline styles, no
// shadows, blur, gradients, images or animations.
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  ChevronLeft, Phone, CalendarClock, StickyNote, ArrowRightLeft, UserPlus, Users, CalendarCheck, Paperclip,
  ReceiptText, Calculator, UserCheck, Hammer, Wallet, FileSignature, Truck, Trash2, RotateCcw, Pencil, Circle, Activity, Clock,
  MapPin,
} from "lucide-react";
import { fetchDailyActivity } from "@/services/auditService";
import { useAuth } from "@/contexts/AuthContext";
import { todayIST, fmtTime, fmtDate } from "@/mobile/ui";

// kind → [label, icon, colour, soft background]
const KINDS = {
  checkin: ["Check-ins", Clock, "#047857", "#ecfdf5"],
  visit: ["Site visits", MapPin, "#0f766e", "#f0fdfa"],
  call: ["Calls", Phone, "#059669", "#ecfdf5"],
  followup: ["Follow-ups", CalendarClock, "#0284c7", "#f0f9ff"],
  note: ["Notes", StickyNote, "#d97706", "#fffbeb"],
  status: ["Status", ArrowRightLeft, "#7c3aed", "#f5f3ff"],
  lead_new: ["New leads", UserPlus, "#0F5BD7", "#eff6ff"],
  assign: ["Assigned", Users, "#4f46e5", "#eef2ff"],
  meeting: ["Meetings", CalendarCheck, "#0d9488", "#f0fdfa"],
  file: ["Files", Paperclip, "#475569", "#f1f5f9"],
  receipt: ["Receipts", ReceiptText, "#15803d", "#f0fdf4"],
  estimate: ["Estimates", Calculator, "#f97316", "#fff7ed"],
  customer: ["Customers", UserCheck, "#0891b2", "#ecfeff"],
  project: ["Projects", Hammer, "#c026d3", "#fdf4ff"],
  expense: ["Expenses", Wallet, "#4d7c0f", "#f7fee7"],
  agreement: ["Agreements", FileSignature, "#9333ea", "#faf5ff"],
  vendor: ["Vendors", Truck, "#475569", "#f1f5f9"],
  delete: ["Deletes", Trash2, "#e11d48", "#fff1f2"],
  restore: ["Restores", RotateCcw, "#0d9488", "#f0fdfa"],
  edit: ["Edits", Pencil, "#64748b", "#f1f5f9"],
  other: ["Other", Circle, "#64748b", "#f1f5f9"],
};
const kindOf = (k) => KINDS[k] || KINDS.other;
const CHIP_KINDS = ["call", "followup", "note", "status", "lead_new", "meeting", "receipt", "estimate"];
const ROLE = { admin: "Admin", rm: "RM", re: "RE" };
const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
const addDays = (s, n) => new Date(new Date(`${s}T12:00:00+05:30`).getTime() + n * 86400000).toISOString().slice(0, 10);

const box = { background: "#fff", border: "1px solid #e8edf5", borderRadius: 16 };
const Pill = ({ active, onClick, children }) => (
  <button type="button" onClick={onClick}
    style={{ height: 36, padding: "0 14px", borderRadius: 999, fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", border: `1px solid ${active ? "#0F5BD7" : "#e2e8f0"}`, background: active ? "#0F5BD7" : "#fff", color: active ? "#fff" : "#475569" }}>
    {children}
  </button>
);
const SectionTitle = ({ children, right }) => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 4px", margin: "20px 0 8px" }}>
    <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "#94a3b8" }}>{children}</div>
    {right}
  </div>
);

export default function MDailyActivity() {
  const nav = useNavigate();
  // Admin: whole team + filter by person. RM / RE: only their own work (the database enforces this too).
  const { isAdmin } = useAuth();
  const today = todayIST();
  const [range, setRange] = useState("today");
  const [data, setData] = useState(null);
  const [userId, setUserId] = useState("all");
  const [kind, setKind] = useState("all");
  const [showAll, setShowAll] = useState(false);

  const [from, to] = useMemo(() => {
    if (range === "yesterday") return [addDays(today, -1), addDays(today, -1)];
    if (range === "week") return [addDays(today, -6), today];
    return [today, today];
  }, [range, today]);

  useEffect(() => {
    let alive = true;
    setData(null); setShowAll(false);
    fetchDailyActivity({ from, to, userId })
      .then((d) => alive && setData(d))
      .catch((e) => { toast.error(e.message); if (alive) setData({ users: [], events: [] }); });
    return () => { alive = false; };
  }, [from, to, userId]);

  const users = data?.users || [];
  const allEvents = useMemo(() => data?.events || [], [data]);
  const events = useMemo(() => allEvents.filter((e) => kind === "all" || e.kind === kind), [allEvents, kind]);
  const total = users.reduce((s, u) => s + Number(u.total || 0), 0);
  const sumKind = (k) => users.reduce((s, u) => s + Number(u.counts?.[k] || 0), 0);
  const kindsPresent = Object.keys(KINDS).filter((k) => allEvents.some((e) => e.kind === k));
  const visible = showAll ? events.slice(0, 300) : events.slice(0, 40);
  const selected = users.find((u) => u.user_id === userId);
  const rangeLabel = range === "week" ? `${fmtDate(from)} – ${fmtDate(to)}` : fmtDate(from);

  return (
    <div id="m-more-content"
      style={{ position: "fixed", inset: 0, overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#F3F6FB", zIndex: 1 }}>
      {/* Header */}
      <div style={{ background: "#fff", borderBottom: "1px solid #eef2f7", paddingTop: "env(safe-area-inset-top)" }}>
        <div style={{ height: 56, display: "flex", alignItems: "center", gap: 4, padding: "0 8px" }}>
          <button type="button" onClick={() => nav(-1)} aria-label="Back" style={{ width: 40, height: 40, borderRadius: 20, border: 0, background: "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <ChevronLeft size={24} color="#0f172a" />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 700, color: "#0f172a" }}>{isAdmin ? "Daily Activity" : "My Daily Activity"}</div>
            <div style={{ fontSize: 12, color: "#64748b", marginTop: -1 }}>{rangeLabel}</div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, padding: "4px 16px 12px", overflowX: "auto" }}>
          <Pill active={range === "today"} onClick={() => setRange("today")}>Today</Pill>
          <Pill active={range === "yesterday"} onClick={() => setRange("yesterday")}>Yesterday</Pill>
          <Pill active={range === "week"} onClick={() => setRange("week")}>Last 7 days</Pill>
        </div>
      </div>

      <div style={{ padding: "4px 16px 40px" }}>
        {data === null ? (
          <div style={{ ...box, marginTop: 16, padding: 32, textAlign: "center", color: "#94a3b8", fontSize: 14 }}>Loading…</div>
        ) : (
          <>
            {/* Summary */}
            <div style={{ marginTop: 16, borderRadius: 16, background: "#0F5BD7", color: "#fff", padding: 16 }}>
              <div style={{ fontSize: 13, opacity: 0.85 }}>{!isAdmin ? "Your work" : selected ? selected.name : "Whole team"} · {range === "today" ? "today" : range === "yesterday" ? "yesterday" : "last 7 days"}</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 4 }}>
                <span style={{ fontSize: 34, fontWeight: 800, lineHeight: 1 }}>{selected ? selected.total : total}</span>
                <span style={{ fontSize: 14, opacity: 0.9 }}>actions</span>
              </div>
              <div style={{ width: 40, height: 4, borderRadius: 2, background: "#FF8A00", margin: "10px 0" }} />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
                {[["Calls", selected ? selected.counts?.call : sumKind("call")], ["Follow-ups", selected ? selected.counts?.followup : sumKind("followup")], ["New leads", selected ? selected.counts?.lead_new : sumKind("lead_new")], isAdmin ? ["People", selected ? 1 : users.length] : ["Notes", sumKind("note")]].map(([l, v]) => (
                  <div key={l} style={{ background: "rgba(255,255,255,0.14)", borderRadius: 10, padding: "8px 6px", textAlign: "center" }}>
                    <div style={{ fontSize: 18, fontWeight: 700 }}>{v || 0}</div>
                    <div style={{ fontSize: 11, opacity: 0.85 }}>{l}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Team (Admin only — others see just their own totals above and the list below) */}
            {isAdmin && <>
            <SectionTitle right={userId !== "all" && <button type="button" onClick={() => setUserId("all")} style={{ border: 0, background: "transparent", color: "#0F5BD7", fontSize: 13, fontWeight: 600 }}>Show everyone</button>}>
              Team ({users.length})
            </SectionTitle>
            {users.length === 0 ? (
              <div style={{ ...box, padding: 28, textAlign: "center" }}>
                <Activity size={28} color="#0F5BD7" />
                <div style={{ fontWeight: 600, color: "#1e293b", marginTop: 8 }}>No activity</div>
                <div style={{ fontSize: 13, color: "#64748b" }}>Nobody recorded any work in this period</div>
              </div>
            ) : (
              <div style={box}>
                {users.map((u, i) => {
                  const on = userId === u.user_id;
                  return (
                    <button key={u.user_id} type="button" onClick={() => setUserId(on ? "all" : u.user_id)}
                      style={{ display: "block", width: "100%", textAlign: "left", padding: 14, border: 0, borderBottom: i === users.length - 1 ? 0 : "1px solid #eef2f7", background: on ? "#eff6ff" : "transparent", borderRadius: i === 0 && i === users.length - 1 ? 16 : 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <div style={{ width: 40, height: 40, borderRadius: 20, background: on ? "#0F5BD7" : "#0A2E6B", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13, flexShrink: 0 }}>{initials(u.name)}</div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 15, fontWeight: 600, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name}</div>
                          <div style={{ fontSize: 12, color: "#64748b", display: "flex", alignItems: "center", gap: 4 }}>
                            {ROLE[u.role] || u.role}
                            {u.first_at && <><span>·</span><Clock size={11} />{fmtTime(u.first_at)} – {fmtTime(u.last_at)}</>}
                          </div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: 20, fontWeight: 800, color: "#0F5BD7", lineHeight: 1 }}>{u.total}</div>
                          <div style={{ fontSize: 11, color: "#64748b" }}>actions</div>
                        </div>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                        {CHIP_KINDS.filter((k) => u.counts?.[k]).map((k) => {
                          const [l, Icon, c, bg] = kindOf(k);
                          return (
                            <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 8px", borderRadius: 8, background: bg, color: c, fontSize: 11, fontWeight: 600 }}>
                              <Icon size={12} />{u.counts[k]} {l}
                            </span>
                          );
                        })}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            </>}
            {!isAdmin && users.length === 0 && (
              <div style={{ ...box, marginTop: 16, padding: 28, textAlign: "center" }}>
                <Activity size={28} color="#0F5BD7" />
                <div style={{ fontWeight: 600, color: "#1e293b", marginTop: 8 }}>No activity yet</div>
                <div style={{ fontSize: 13, color: "#64748b" }}>Your calls, follow-ups and notes will show here</div>
              </div>
            )}

            {/* Activity list */}
            {allEvents.length > 0 && (
              <>
                <SectionTitle>Activity ({events.length})</SectionTitle>
                <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 10 }}>
                  <Pill active={kind === "all"} onClick={() => setKind("all")}>All</Pill>
                  {kindsPresent.map((k) => <Pill key={k} active={kind === k} onClick={() => setKind(k)}>{kindOf(k)[0]}</Pill>)}
                </div>
                <div style={box}>
                  {visible.map((e, i) => {
                    const [, Icon, c, bg] = kindOf(e.kind);
                    const isLead = e.entity_type === "leads" && e.entity_id;
                    return (
                      <div key={`${e.at}-${i}`} role={isLead ? "button" : undefined} onClick={() => isLead && nav(`/m/leads/${e.entity_id}`)}
                        style={{ display: "flex", gap: 12, padding: "12px 14px", borderBottom: i === visible.length - 1 ? 0 : "1px solid #eef2f7" }}>
                        <div style={{ width: 36, height: 36, borderRadius: 10, background: bg, color: c, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon size={17} /></div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                            <div style={{ fontSize: 14, fontWeight: 600, color: isLead ? "#0F5BD7" : "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.title}</div>
                            <div style={{ fontSize: 11, color: "#94a3b8", whiteSpace: "nowrap" }}>{range === "week" ? `${fmtDate(e.at)} ` : ""}{fmtTime(e.at)}</div>
                          </div>
                          {(e.detail || e.message) && (
                            <div style={{ fontSize: 13, color: "#475569", marginTop: 1, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{e.detail || e.message}</div>
                          )}
                          <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>{e.user_name}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {events.length > visible.length && (
                  <button type="button" onClick={() => setShowAll(true)}
                    style={{ width: "100%", height: 46, marginTop: 10, borderRadius: 12, border: "1px solid #bfdbfe", background: "#eff6ff", color: "#0F5BD7", fontWeight: 600, fontSize: 14 }}>
                    Show more ({events.length - visible.length})
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
