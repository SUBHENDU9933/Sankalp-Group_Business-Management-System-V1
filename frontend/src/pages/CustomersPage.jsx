import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PageHeader, PageBody } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import CustomerFormDialog from "@/components/customers/CustomerFormDialog";
import { Chip } from "@/components/shared/StatusBadge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Plus, Search, MoreVertical, Pencil, Trash2, ReceiptText, Phone, X } from "lucide-react";
import { fetchCustomers, fetchCustomerKpis, requestDeleteCustomer, cancelDeleteCustomer } from "@/services/customerService";
import { fetchProfiles } from "@/services/profileService";
import { fetchRmReAssignments } from "@/services/rmReService";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { formatDate, formatINR } from "@/utils/format";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { deleteMessage } from "@/services/deleteService";

const roleOf = (p) => String(p?.role || "").toLowerCase();
const isRm = (p) => ["rm", "manager"].includes(roleOf(p));
const isRe = (p) => ["re", "executive"].includes(roleOf(p));

function initials(name = "?") {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || "").join("") || "?";
}

function Avatar({ profile }) {
  const name = profile?.full_name || profile?.email || "Unknown";
  return <span title={name} className="inline-flex w-6 h-6 items-center justify-center rounded-full border-2 border-white bg-stone-200 text-stone-700 text-[10px] font-semibold">{initials(name)}</span>;
}

export default function CustomersPage() {
  const { user, role, isAdmin } = useAuth();
  const { can } = usePermissions();
  const [list, setList] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [rmRe, setRmRe] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("all");
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(null);
  const [kpis, setKpis] = useState(null);
  const nav = useNavigate();

  const load = async () => {
    setLoading(true);
    try {
      const [customers, members, links, k] = await Promise.all([fetchCustomers(), fetchProfiles(), fetchRmReAssignments(), fetchCustomerKpis().catch(() => null)]);
      setList(customers); setProfiles(members); setRmRe(links); setKpis(k);
    } catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const teamReIds = useMemo(() => rmRe.filter((a) => a.rm_id === user?.id).map((a) => a.re_id), [rmRe, user?.id]);
  const visibleOwnerOptions = useMemo(() => {
    if (isAdmin) return profiles.filter((p) => p.id);
    return profiles.filter((p) => p.id === user?.id);
  }, [profiles, isAdmin, user, teamReIds]);

  const filtered = useMemo(() => list.filter((c) => {
    if (ownerFilter === "unassigned" && c.assigned_to) return false;
    if (ownerFilter === "mine" && c.assigned_to !== user?.id && !(c.assignees || []).some((a) => (a.user_id || a.profile?.id) === user?.id)) return false;
    if (ownerFilter !== "all" && !["unassigned", "mine"].includes(ownerFilter) && c.assigned_to !== ownerFilter) return false;
    if (!search) return true;
    const s = search.toLowerCase();
    return (c.name || "").toLowerCase().includes(s) || (c.phone || "").includes(s) || (c.address || "").toLowerCase().includes(s);
  }), [list, search, ownerFilter, user?.id]);

  const ownerName = (c) => c.assigned_profile?.full_name || c.assigned_profile?.email || "Unassigned";

  const handleRequestDelete = async (c) => {
    if (!window.confirm("Request admin to delete this customer?")) return;
    try { const _r = await requestDeleteCustomer(c.id, user.id); if (_r === "cancelled") return; toast.success(deleteMessage(_r)); load(); } catch (e) { toast.error(e.message); }
  };
  const handleCancelDelete = async (c) => {
    try { await cancelDeleteCustomer(c.id); toast.success("Cancelled"); load(); } catch (e) { toast.error(e.message); }
  };

  return (
    <div data-testid="customers-page">
      <PageHeader subtitle="Customers come only from converted leads · Convert a lead after its booking advance" title="Customer Management" />
      <PageBody>
        {kpis && (
          <div className="mb-4 grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="customer-kpis">
            {[
              ["Customers", kpis.customers?.toLocaleString("en-IN")],
              ["Running projects", kpis.running_projects?.toLocaleString("en-IN")],
              ["Collected", kpis.money_customers ? formatINR(kpis.collected) : "—"],
              ["Outstanding", kpis.money_customers ? formatINR(kpis.outstanding) : "—"],
            ].map(([label, value]) => (
              <div key={label} className="bg-white border border-stone-200 p-4"><div className="text-[10px] tracking-[0.12em] uppercase font-semibold text-stone-500">{label}</div><div className="font-display text-2xl font-bold tabular-nums mt-1 text-stone-900">{value ?? "—"}</div></div>
            ))}
            {kpis.money_customers < kpis.customers && <div className="col-span-2 md:col-span-4 text-[11px] text-stone-500">Collected and outstanding include only the {kpis.money_customers} customer{kpis.money_customers !== 1 ? "s" : ""} you own or are co-assigned to.</div>}
          </div>
        )}
        <div className="bg-white border border-stone-200 flex items-center gap-2 px-4 py-3 flex-wrap">
          <Search className="w-4 h-4 text-stone-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, phone, address…" className="border-0 shadow-none focus-visible:ring-0 px-0 rounded-none h-8 flex-1 min-w-[220px]" data-testid="customers-search" />
          <Select value={ownerFilter} onValueChange={setOwnerFilter}>
            <SelectTrigger className="rounded-none h-8 w-[210px] border-stone-300"><SelectValue placeholder="Owner" /></SelectTrigger>
            <SelectContent className="rounded-none">
              <SelectItem value="all" className="rounded-none">All Customers</SelectItem>
              {isRm(user) && <><SelectItem value="mine" className="rounded-none">My Customers</SelectItem><SelectItem value="unassigned" className="rounded-none">All Unassigned</SelectItem></>}
              {isAdmin && <SelectItem value="unassigned" className="rounded-none">All Unassigned</SelectItem>}
              {visibleOwnerOptions.map((p) => <SelectItem key={p.id} value={p.id} className="rounded-none">{p.full_name || p.email} ({isRm(p) ? "RM" : isRe(p) ? "RE" : "Admin"})</SelectItem>)}
            </SelectContent>
          </Select>
          <Chip>Total: {filtered.length}</Chip>
        </div>

        <div className="mt-6">
          {loading ? <div className="bg-white border border-stone-200 p-12 text-center text-sm text-stone-500">Loading…</div> : filtered.length === 0 ? <div className="bg-white border border-stone-200 p-12 text-center" data-testid="customers-empty"><div className="font-display text-xl font-bold tracking-tight">No customers yet</div><p className="text-sm text-stone-500 mt-2">Add a new customer or convert a lead to start.</p></div> : (
            <div className="bg-white border border-stone-200 overflow-x-auto">
              <table className="w-full text-sm" data-testid="customers-table">
                <thead className="bg-stone-50 border-b border-stone-200"><tr className="text-left">
                  <th className="px-4 py-3 label-uppercase">Name</th><th className="px-4 py-3 label-uppercase">Phone</th><th className="px-4 py-3 label-uppercase">Address</th><th className="px-4 py-3 label-uppercase">Project Details</th><th className="px-4 py-3 label-uppercase">Linked Lead</th><th className="px-4 py-3 label-uppercase">Owner / Assigned Team</th><th className="px-4 py-3 label-uppercase">Created</th><th className="px-4 py-3 label-uppercase text-right">Actions</th>
                </tr></thead>
                <tbody className="grid-divider-y">{filtered.map((c) => {
                  const co = (c.assignees || []).map((a) => a.profile).filter(Boolean).filter((p) => p.id !== c.assigned_to);
                  return <tr key={c.id} className={cn("hover:bg-stone-50 cursor-pointer", c.delete_request && "bg-rose-50/40")} data-testid={`customer-row-${c.id}`} onClick={() => nav(`/customers/${c.id}`)}>
                    <td className="px-4 py-3 font-medium">{c.name}{c.delete_request && <div className="text-[10px] tracking-widest uppercase text-rose-600 mt-1 font-semibold">Deletion pending — Admin</div>}</td>
                    <td className="px-4 py-3 text-stone-700"><a href={`tel:${c.phone}`} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 hover:underline"><Phone className="w-3 h-3" />{c.phone}</a></td>
                    <td className="px-4 py-3 text-stone-700">{c.address || "—"}</td><td className="px-4 py-3 text-stone-700 max-w-[280px] truncate">{c.project_details || "—"}</td>
                    <td className="px-4 py-3">{c.linked_lead_id ? <span className="font-mono text-xs">From Lead</span> : <span className="text-stone-400 text-xs">Manual</span>}</td>
                    <td className="px-4 py-3"><div className="flex items-center gap-2"><Avatar profile={c.assigned_profile} /><span className="text-xs font-medium">{ownerName(c)}</span>{co.length > 0 && <span className="inline-flex -space-x-1">{co.slice(0, 3).map((p) => <Avatar key={p.id} profile={p} />)}{co.length > 3 && <span className="inline-flex w-6 h-6 rounded-full bg-stone-200 text-[10px] items-center justify-center">+{co.length - 3}</span>}</span>}</div></td>
                    <td className="px-4 py-3 text-stone-600">{formatDate(c.created_at)}</td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="rounded-none h-8 w-8" data-testid={`customer-actions-${c.id}`}><MoreVertical className="w-4 h-4" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end" className="rounded-none border-stone-300">
                      {can("customers", "edit") && <DropdownMenuItem className="rounded-none cursor-pointer" onClick={() => { setEdit(c); setOpen(true); }}><Pencil className="w-4 h-4 mr-2" />Edit</DropdownMenuItem>}
                      {can("receipts", "create") && <DropdownMenuItem className="rounded-none cursor-pointer" onClick={() => nav(`/receipts?customer=${c.id}`)}><ReceiptText className="w-4 h-4 mr-2" />New Receipt</DropdownMenuItem>}
                      {c.delete_request ? <DropdownMenuItem className="rounded-none cursor-pointer" onClick={() => handleCancelDelete(c)}><X className="w-4 h-4 mr-2" />Cancel Delete</DropdownMenuItem> : can("customers", "delete") && <DropdownMenuItem className="rounded-none cursor-pointer text-rose-600" onClick={() => handleRequestDelete(c)} data-testid={`customer-delete-${c.id}`}><Trash2 className="w-4 h-4 mr-2" />Delete</DropdownMenuItem>}
                    </DropdownMenuContent></DropdownMenu></td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
          )}
        </div>
      </PageBody>
      <CustomerFormDialog open={open} onOpenChange={setOpen} customer={edit} profiles={profiles} onSaved={load} />
    </div>
  );
}
