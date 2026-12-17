import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Gift, User, FileSpreadsheet, ListOrdered, Plus } from "lucide-react";
import { api } from "@/pages/dashboard/clients/api";
import { shortDate } from "./shared";

export interface AdvisorOpt { id: string; name: string; rate: number; customRate: string | null; pending: number; waivers: number; sebiReg: string | null }
interface Waiver {
  id: string; advisorName: string; scope: "client" | "import" | "first_n"; firstN: number | null; firstNUsed: number | null;
  reason: string; active: boolean; createdAt: string; clientName: string | null; clientPhone: string | null;
  importFile: string | null; importRows: number | null; importDate: string | null;
}
const SCOPES = [
  { key: "first_n", label: "First N clients", icon: ListOrdered },
  { key: "import", label: "An uploaded list", icon: FileSpreadsheet },
  { key: "client", label: "One client", icon: User },
] as const;

export function WaiversTab({ advisors }: { advisors: AdvisorOpt[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [advisorId, setAdvisorId] = useState("");
  const [scope, setScope] = useState<"client" | "import" | "first_n">("first_n");
  const [firstN, setFirstN] = useState("10");
  const [importId, setImportId] = useState("");
  const [clientQ, setClientQ] = useState("");
  const [clientId, setClientId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setImportId(""); setClientId(""); setClientQ(""); }, [advisorId]);

  const { data: waivers } = useQuery<Waiver[]>({
    queryKey: ["/api/admin/commission/waivers", advisorId],
    queryFn: () => api("GET", `/api/admin/commission/waivers?advisorId=${advisorId}`),
  });
  const { data: imports } = useQuery<{ id: string; fileName: string | null; inserted: number; createdAt: string }[]>({
    queryKey: ["/api/admin/commission/imports", advisorId],
    queryFn: () => api("GET", `/api/admin/commission/advisors/${advisorId}/imports`),
    enabled: !!advisorId && scope === "import",
  });
  const { data: clients } = useQuery<{ id: string; name: string; phone: string | null; joined: boolean }[]>({
    queryKey: ["/api/admin/commission/clients", advisorId, clientQ],
    queryFn: () => api("GET", `/api/admin/commission/advisors/${advisorId}/clients?q=${encodeURIComponent(clientQ)}`),
    enabled: !!advisorId && scope === "client",
  });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("POST", "/api/admin/commission/waivers", {
        advisorId, scope, reason, firstN: scope === "first_n" ? Number(firstN) : undefined,
        importId: scope === "import" ? importId : undefined, clientId: scope === "client" ? clientId : undefined,
      });
      toast({ title: "Waiver saved" });
      setReason("");
      qc.invalidateQueries({ queryKey: ["/api/admin/commission/waivers"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/commission/advisors"] });
    } catch (x: any) {
      toast({ title: x?.message || "Could not save", variant: "destructive" });
    } finally { setBusy(false); }
  }

  async function setActive(w: Waiver, active: boolean) {
    await api("PATCH", `/api/admin/commission/waivers/${w.id}`, { active });
    qc.invalidateQueries({ queryKey: ["/api/admin/commission/waivers"] });
  }

  const ready = advisorId && reason.trim() && (scope === "first_n" ? Number(firstN) > 0 : scope === "import" ? importId : clientId);

  return (
    <div className="grid lg:grid-cols-[380px_1fr] gap-5">
      <form onSubmit={save} className="rounded-xl border bg-white p-4 space-y-3 h-fit">
        <div className="font-medium flex items-center gap-2"><Gift className="w-4 h-4 text-green-700" /> New waiver</div>
        <div className="space-y-1">
          <Label>Advisor</Label>
          <Select value={advisorId} onValueChange={setAdvisorId}>
            <SelectTrigger data-testid="waiver-advisor"><SelectValue placeholder="Choose advisor" /></SelectTrigger>
            <SelectContent>{advisors.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {SCOPES.map((s) => (
            <button key={s.key} type="button" onClick={() => setScope(s.key)} data-testid={`waiver-scope-${s.key}`}
              className={`rounded-lg border p-2 text-xs text-center ${scope === s.key ? "border-[#1446C8] bg-[#1446C8]/[0.05] text-[#1446C8]" : "hover:bg-slate-50"}`}>
              <s.icon className="w-4 h-4 mx-auto mb-1" />{s.label}
            </button>
          ))}
        </div>
        {scope === "first_n" && (
          <div className="space-y-1">
            <Label>How many clients</Label>
            <Input value={firstN} onChange={(e) => setFirstN(e.target.value)} inputMode="numeric" data-testid="waiver-firstn" />
            <p className="text-xs text-muted-foreground">Counts clients as they are approved. Replaces any earlier first-N rule for this advisor.</p>
          </div>
        )}
        {scope === "import" && (
          <div className="space-y-1">
            <Label>Uploaded list</Label>
            <Select value={importId} onValueChange={setImportId} disabled={!advisorId}>
              <SelectTrigger><SelectValue placeholder={advisorId ? "Choose upload" : "Choose advisor first"} /></SelectTrigger>
              <SelectContent>{imports?.map((i) => <SelectItem key={i.id} value={i.id}>{i.fileName || "Upload"} · {i.inserted} added · {shortDate(i.createdAt)}</SelectItem>)}</SelectContent>
            </Select>
            {imports && imports.length === 0 && <p className="text-xs text-muted-foreground">This advisor has not uploaded a list.</p>}
          </div>
        )}
        {scope === "client" && (
          <div className="space-y-1">
            <Label>Client</Label>
            <Input value={clientQ} onChange={(e) => { setClientQ(e.target.value); setClientId(""); }} placeholder="Search name or mobile" disabled={!advisorId} />
            <div className="max-h-36 overflow-y-auto rounded-md border empty:hidden">
              {clients?.map((c) => (
                <button key={c.id} type="button" onClick={() => setClientId(c.id)}
                  className={`w-full text-left px-2 py-1.5 text-sm border-b last:border-0 ${clientId === c.id ? "bg-[#1446C8]/10" : "hover:bg-slate-50"}`}>
                  {c.name} <span className="text-xs text-muted-foreground">{c.phone ?? ""}{c.joined ? "" : " · not joined"}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="space-y-1">
          <Label>Reason</Label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. Launch offer" data-testid="waiver-reason" />
        </div>
        <Button type="submit" disabled={!ready || busy} className="w-full bg-[#1446C8] hover:bg-[#1446C8]/90" data-testid="waiver-save">
          <Plus className="w-4 h-4 mr-1" /> Save waiver
        </Button>
      </form>

      <div className="rounded-xl border bg-white overflow-x-auto h-fit">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-muted-foreground">
            <tr>{["Advisor", "Covers", "Reason", "Added", "On"].map((h) => <th key={h} className="text-left font-medium px-3 py-2.5">{h}</th>)}</tr>
          </thead>
          <tbody>
            {waivers?.length === 0 && <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">No waivers yet.</td></tr>}
            {waivers?.map((w) => (
              <tr key={w.id} className={`border-t ${w.active ? "" : "opacity-50"}`} data-testid="waiver-row">
                <td className="px-3 py-2.5">{w.advisorName}</td>
                <td className="px-3 py-2.5">
                  {w.scope === "first_n" && <>First {w.firstN} clients <Badge variant="outline" className="ml-1 text-[10px]">{w.firstNUsed ?? 0} used</Badge></>}
                  {w.scope === "import" && <>{w.importFile || "Upload"} <span className="text-xs text-muted-foreground">({w.importRows} on {shortDate(w.importDate)})</span></>}
                  {w.scope === "client" && <>{w.clientName} <span className="text-xs text-muted-foreground">{w.clientPhone ?? ""}</span></>}
                </td>
                <td className="px-3 py-2.5">{w.reason}</td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">{shortDate(w.createdAt)}</td>
                <td className="px-3 py-2.5"><Switch checked={w.active} onCheckedChange={(v) => setActive(w, v)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
