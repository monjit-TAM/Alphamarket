// Investor dashboard: access an advisor arranged, with the steps left before calls start.
import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { CheckCircle2, Circle, ArrowRight, KeyRound, CreditCard, PartyPopper } from "lucide-react";

export interface MyGrant {
  id: string; status: string; mode: "direct" | "platform"; periodDays: number | null;
  strategyId: string; planId: string; subscriptionId: string | null; activatedAt: string | null; expiresAt: string | null;
  strategyName: string; planName: string; planPrice: string; advisorName: string; advisorSebi: string | null;
  esignDone: boolean; kycDone: boolean; riskRequired: boolean; riskDone: boolean; pmlaRequired: boolean; pmlaDone: boolean;
}

async function get<T>(url: string, method = "GET"): Promise<T> {
  const r = await fetch(url, { method, credentials: "include" });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

export function useMyGrants() {
  return useQuery<MyGrant[]>({ queryKey: ["/api/my/grants"], queryFn: () => get<MyGrant[]>("/api/my/grants") });
}

function steps(g: MyGrant) {
  const sub = g.subscriptionId ?? "";
  const list = [
    { key: "esign", label: "Sign the advisory agreement", done: g.esignDone, href: `/strategies/${g.strategyId}/esign-agreement?plan=${g.planId}` },
    { key: "kyc", label: "Verify KYC (PAN + Aadhaar)", done: g.kycDone, href: `/ekyc?subscriptionId=${sub}` },
  ];
  if (g.riskRequired) list.push({ key: "risk", label: "Complete risk profile", done: g.riskDone, href: `/risk-profiling?subscriptionId=${sub}` });
  if (g.pmlaRequired) list.push({ key: "pmla", label: "Verify bank account", done: g.pmlaDone, href: `/pmla-verify?subscriptionId=${sub}` });
  return list;
}

export function AdvisorAccessCards() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data } = useMyGrants();
  const checked = useRef(false);

  // all steps may already be done (e.g. coming back from the last one): start access right away
  useEffect(() => {
    if (!data || checked.current) return;
    checked.current = true;
    const ready = data.filter((g) => g.status === "approved" && g.mode === "direct" && steps(g).every((s) => s.done));
    if (!ready.length) return;
    Promise.all(ready.map((g) => get<{ started: boolean }>(`/api/my/grants/${g.id}/check`, "POST").catch(() => ({ started: false }))))
      .then((rs) => {
        if (rs.some((r) => r.started)) {
          toast({ title: "Your access has started" });
          qc.invalidateQueries({ queryKey: ["/api/my/grants"] });
          qc.invalidateQueries({ queryKey: ["/api/investor/subscriptions"] });
          qc.invalidateQueries({ queryKey: ["/api/investor/recommendations"] });
        }
      });
  }, [data]);

  if (!data?.length) return null;

  return (
    <div className="space-y-3" data-testid="advisor-access-cards">
      {data.map((g) => {
        if (g.status === "active") {
          return (
            <div key={g.id} className="flex items-center gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3" data-testid="grant-card-active">
              <PartyPopper className="w-5 h-5 text-green-700" />
              <span className="text-sm"><span className="font-medium">{g.strategyName}</span> by {g.advisorName} is active
                {g.expiresAt ? ` till ${new Date(g.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : ""}.</span>
            </div>
          );
        }
        if (g.mode === "platform") {
          return (
            <div key={g.id} className="rounded-xl border border-[#1446C8]/20 bg-[#1446C8]/[0.03] p-4 flex flex-col sm:flex-row sm:items-center gap-3" data-testid="grant-card-pay">
              <div className="flex-1">
                <div className="flex items-center gap-2 font-medium"><KeyRound className="w-4 h-4 text-[#1446C8]" /> {g.advisorName} has invited you to {g.strategyName}</div>
                <div className="text-sm text-muted-foreground">{g.planName} · ₹{Number(g.planPrice).toLocaleString("en-IN")}. Sign the agreement and pay to start.</div>
              </div>
              <Link href={`/strategies/${g.strategyId}/esign-agreement?plan=${g.planId}`}>
                <Button className="bg-[#E1231B] hover:bg-[#E1231B]/90"><CreditCard className="w-4 h-4 mr-1" /> Sign and pay</Button>
              </Link>
            </div>
          );
        }
        const list = steps(g);
        const next = list.find((s) => !s.done);
        const doneCount = list.filter((s) => s.done).length;
        return (
          <div key={g.id} className="rounded-xl border border-[#1446C8]/20 bg-white p-4 space-y-3" data-testid="grant-card-steps">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 font-medium"><KeyRound className="w-4 h-4 text-[#1446C8]" /> {g.advisorName} has given you {g.strategyName}</div>
                <div className="text-sm text-muted-foreground">{g.planName} · {g.periodDays} days, starts once these are done</div>
              </div>
              <span className="text-xs text-muted-foreground whitespace-nowrap">{doneCount}/{list.length}</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {list.map((s) => (
                <div key={s.key} className={`flex items-center gap-2 text-sm ${s.done ? "text-green-700" : ""}`}>
                  {s.done ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4 text-muted-foreground" />} {s.label}
                </div>
              ))}
            </div>
            {next && (
              <Link href={next.href}>
                <Button size="sm" className="bg-[#1446C8] hover:bg-[#1446C8]/90" data-testid={`grant-next-${next.key}`}>
                  {next.label} <ArrowRight className="w-4 h-4 ml-1" />
                </Button>
              </Link>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Replaces "Proceed to Payment" after e-sign when the advisor was already paid.
export function EsignNextButton({ strategyId, planId, onPay }: { strategyId: string; planId: string | null; onPay: () => void }) {
  const { data } = useMyGrants();
  const prepaid = data?.find((g) => g.mode === "direct" && g.status === "approved" && g.strategyId === strategyId && g.planId === planId);
  if (prepaid) {
    return (
      <Link href="/investor-dashboard">
        <Button data-testid="button-continue-after-esign">Continue setup <ArrowRight className="w-4 h-4 ml-1" /></Button>
      </Link>
    );
  }
  return (
    <Button onClick={onPay} data-testid="button-proceed-payment-after-esign">
      Proceed to Payment <ArrowRight className="w-4 h-4 ml-1" />
    </Button>
  );
}
