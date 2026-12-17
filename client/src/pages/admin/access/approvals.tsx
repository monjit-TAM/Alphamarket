import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { ShieldCheck, Check, X, Gift, Search, Pencil, Ban, Wallet, CreditCard } from "lucide-react";
import { api } from "@/pages/dashboard/clients/api";
import { GRANT_STATUS } from "@/pages/dashboard/clients/grants-list";
import { ReasonDialog, rupees, shortDate } from "./shared";

interface Row {
  id: string; status: string; mode: "direct" | "platform"; fee: string; periodDays: number | null; note: string | null;
  commissionRate: string | null; commissionAmount: string | null; commissionStatus: string | null;
  waiverSource: string | null; waiverReason: string | null; rejectReason: string | null;
  createdAt: string; decidedAt: string | null; activatedAt: string | null; expiresAt: string | null;
  advisorName: string; clientName: string; clientPhone: string | null; clientEmail: string;
  strategyName: string; planName: string; planPrice: string; decidedByName: string | null;
  preview?: { rate: number; waived: boolean; source: string | null; reason: string | null; note: string; commission: number };
}
interface ListResp { rows: Row[]; counts: Record<string, number> }

const TABS = ["pending", "approved", "active", "rejected", "ended", "lapsed", "withdrawn"];
const SOURCE: Record<string, string> = { client: "Client waiver", import: "Upload waiver", first_n: "First clients", admin: "Admin waiver" };

export function PendingBadge() {
  const { data } = useQuery<{ count: number }>({
    queryKey: ["/api/admin/grants/pending-count"],
    queryFn: () => api("GET", "/api/admin/grants/pending-count"),
    refetchInterval: 60_000,
  });
  if (!data?.count) return null;
  return <Badge className="ml-auto bg-[#E1231B] text-white border-transparent text-[10px]" data-testid="badge-pending-grants">{data.count}</Badge>;
}

export default function AdminAccessApprovals() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [status, setStatus] = useState("pending");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<null | { title: string; label: string; run: (reason: string) => Promise<void> }>(null);
  useEffect(() => { const t = setTimeout(() => setSearch(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => setSel(new Set()), [status, search]);

  const key = ["/api/admin/grants", status, search];
  const { data, isLoading } = useQuery<ListResp>({
    queryKey: key,
    queryFn: () => api<ListResp>("GET", `/api/admin/grants?status=${status}&q=${encodeURIComponent(search)}`),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["/api/admin/grants"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/grants/pending-count"] });
  };
  async function run(p: Promise<any>, ok: (r: any) => string) {
    try { const r = await p; toast({ title: ok(r) }); setSel(new Set()); refresh(); }
    catch (e: any) { toast({ title: e?.message || "Something went wrong", variant: "destructive" }); }
  }
  const ids = Array.from(sel);
  const approve = (list: string[], waiveReason?: string) => run(
    api("POST", "/api/admin/grants/approve", waiveReason ? { ids: list, waive: true, waiveReason } : { ids: list }),
    (r) => `${r.approved} approved${r.failed.length ? `, ${r.failed.length} not: ${r.failed[0].reason}` : ""}`);
  const reject = (list: string[]) => setAsk({ title: `Reject ${list.length}`, label: "Reason (the advisor sees this)",
    run: (reason) => run(api("POST", "/api/admin/grants/reject", { ids: list, reason }), (r) => `${r.rejected} rejected`) });
  const waive = (r: Row, waived: boolean) => waived
    ? setAsk({ title: `Waive platform share for ${r.clientName}`, label: "Reason",
        run: (reason) => run(api("POST", `/api/admin/grants/${r.id}/waiver`, { waived: true, reason }), () => "Waived") })
    : run(api("POST", `/api/admin/grants/${r.id}/waiver`, { waived: false }), () => "Waiver removed");
  const editFee = (r: Row) => setAsk({ title: `Fee for ${r.clientName}`, label: `Fee in ₹ (plan price ${rupees(r.planPrice)})`,
    run: (v) => run(api("PATCH", `/api/admin/grants/${r.id}`, { fee: Number(v) }), () => "Fee updated") });
  const end = (r: Row) => setAsk({ title: `End ${r.clientName}'s access now?`, label: "Type END to confirm",
    run: async (v) => { if (v.trim().toUpperCase() !== "END") throw new Error("Type END to confirm"); await run(api("POST", `/api/admin/grants/${r.id}/end`), () => "Access ended"); } });

  const pending = status === "pending";
  const rows = data?.rows ?? [];

  return (
    <div className="space-y-5 max-w-7xl">
      <div>
        <h1 className="text-2xl font-semibold flex items-center gap-2"><ShieldCheck className="w-6 h-6 text-[#1446C8]" /> Access Approvals</h1>
        <p className="text-sm text-muted-foreground">Advisors asking to give clients access. Nothing starts without approval.</p>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        {TABS.map((t) => (
          <button key={t} type="button" onClick={() => setStatus(t)} data-testid={`tab-${t}`}
            className={`rounded-full border px-3 py-1.5 text-sm ${status === t ? "border-[#1446C8] bg-[#1446C8]/[0.06] text-[#1446C8]" : "bg-white hover:bg-slate-50"}`}>
            {GRANT_STATUS[t].label} <span className="text-xs text-muted-foreground">{data?.counts[t] ?? 0}</span>
          </button>
        ))}
        <div className="relative ml-auto w-64">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Client, advisor, strategy" className="pl-9 h-9" />
        </div>
      </div>

      {pending && sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#1446C8]/20 bg-[#1446C8]/[0.04] px-4 py-2.5" data-testid="bulk-bar">
          <span className="text-sm font-medium mr-2">{sel.size} selected</span>
          <Button size="sm" className="bg-green-700 hover:bg-green-700/90" onClick={() => approve(ids)} data-testid="bulk-approve"><Check className="w-4 h-4 mr-1" /> Approve</Button>
          <Button size="sm" variant="outline" onClick={() => setAsk({ title: `Approve ${ids.length} with no platform share`, label: "Waiver reason", run: (r) => approve(ids, r) })} data-testid="bulk-approve-waive">
            <Gift className="w-4 h-4 mr-1" /> Approve, waive share</Button>
          <Button size="sm" variant="outline" className="text-[#E1231B]" onClick={() => reject(ids)} data-testid="bulk-reject"><X className="w-4 h-4 mr-1" /> Reject</Button>
        </div>
      )}

      <div className="rounded-xl border bg-white overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-muted-foreground">
            <tr>
              {pending && <th className="pl-3 w-8"><Checkbox checked={rows.length > 0 && rows.every((r) => sel.has(r.id))}
                onCheckedChange={(v) => setSel(v ? new Set(rows.map((r) => r.id)) : new Set())} data-testid="select-all" /></th>}
              {["Client", "Advisor", "Strategy", "Payment", "Platform share", pending ? "Asked" : "Decided", ""].map((h) => (
                <th key={h} className="text-left font-medium px-3 py-2.5 whitespace-nowrap">{h}</th>))}
            </tr>
          </thead>
          <tbody>
            {isLoading && <tr><td colSpan={8} className="p-3"><Skeleton className="h-6 w-full" /></td></tr>}
            {!isLoading && rows.length === 0 && <tr><td colSpan={8} className="py-12 text-center text-muted-foreground">Nothing here.</td></tr>}
            {rows.map((r) => {
              const p = r.preview;
              const waived = pending ? p?.waived : r.commissionStatus === "waived";
              const source = pending ? p?.source : r.waiverSource;
              const reason = pending ? p?.reason : r.waiverReason;
              const share = pending ? p?.commission : r.commissionAmount !== null ? Number(r.commissionAmount) : null;
              const rate = pending ? p?.rate : Number(r.commissionRate);
              return (
                <tr key={r.id} className="border-t align-top" data-testid="approval-row">
                  {pending && <td className="pl-3 pt-3"><Checkbox checked={sel.has(r.id)} onCheckedChange={() => setSel((s) => { const n = new Set(s); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n; })} /></td>}
                  <td className="px-3 py-2.5"><div className="font-medium">{r.clientName}</div><div className="text-xs text-muted-foreground">{r.clientPhone ?? r.clientEmail}</div></td>
                  <td className="px-3 py-2.5">{r.advisorName}</td>
                  <td className="px-3 py-2.5"><div>{r.strategyName}</div><div className="text-xs text-muted-foreground">{r.planName} · {rupees(r.planPrice)}</div></td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {r.mode === "direct"
                      ? <span className="flex items-center gap-1"><Wallet className="w-4 h-4 text-amber-600" /> Paid advisor {rupees(r.fee)}
                          {pending && <button onClick={() => editFee(r)} title="Edit fee" className="text-muted-foreground hover:text-foreground"><Pencil className="w-3.5 h-3.5" /></button>}</span>
                      : <span className="flex items-center gap-1"><CreditCard className="w-4 h-4 text-[#1446C8]" /> Pays on AlphaMarket</span>}
                    <div className="text-xs text-muted-foreground">{r.periodDays ? `${r.periodDays} days` : ""}{r.note ? ` · ${r.note}` : ""}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    {waived
                      ? <div><Badge className="bg-green-100 text-green-700 border-transparent">Waived</Badge>
                          <div className="text-xs text-muted-foreground mt-0.5 max-w-[200px]">{source ? SOURCE[source] : ""}{p?.note ? ` (${p.note})` : ""}{reason ? ` · ${reason}` : ""}</div></div>
                      : <div>{share !== null && share !== undefined ? rupees(share) : `${rate}% of payment`} <span className="text-xs text-muted-foreground">at {rate}%</span>
                          {p?.note && <div className="text-xs text-muted-foreground">{p.note}</div>}</div>}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                    {pending ? shortDate(r.createdAt) : <>{shortDate(r.decidedAt)}{r.decidedByName ? ` · ${r.decidedByName}` : ""}</>}
                    {r.status === "rejected" && <div className="text-[#E1231B] max-w-[200px] whitespace-normal">{r.rejectReason}</div>}
                    {r.status === "active" && r.expiresAt && <div>till {shortDate(r.expiresAt)}</div>}
                  </td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">
                    {pending && <>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-green-700" title="Approve" onClick={() => approve([r.id])} data-testid="row-approve"><Check className="w-4 h-4" /></Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-[#E1231B]" title="Reject" onClick={() => reject([r.id])}><X className="w-4 h-4" /></Button>
                    </>}
                    {r.commissionStatus !== "paid" && ["pending", "approved", "active", "ended"].includes(r.status) && (
                      <Button size="icon" variant="ghost" className="h-8 w-8" title={waived ? "Remove waiver" : "Waive platform share"}
                        onClick={() => waive(r, !(pending ? r.waiverSource === "admin" : waived))} data-testid="row-waive">
                        <Gift className={`w-4 h-4 ${waived ? "text-green-700" : ""}`} /></Button>)}
                    {["approved", "active"].includes(r.status) && (
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-[#E1231B]" title="End access" onClick={() => end(r)}><Ban className="w-4 h-4" /></Button>)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ReasonDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}
