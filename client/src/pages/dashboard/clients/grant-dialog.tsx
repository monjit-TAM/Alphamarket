import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { KeyRound, CreditCard, Wallet, ShieldCheck, CheckCircle2, AlertTriangle } from "lucide-react";
import { api, type ClientRow } from "./api";

interface Plan { id: string; name: string; amount: number; durationDays: number | null }
interface StrategyOpt { id: string; name: string; type: string; plans: Plan[] }
interface Options { strategies: StrategyOpt[]; commissionRate: number }
interface Result { created: number; skipped: { clientId: string; name: string; reason: string }[] }

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export function GrantDialog({ open, onOpenChange, clients, onDone }: {
  open: boolean; onOpenChange: (v: boolean) => void; clients: ClientRow[]; onDone: () => void;
}) {
  const { data: opts } = useQuery<Options>({
    queryKey: ["/api/advisor/grant-options"],
    queryFn: () => api<Options>("GET", "/api/advisor/grant-options"),
    enabled: open,
  });
  const [strategyId, setStrategyId] = useState("");
  const [planId, setPlanId] = useState("");
  const [mode, setMode] = useState<"platform" | "direct">("platform");
  const [fee, setFee] = useState("");
  const [periodDays, setPeriodDays] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!open) return;
    setStrategyId(""); setPlanId(""); setMode("platform"); setFee(""); setPeriodDays(""); setNote("");
    setError(""); setResult(null);
  }, [open]);

  const strategy = opts?.strategies.find((s) => s.id === strategyId);
  const plan = strategy?.plans.find((p) => p.id === planId);
  const joined = useMemo(() => clients.filter((c) => c.userId), [clients]);
  const notJoined = clients.length - joined.length;

  useEffect(() => { if (plan) setFee(String(plan.amount)); }, [plan?.id]);

  async function submit() {
    setError("");
    if (!strategy || !plan) return setError("Choose a strategy and plan");
    if (mode === "direct") {
      if (!(Number(fee) >= plan.amount)) return setError(`Fee cannot be below the plan price of ${rupees(plan.amount)}`);
      if (!plan.durationDays && !(Number(periodDays) >= 1)) return setError("Enter the access period in days");
    }
    setBusy(true);
    try {
      const r = await api<Result>("POST", "/api/advisor/grants", {
        clientIds: clients.map((c) => c.id), strategyId, planId, mode,
        fee: mode === "direct" ? Number(fee) : undefined,
        periodDays: mode === "direct" && !plan.durationDays ? Number(periodDays) : undefined,
        note: note.trim() || undefined,
      });
      setResult(r);
      if (r.created) onDone();
    } catch (e: any) {
      setError(e?.message || "Could not send");
    } finally {
      setBusy(false);
    }
  }

  const ModeCard = ({ value, icon: Icon, title, sub }: { value: "platform" | "direct"; icon: any; title: string; sub: string }) => (
    <button type="button" onClick={() => setMode(value)} data-testid={`grant-mode-${value}`}
      className={`flex-1 rounded-xl border p-3 text-left transition ${mode === value ? "border-[#1446C8] bg-[#1446C8]/[0.05] ring-1 ring-[#1446C8]/30" : "hover:bg-slate-50"}`}>
      <Icon className={`w-5 h-5 mb-1 ${mode === value ? "text-[#1446C8]" : "text-muted-foreground"}`} />
      <div className="text-sm font-medium">{title}</div>
      <div className="text-xs text-muted-foreground">{sub}</div>
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><KeyRound className="w-5 h-5 text-[#1446C8]" /> Give access</DialogTitle>
          <DialogDescription>
            {joined.length} client{joined.length === 1 ? "" : "s"} selected
            {notJoined > 0 && <span className="text-[#E1231B]"> · {notJoined} not joined yet will be skipped</span>}
          </DialogDescription>
        </DialogHeader>

        {!result ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Strategy</Label>
                <Select value={strategyId} onValueChange={(v) => { setStrategyId(v); setPlanId(""); }}>
                  <SelectTrigger data-testid="grant-strategy"><SelectValue placeholder="Choose" /></SelectTrigger>
                  <SelectContent>
                    {opts?.strategies.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Plan</Label>
                <Select value={planId} onValueChange={setPlanId} disabled={!strategy}>
                  <SelectTrigger data-testid="grant-plan"><SelectValue placeholder="Choose" /></SelectTrigger>
                  <SelectContent>
                    {strategy?.plans.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.name} · {rupees(p.amount)}{p.durationDays ? ` / ${p.durationDays}d` : ""}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {opts && opts.strategies.length === 0 && <p className="text-sm text-[#E1231B]">Publish a strategy first.</p>}

            <div className="flex gap-3">
              <ModeCard value="platform" icon={CreditCard} title="Pays on AlphaMarket" sub={plan ? `${rupees(plan.amount)} via Razorpay` : "Client pays the plan price"} />
              <ModeCard value="direct" icon={Wallet} title="Already paid me" sub="You received the fee directly" />
            </div>

            {mode === "direct" && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="g-fee">Fee received (₹)</Label>
                  <Input id="g-fee" inputMode="decimal" value={fee} onChange={(e) => { setFee(e.target.value); setError(""); }} data-testid="grant-fee" />
                </div>
                {plan && !plan.durationDays ? (
                  <div className="space-y-1">
                    <Label htmlFor="g-days">Access for (days)</Label>
                    <Input id="g-days" inputMode="numeric" value={periodDays} onChange={(e) => setPeriodDays(e.target.value)} data-testid="grant-days" />
                  </div>
                ) : (
                  <div className="space-y-1">
                    <Label>Access for</Label>
                    <div className="h-9 flex items-center text-sm text-muted-foreground">{plan ? `${plan.durationDays} days` : "-"}</div>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor="g-note">Note for admin (optional)</Label>
              <Input id="g-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. paid by UPI on 12 Dec" />
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-[#1446C8]/[0.04] p-3 text-xs text-muted-foreground">
              <ShieldCheck className="w-4 h-4 text-[#1446C8] shrink-0 mt-0.5" />
              <span>
                Goes to AlphaMarket for approval. The client then signs the agreement and completes KYC before calls start.
                {mode === "direct" && opts && plan && Number(fee) > 0 &&
                  ` Platform share ${opts.commissionRate}% (${rupees(Math.round(Number(fee) * opts.commissionRate) / 100)}) unless waived.`}
              </span>
            </div>
            {error && <p className="text-sm text-[#E1231B]" data-testid="grant-error">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
              <Button onClick={submit} disabled={busy || !plan || joined.length === 0} className="bg-[#1446C8] hover:bg-[#1446C8]/90" data-testid="grant-submit">
                {busy ? "Sending..." : "Send for approval"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-green-700">
              <CheckCircle2 className="w-5 h-5" />
              <span className="font-medium" data-testid="grant-created">{result.created} sent for approval</span>
            </div>
            {result.skipped.length > 0 && (
              <div className="rounded-lg border text-sm max-h-48 overflow-y-auto">
                {result.skipped.map((s, i) => (
                  <div key={i} className="flex gap-2 px-3 py-2 border-b last:border-0">
                    <AlertTriangle className="w-4 h-4 text-[#E1231B] shrink-0 mt-0.5" />
                    <span><span className="font-medium">{s.name || "Client"}</span>: {s.reason}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end"><Button onClick={() => onOpenChange(false)} className="bg-[#1446C8] hover:bg-[#1446C8]/90">Done</Button></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
