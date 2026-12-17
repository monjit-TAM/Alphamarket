// Keeps an advisor invite code in the browser until the visitor is signed in,
// then links them to that advisor. Works for email sign-up, login and Google.
import { useEffect } from "react";
import { toast } from "@/hooks/use-toast";

const KEY = "am_adv_ref";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
let inFlight = false;

export function saveAdvisorRef(code: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() })); } catch {}
}

export function clearAdvisorRef() {
  try { localStorage.removeItem(KEY); } catch {}
}

export function pendingAdvisorRef(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!v?.code || Date.now() - Number(v.at) > MAX_AGE_MS) { clearAdvisorRef(); return null; }
    return String(v.code);
  } catch { return null; }
}

export async function attachToAdvisor(code: string): Promise<{ ok: boolean; already?: boolean; advisorName?: string; error?: string; retry?: boolean }> {
  try {
    const res = await fetch(`/api/join/${encodeURIComponent(code)}/attach`, { method: "POST", credentials: "include" });
    if (res.ok) return await res.json();
    return { ok: false, error: await res.text(), retry: res.status >= 500 || res.status === 401 };
  } catch {
    return { ok: false, error: "Network error", retry: true };
  }
}

export function useAdvisorRefAttach(user: { id: string; role?: string | null } | null) {
  useEffect(() => {
    if (!user || inFlight) return;
    const code = pendingAdvisorRef();
    if (!code) return;
    if (user.role && user.role !== "investor") { clearAdvisorRef(); return; }
    inFlight = true;
    attachToAdvisor(code).then((r) => {
      if (r.ok) {
        clearAdvisorRef();
        if (!r.already) toast({ title: `You are now connected with ${r.advisorName ?? "your advisor"}` });
      } else if (!r.retry) {
        clearAdvisorRef();
      }
    }).finally(() => { inFlight = false; });
  }, [user?.id]);
}
