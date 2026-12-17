import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Percent, Gift, Wallet, HandCoins, Save, RotateCcw } from "lucide-react";
import { api } from "@/pages/dashboard/clients/api";
import { WaiversTab, type AdvisorOpt } from "./waivers";
import { DuesTab, CreditsTab } from "./money";

const ALL = "__all__";
const TABS = [
  { key: "waivers", label: "Waivers", icon: Gift },
  { key: "dues", label: "Paid to advisor", icon: Wallet },
  { key: "credits", label: "Paid on AlphaMarket", icon: HandCoins },
  { key: "rates", label: "Rates", icon: Percent },
] as const;

function RatesTab({ advisors, defaultRate }: { advisors: AdvisorOpt[]; defaultRate: number }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [def, setDef] = useState(String(defaultRate));
  const [edit, setEdit] = useState<Record<string, string>>({});
  const done = () => qc.invalidateQueries({ queryKey: ["/api/admin/commission/advisors"] });
  async function save(url: string, rate: number | null) {
    try { await api("PUT", url, { rate }); toast({ title: "Saved" }); setEdit({}); done(); }
    catch (e: any) { toast({ title: e?.message || "Failed", variant: "destructive" }); }
  }
  return (
    <div className="space-y-4 max-w-3xl">
      <div className="rounded-xl border bg-white p-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <div className="text-sm font-medium">Default platform share</div>
          <div className="flex items-center gap-2">
            <Input value={def} onChange={(e) => setDef(e.target.value)} className="w-24" inputMode="decimal" data-testid="default-rate" /> %
          </div>
        </div>
        <Button size="sm" onClick={() => save("/api/admin/commission/default", Number(def))} className="bg-[#1446C8] hover:bg-[#1446C8]/90"><Save className="w-4 h-4 mr-1" /> Save</Button>
        <p className="text-xs text-muted-foreground basis-full">Applies to new approvals. Approved access keeps the rate it was approved at.</p>
      </div>
      <div className="rounded-xl border bg-white overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-muted-foreground"><tr>{["Advisor", "Share", ""].map((h) => <th key={h} className="text-left font-medium px-3 py-2.5">{h}</th>)}</tr></thead>
          <tbody>
            {advisors.map((a) => (
              <tr key={a.id} className="border-t" data-testid="rate-row">
                <td className="px-3 py-2">{a.name}<div className="text-xs text-muted-foreground">{a.sebiReg ?? ""}</div></td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <Input value={edit[a.id] ?? String(a.rate)} onChange={(e) => setEdit({ ...edit, [a.id]: e.target.value })} className="w-20 h-8" inputMode="decimal" /> %
                    {a.customRate === null && <span className="text-xs text-muted-foreground">default</span>}
                  </div>
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  {edit[a.id] !== undefined && <Button size="sm" variant="outline" onClick={() => save(`/api/admin/commission/rates/${a.id}`, Number(edit[a.id]))}><Save className="w-4 h-4" /></Button>}
                  {a.customRate !== null && <Button size="sm" variant="ghost" title="Back to default" onClick={() => save(`/api/admin/commission/rates/${a.id}`, null)}><RotateCcw className="w-4 h-4" /></Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function AdminCommission() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("waivers");
  const [advisorId, setAdvisorId] = useState("");
  const { data } = useQuery<{ defaultRate: number; advisors: AdvisorOpt[] }>({
    queryKey: ["/api/admin/commission/advisors"],
    queryFn: () => api("GET", "/api/admin/commission/advisors"),
  });
  const advisors = data?.advisors ?? [];
  return (
    <div className="space-y-5 max-w-7xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><Percent className="w-6 h-6 text-[#1446C8]" /> Advisor Commission</h1>
          <p className="text-sm text-muted-foreground">Platform share, waivers, and what is owed either way.</p>
        </div>
        {(tab === "dues" || tab === "credits") && (
          <Select value={advisorId || ALL} onValueChange={(v) => setAdvisorId(v === ALL ? "" : v)}>
            <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All advisors</SelectItem>
              {advisors.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>
      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        {TABS.map((t) => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)} data-testid={`ctab-${t.key}`}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${tab === t.key ? "bg-white shadow-sm font-medium" : "text-muted-foreground"}`}>
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>
      {tab === "waivers" && <WaiversTab advisors={advisors} />}
      {tab === "dues" && <DuesTab advisorId={advisorId} />}
      {tab === "credits" && <CreditsTab advisorId={advisorId} />}
      {tab === "rates" && data && <RatesTab advisors={advisors} defaultRate={data.defaultRate} />}
    </div>
  );
}
