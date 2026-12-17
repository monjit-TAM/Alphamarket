import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { Clock, CheckCircle2, PlayCircle, XCircle, Undo2, IndianRupee, KeyRound } from "lucide-react";
import { api } from "./api";

interface GrantRow {
  id: string; status: string; mode: "direct" | "platform"; fee: string; periodDays: number | null;
  note: string | null; commissionStatus: string | null; commissionAmount: string | null; waiverSource: string | null;
  rejectReason: string | null; createdAt: string; activatedAt: string | null; expiresAt: string | null;
  clientName: string; clientPhone: string | null; strategyName: string; planName: string;
}
interface GrantList { rows: GrantRow[]; counts: Record<string, number>; commissionDue: number }

export const GRANT_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "Awaiting approval", cls: "bg-amber-100 text-amber-800" },
  approved: { label: "Client onboarding", cls: "bg-[#1446C8]/10 text-[#1446C8]" },
  active: { label: "Active", cls: "bg-green-100 text-green-700" },
  rejected: { label: "Rejected", cls: "bg-[#E1231B]/10 text-[#E1231B]" },
  withdrawn: { label: "Withdrawn", cls: "bg-slate-100 text-slate-600" },
  lapsed: { label: "Lapsed", cls: "bg-slate-100 text-slate-600" },
  ended: { label: "Ended", cls: "bg-slate-100 text-slate-600" },
};
const FILTERS: [string, string, any][] = [
  ["", "All", KeyRound], ["pending", "Awaiting", Clock], ["approved", "Onboarding", PlayCircle],
  ["active", "Active", CheckCircle2], ["rejected", "Rejected", XCircle],
];
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "-");

export function GrantsList() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [status, setStatus] = useState("");
  const { data, isLoading } = useQuery<GrantList>({
    queryKey: ["/api/advisor/grants", status],
    queryFn: () => api<GrantList>("GET", `/api/advisor/grants?status=${status}`),
  });
  const total = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0;

  async function withdraw(id: string) {
    try {
      await api("DELETE", `/api/advisor/grants/${id}`);
      toast({ title: "Request withdrawn" });
      qc.invalidateQueries({ queryKey: ["/api/advisor/grants"] });
    } catch (e: any) {
      toast({ title: e?.message || "Could not withdraw", variant: "destructive" });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map(([key, label, Icon]) => (
          <button key={key} type="button" onClick={() => setStatus(key)} data-testid={`grants-filter-${key || "all"}`}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition ${status === key ? "border-[#1446C8] bg-[#1446C8]/[0.06] text-[#1446C8]" : "bg-white hover:bg-slate-50"}`}>
            <Icon className="w-4 h-4" /> {label}
            <span className="text-xs text-muted-foreground">{key ? data?.counts[key] ?? 0 : total}</span>
          </button>
        ))}
        {data && data.commissionDue > 0 && (
          <span className="ml-auto flex items-center gap-1 text-sm text-[#E1231B]" data-testid="grants-commission-due">
            <IndianRupee className="w-4 h-4" /> {data.commissionDue.toLocaleString("en-IN")} platform share due
          </span>
        )}
      </div>

      <div className="rounded-xl border bg-white overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-muted-foreground">
            <tr>{["Client", "Strategy", "Payment", "Requested", "Status", ""].map((h) => <th key={h} className="text-left font-medium px-3 py-2.5 whitespace-nowrap">{h}</th>)}</tr>
          </thead>
          <tbody>
            {isLoading && <tr><td colSpan={6} className="p-3"><Skeleton className="h-6 w-full" /></td></tr>}
            {data?.rows.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                <KeyRound className="w-9 h-9 mx-auto text-[#1446C8]/30 mb-2" />
                Select joined clients on the Clients tab and click Give access.
              </td></tr>
            )}
            {data?.rows.map((g) => (
              <tr key={g.id} className="border-t" data-testid="grant-row">
                <td className="px-3 py-2.5"><div className="font-medium">{g.clientName}</div><div className="text-xs text-muted-foreground">{g.clientPhone ?? ""}</div></td>
                <td className="px-3 py-2.5"><div>{g.strategyName}</div><div className="text-xs text-muted-foreground">{g.planName}</div></td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  {g.mode === "direct" ? <>Paid you ₹{Number(g.fee).toLocaleString("en-IN")}</> : <>On AlphaMarket</>}
                  {g.waiverSource && <div className="text-xs text-green-700">No platform share</div>}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">{date(g.createdAt)}</td>
                <td className="px-3 py-2.5">
                  <Badge className={`${GRANT_STATUS[g.status]?.cls} border-transparent font-medium`}>{GRANT_STATUS[g.status]?.label ?? g.status}</Badge>
                  {g.status === "active" && g.expiresAt && <div className="text-xs text-muted-foreground mt-0.5">till {date(g.expiresAt)}</div>}
                  {g.status === "rejected" && g.rejectReason && <div className="text-xs text-[#E1231B] mt-0.5 max-w-[220px]">{g.rejectReason}</div>}
                </td>
                <td className="px-2 py-2.5 text-right">
                  {g.status === "pending" && (
                    <Button size="sm" variant="ghost" onClick={() => withdraw(g.id)} title="Withdraw"><Undo2 className="w-4 h-4" /></Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
