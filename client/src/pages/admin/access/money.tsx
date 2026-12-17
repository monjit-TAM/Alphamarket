import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { Download, FileText, CheckCheck, HandCoins } from "lucide-react";
import { api } from "@/pages/dashboard/clients/api";
import { downloadCsv, rupees, shortDate } from "./shared";

interface Due { id: string; advisorName: string; clientName: string; strategyName: string; planName: string; fee: string;
  rate: string; amount: string; status: string; waiverSource: string | null; waiverReason: string | null; activatedAt: string }
interface Totals { advisorId: string; advisorName: string; due: string; invoiced: string; paid: string; waived: string }
interface Pay { id: string; orderId: string; paidAt: string; advisorName: string; clientName: string; strategyName: string | null;
  planName: string | null; gross: number; rate: number; waived: boolean; platformShare: number; advisorShare: number; credited: boolean; grantId: string | null }

const DUE_CLS: Record<string, string> = { due: "bg-amber-100 text-amber-800", invoiced: "bg-[#1446C8]/10 text-[#1446C8]",
  paid: "bg-green-100 text-green-700", waived: "bg-slate-100 text-slate-600" };

export function DuesTab({ advisorId }: { advisorId: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [status, setStatus] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const { data } = useQuery<{ rows: Due[]; totals: Totals[] }>({
    queryKey: ["/api/admin/commission/dues", advisorId, status],
    queryFn: () => api("GET", `/api/admin/commission/dues?advisorId=${advisorId}&status=${status}`),
  });
  async function mark(to: string) {
    try {
      const r = await api<{ updated: number }>("POST", "/api/admin/commission/dues/mark", { ids: Array.from(sel), status: to });
      toast({ title: `${r.updated} marked ${to}` }); setSel(new Set());
      qc.invalidateQueries({ queryKey: ["/api/admin/commission/dues"] });
    } catch (e: any) { toast({ title: e?.message || "Failed", variant: "destructive" }); }
  }
  const rows = data?.rows ?? [];
  const markable = rows.filter((r) => r.status !== "waived");
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Clients who paid the advisor directly. The platform share falls due when the client's access starts.</p>
      {data && data.totals.length > 0 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {data.totals.slice(0, 8).map((t) => (
            <div key={t.advisorId} className="rounded-xl border bg-white p-3">
              <div className="text-sm font-medium truncate">{t.advisorName}</div>
              <div className="text-xl font-semibold text-[#E1231B]">{rupees(t.due)}</div>
              <div className="text-xs text-muted-foreground">due · {rupees(t.invoiced)} invoiced · {rupees(t.paid)} paid</div>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {["", "due", "invoiced", "paid", "waived"].map((s) => (
          <button key={s} type="button" onClick={() => { setStatus(s); setSel(new Set()); }}
            className={`rounded-full border px-3 py-1 text-sm ${status === s ? "border-[#1446C8] bg-[#1446C8]/[0.06] text-[#1446C8]" : "bg-white"}`}>{s || "All"}</button>
        ))}
        <div className="ml-auto flex gap-2">
          {sel.size > 0 && <>
            <Button size="sm" variant="outline" onClick={() => mark("invoiced")} data-testid="mark-invoiced"><FileText className="w-4 h-4 mr-1" /> Invoiced</Button>
            <Button size="sm" className="bg-green-700 hover:bg-green-700/90" onClick={() => mark("paid")} data-testid="mark-paid"><CheckCheck className="w-4 h-4 mr-1" /> Paid</Button>
          </>}
          <Button size="sm" variant="ghost" onClick={() => downloadCsv("platform-share-dues.csv",
            ["Advisor", "Client", "Strategy", "Plan", "Fee", "Rate %", "Share", "Status", "Started"],
            rows.map((r) => [r.advisorName, r.clientName, r.strategyName, r.planName, r.fee, r.rate, r.amount, r.status, shortDate(r.activatedAt)]))}>
            <Download className="w-4 h-4 mr-1" /> CSV</Button>
        </div>
      </div>
      <div className="rounded-xl border bg-white overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-muted-foreground"><tr>
            <th className="pl-3 w-8"><Checkbox checked={markable.length > 0 && markable.every((r) => sel.has(r.id))}
              onCheckedChange={(v) => setSel(v ? new Set(markable.map((r) => r.id)) : new Set())} /></th>
            {["Advisor", "Client", "Strategy", "Fee", "Share", "Status", "Started"].map((h) => <th key={h} className="text-left font-medium px-3 py-2.5">{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="py-10 text-center text-muted-foreground">Nothing yet.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className="border-t" data-testid="due-row">
                <td className="pl-3">{r.status !== "waived" && <Checkbox checked={sel.has(r.id)} onCheckedChange={() => setSel((s) => { const n = new Set(s); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n; })} />}</td>
                <td className="px-3 py-2.5">{r.advisorName}</td>
                <td className="px-3 py-2.5">{r.clientName}</td>
                <td className="px-3 py-2.5">{r.strategyName}<div className="text-xs text-muted-foreground">{r.planName}</div></td>
                <td className="px-3 py-2.5">{rupees(r.fee)}</td>
                <td className="px-3 py-2.5 font-medium">{rupees(r.amount)} <span className="text-xs text-muted-foreground">{Number(r.rate)}%</span></td>
                <td className="px-3 py-2.5"><Badge className={`${DUE_CLS[r.status]} border-transparent`}>{r.status}</Badge>
                  {r.waiverReason && <div className="text-xs text-muted-foreground">{r.waiverReason}</div>}</td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">{shortDate(r.activatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function CreditsTab({ advisorId }: { advisorId: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const { data } = useQuery<{ from: string; rows: Pay[] }>({
    queryKey: ["/api/admin/commission/payments", advisorId],
    queryFn: () => api("GET", `/api/admin/commission/payments?advisorId=${advisorId}`),
  });
  const rows = data?.rows ?? [];
  const open = rows.filter((r) => !r.credited);
  const chosen = open.filter((r) => sel.has(r.id));
  async function credit() {
    try {
      const r = await api<{ credited: number }>("POST", "/api/admin/commission/payments/credit", { ids: chosen.map((c) => c.id) });
      toast({ title: `${r.credited} credited to advisors` }); setSel(new Set());
      qc.invalidateQueries({ queryKey: ["/api/admin/commission/payments"] });
    } catch (e: any) { toast({ title: e?.message || "Failed", variant: "destructive" }); }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted-foreground flex-1">Payments taken on AlphaMarket since {shortDate(data?.from)}. Crediting adds the advisor's share to their earnings, the same as a manual credit.</p>
        {chosen.length > 0 && (
          <Button size="sm" className="bg-green-700 hover:bg-green-700/90" onClick={credit} data-testid="credit-selected">
            <HandCoins className="w-4 h-4 mr-1" /> Credit {rupees(chosen.reduce((s, c) => s + c.advisorShare, 0))} ({chosen.length})
          </Button>
        )}
      </div>
      <div className="rounded-xl border bg-white overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-muted-foreground"><tr>
            <th className="pl-3 w-8"><Checkbox checked={open.length > 0 && open.every((r) => sel.has(r.id))}
              onCheckedChange={(v) => setSel(v ? new Set(open.map((r) => r.id)) : new Set())} data-testid="credit-all" /></th>
            {["Paid", "Advisor", "Client", "Strategy", "Amount", "Platform", "Advisor share", ""].map((h) => <th key={h} className="text-left font-medium px-3 py-2.5">{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={9} className="py-10 text-center text-muted-foreground">No payments since tracking started.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className="border-t" data-testid="credit-row">
                <td className="pl-3">{!r.credited && <Checkbox checked={sel.has(r.id)} onCheckedChange={() => setSel((s) => { const n = new Set(s); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n; })} />}</td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground whitespace-nowrap">{shortDate(r.paidAt)}</td>
                <td className="px-3 py-2.5">{r.advisorName}</td>
                <td className="px-3 py-2.5">{r.clientName}</td>
                <td className="px-3 py-2.5">{r.strategyName}<div className="text-xs text-muted-foreground">{r.planName}</div></td>
                <td className="px-3 py-2.5">{rupees(r.gross)}</td>
                <td className="px-3 py-2.5">{r.waived ? <Badge className="bg-green-100 text-green-700 border-transparent">Waived</Badge> : <>{rupees(r.platformShare)} <span className="text-xs text-muted-foreground">{r.rate}%</span></>}</td>
                <td className="px-3 py-2.5 font-medium">{rupees(r.advisorShare)}</td>
                <td className="px-3 py-2.5">{r.credited ? <Badge className="bg-slate-100 text-slate-600 border-transparent">Credited</Badge> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
