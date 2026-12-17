import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Navbar } from "@/components/navbar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { attachToAdvisor, clearAdvisorRef, saveAdvisorRef } from "@/lib/advisor-ref";
import { ShieldCheck, Bell, Zap, PieChart, Ticket, ArrowRight } from "lucide-react";

interface Invite { advisorId: string; name: string; logoUrl: string | null; sebiRegNumber: string | null }

const PERKS = [
  { icon: Bell, text: "Get every call and update first" },
  { icon: Zap, text: "Trade with your own broker" },
  { icon: PieChart, text: "Track your portfolio in one place" },
];

export default function JoinPage({ params }: { params?: { code?: string } }) {
  const code = (params?.code ?? "").toUpperCase().trim();
  const [, setLocation] = useLocation();
  const { user, isLoading: authLoading } = useAuth();
  const { toast } = useToast();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "bad">(code ? "loading" : "bad");
  const [entry, setEntry] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!code) { setState("bad"); return; }
    let seen = false;
    try { seen = sessionStorage.getItem(`am_join_${code}`) === "1"; sessionStorage.setItem(`am_join_${code}`, "1"); } catch {}
    setState("loading");
    fetch(`/api/join/${encodeURIComponent(code)}${seen ? "" : "?visit=1"}`)
      .then(async (r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: Invite) => { setInvite(d); setState("ok"); })
      .catch(() => setState("bad"));
  }, [code]);

  // signed-out visitors: remember the code until they sign up or sign in
  useEffect(() => {
    if (state === "ok" && !authLoading && !user) saveAdvisorRef(code);
  }, [state, authLoading, user, code]);

  async function connect() {
    setBusy(true);
    const r = await attachToAdvisor(code);
    setBusy(false);
    clearAdvisorRef();
    if (r.ok) {
      toast({ title: r.already ? `You are already connected with ${invite?.name}` : `You are now connected with ${invite?.name}` });
      setLocation(`/advisors/${invite?.advisorId}`);
    } else {
      toast({ title: r.error || "Could not connect", variant: "destructive" });
    }
  }

  const initials = (invite?.name ?? "").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen bg-white">
      <Navbar />
      <div className="max-w-md mx-auto px-4 py-10 md:py-16">
        {state === "loading" && <Skeleton className="h-80 w-full rounded-2xl" />}

        {state === "ok" && invite && (
          <div className="rounded-2xl border border-[#1446C8]/15 bg-white shadow-sm overflow-hidden" data-testid="join-card">
            <div className="bg-[#1446C8]/[0.05] px-6 pt-8 pb-6 text-center">
              {invite.logoUrl
                ? <img src={invite.logoUrl} alt="" className="w-16 h-16 rounded-xl object-contain mx-auto bg-white border" />
                : <div className="w-16 h-16 rounded-xl mx-auto bg-[#1446C8] text-white text-xl font-semibold flex items-center justify-center">{initials}</div>}
              <h1 className="mt-4 text-xl font-semibold text-[#0F1A2E]" data-testid="join-name">{invite.name}</h1>
              <p className="text-sm text-muted-foreground">invites you to AlphaMarket</p>
              {invite.sebiRegNumber && (
                <p className="mt-2 inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 rounded-full px-2.5 py-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> SEBI Reg. {invite.sebiRegNumber}
                </p>
              )}
            </div>
            <div className="px-6 py-5 space-y-3">
              {PERKS.map((p) => (
                <div key={p.text} className="flex items-center gap-3 text-sm">
                  <span className="rounded-lg bg-[#E1231B]/10 p-1.5"><p.icon className="w-4 h-4 text-[#E1231B]" /></span>{p.text}
                </div>
              ))}
            </div>
            <div className="px-6 pb-6 space-y-2">
              {authLoading ? <Skeleton className="h-10 w-full" /> : !user ? (
                <>
                  <Button className="w-full bg-[#E1231B] hover:bg-[#E1231B]/90" onClick={() => setLocation("/register")} data-testid="join-register">
                    Create free account <ArrowRight className="w-4 h-4 ml-1" />
                  </Button>
                  <Button variant="outline" className="w-full" onClick={() => setLocation("/login")} data-testid="join-login">
                    I already have an account
                  </Button>
                  <p className="text-center text-xs text-muted-foreground pt-1">Invite code <span className="font-semibold tracking-wider">{code}</span> is saved</p>
                </>
              ) : user.role === "investor" ? (
                <Button className="w-full bg-[#E1231B] hover:bg-[#E1231B]/90" onClick={connect} disabled={busy} data-testid="join-connect">
                  {busy ? "Connecting..." : `Connect with ${invite.name}`}
                </Button>
              ) : (
                <p className="text-sm text-center text-muted-foreground">You are signed in as an advisor. Invite links are for investors.</p>
              )}
            </div>
          </div>
        )}

        {state === "bad" && (
          <div className="rounded-2xl border bg-white p-6 text-center space-y-4" data-testid="join-enter">
            <Ticket className="w-10 h-10 mx-auto text-[#1446C8]" />
            <div>
              <h1 className="text-lg font-semibold">{code ? "This invite code is not valid" : "Have an invite code?"}</h1>
              <p className="text-sm text-muted-foreground">Enter the code your advisor shared with you.</p>
            </div>
            <form className="flex gap-2" onSubmit={(e) => {
              e.preventDefault();
              const c = entry.toUpperCase().replace(/[^A-Z0-9]/g, "");
              if (c.length >= 4) setLocation(`/join/${c}`);
            }}>
              <Input value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="e.g. RAVI7KQ2" maxLength={16} className="uppercase tracking-wider" data-testid="join-code-input" />
              <Button type="submit" className="bg-[#1446C8] hover:bg-[#1446C8]/90">Go</Button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
