// Shared rules for advisor-granted access: commission rates, waivers,
// activation once onboarding is complete, and the background sweep.
import { sql } from "drizzle-orm";
import { db } from "../db";
import { resultRows } from "../advisor-clients/util";

export const ONBOARDING_DAYS = 30; // approved but never started: lapses after this
export const MAX_BATCH = 500;
export type Guard = (req: any, res: any, next: any) => any;

const money = (n: number) => Math.round(n * 100) / 100;
export { money };

export async function setting(key: string): Promise<string | null> {
  const [row] = resultRows<{ value: string | null }>(await db.execute(sql`
    SELECT value FROM app_settings WHERE key = ${key}`));
  return row?.value ?? null;
}

export async function defaultRate(): Promise<number> {
  const v = Number(await setting("advisor_commission_default"));
  return Number.isFinite(v) && v >= 0 && v <= 100 ? v : 25;
}

export async function rateFor(advisorId: string): Promise<number> {
  const [row] = resultRows<{ rate: string }>(await db.execute(sql`
    SELECT rate FROM advisor_commission_rates WHERE advisor_id = ${advisorId}`));
  return row ? Number(row.rate) : defaultRate();
}

export interface Waiver {
  waived: boolean; source: "client" | "import" | "first_n" | null; reason: string | null; note?: string;
  slot?: { used: number; limit: number; member: boolean; reason: string };
}

// Checks the advisor's waiver rules for one investor, most specific first.
// claim=false only previews a first-N slot; approval passes claim=true.
export async function waiverFor(advisorId: string, userId: string): Promise<Waiver> {
  const [byClient] = resultRows<{ reason: string }>(await db.execute(sql`
    SELECT w.reason FROM commission_waivers w
    WHERE w.advisor_id = ${advisorId} AND w.active AND w.scope = 'client'
      AND w.client_id IN (SELECT id FROM advisor_clients WHERE advisor_id = ${advisorId} AND user_id = ${userId})
    ORDER BY w.created_at DESC LIMIT 1`));
  if (byClient) return { waived: true, source: "client", reason: byClient.reason };

  const [byImport] = resultRows<{ reason: string }>(await db.execute(sql`
    SELECT w.reason FROM commission_waivers w
    WHERE w.advisor_id = ${advisorId} AND w.active AND w.scope = 'import'
      AND w.import_id IN (SELECT import_id FROM advisor_clients
                          WHERE advisor_id = ${advisorId} AND user_id = ${userId} AND import_id IS NOT NULL)
    ORDER BY w.created_at DESC LIMIT 1`));
  if (byImport) return { waived: true, source: "import", reason: byImport.reason };

  const [firstN] = resultRows<{ first_n: number; reason: string }>(await db.execute(sql`
    SELECT first_n, reason FROM commission_waivers
    WHERE advisor_id = ${advisorId} AND active AND scope = 'first_n'
    ORDER BY created_at DESC LIMIT 1`));
  if (firstN) {
    const [u] = resultRows<{ used: number; mine: boolean }>(await db.execute(sql`
      SELECT count(DISTINCT user_id)::int AS used, bool_or(user_id = ${userId}) AS mine
      FROM access_grants
      WHERE advisor_id = ${advisorId} AND waiver_source = 'first_n' AND status IN ('approved', 'active', 'ended')`));
    const used = u?.used ?? 0;
    const slot = { used, limit: firstN.first_n, member: !!u?.mine, reason: firstN.reason };
    if (u?.mine) return { waived: true, source: "first_n", reason: firstN.reason, note: "already in first clients", slot };
    if (used < firstN.first_n) {
      return { waived: true, source: "first_n", reason: firstN.reason, note: `${used + 1} of ${firstN.first_n}`, slot };
    }
    return { waived: false, source: null, reason: null, note: `first ${firstN.first_n} already used`, slot };
  }
  return { waived: false, source: null, reason: null };
}

// Direct grants: switch on once e-sign + KYC (+ risk profile / PMLA when the advisor requires them) are done.
export async function activateReadyGrants(grantId = ""): Promise<string[]> {
  const rows = resultRows<{ id: string }>(await db.execute(sql`
    WITH ready AS (
      SELECT g.id AS gid, s.id AS sid, g.period_days, g.user_id, g.strategy_id, g.plan_id
      FROM access_grants g
      JOIN subscriptions s ON s.id = g.subscription_id AND s.status = 'pending_onboarding'
      JOIN users a ON a.id = g.advisor_id
      WHERE g.status = 'approved' AND g.mode = 'direct' AND (${grantId} = '' OR g.id = ${grantId})
        AND coalesce(s.ekyc_done, false)
        AND EXISTS (SELECT 1 FROM esign_agreements e WHERE e.user_id = g.user_id AND e.strategy_id = g.strategy_id
                    AND e.plan_id = g.plan_id AND e.status = 'signed')
        AND (NOT coalesce(a.require_risk_profiling, false) OR coalesce(s.risk_profiling, false)
             OR EXISTS (SELECT 1 FROM risk_profiles r WHERE r.subscription_id = s.id))
        AND (NOT coalesce(a.require_pmla, false) OR coalesce(s.pmla_done, false))
    ), subs AS (
      UPDATE subscriptions s
         SET status = 'active', starts_at = now(), expires_at = now() + make_interval(days => r.period_days)
        FROM ready r WHERE s.id = r.sid AND s.status = 'pending_onboarding'
      RETURNING s.id
    ), signed AS (
      UPDATE esign_agreements e SET subscription_id = r.sid
        FROM ready r
       WHERE e.user_id = r.user_id AND e.strategy_id = r.strategy_id AND e.plan_id = r.plan_id
         AND e.status = 'signed' AND e.subscription_id IS NULL
      RETURNING e.id
    )
    UPDATE access_grants g SET status = 'active', activated_at = now(), updated_at = now()
      FROM ready r WHERE g.id = r.gid AND r.sid IN (SELECT id FROM subs)
    RETURNING g.id`));
  return rows.map((r) => r.id);
}

// Platform grants: the client paid through the normal flow; tie that payment to the grant.
export async function linkPlatformPayments(): Promise<string[]> {
  const rows = resultRows<{ id: string }>(await db.execute(sql`
    WITH cand AS (
      SELECT DISTINCT ON (g.id) g.id AS gid, p.id AS pid, p.subscription_id AS sid, p.amount, p.paid_at
      FROM access_grants g
      JOIN payments p ON p.user_id = g.user_id AND p.strategy_id = g.strategy_id AND p.plan_id = g.plan_id
       AND p.status = 'PAID' AND p.subscription_id IS NOT NULL AND p.paid_at >= g.decided_at
      WHERE g.status = 'approved' AND g.mode = 'platform' AND g.payment_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM access_grants x WHERE x.payment_id = p.id)
      ORDER BY g.id, p.paid_at
    )
    UPDATE access_grants g
       SET status = 'active', payment_id = c.pid, subscription_id = c.sid, activated_at = c.paid_at,
           commission_amount = CASE WHEN g.commission_status = 'waived' THEN 0
                                    ELSE round(c.amount::numeric * g.commission_rate / 100, 2) END,
           updated_at = now()
      FROM cand c WHERE g.id = c.gid
    RETURNING g.id`));
  return rows.map((r) => r.id);
}

// Approved but never started within ONBOARDING_DAYS: close it so nothing is left hanging.
export async function lapseStaleGrants(): Promise<number> {
  const rows = resultRows<{ id: string }>(await db.execute(sql`
    WITH l AS (
      UPDATE access_grants SET status = 'lapsed', updated_at = now()
       WHERE status = 'approved' AND decided_at < now() - make_interval(days => ${ONBOARDING_DAYS})
      RETURNING id, subscription_id, mode
    ), s AS (
      UPDATE subscriptions sub SET status = 'cancelled'
        FROM l WHERE sub.id = l.subscription_id AND l.mode = 'direct' AND sub.status = 'pending_onboarding'
      RETURNING sub.id
    )
    SELECT id FROM l`));
  return rows.length;
}

export async function runSweep() {
  const linked = await linkPlatformPayments();
  const activated = await activateReadyGrants();
  const lapsed = await lapseStaleGrants();
  return { linked: linked.length, activated: activated.length, lapsed };
}

let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;
export function startGrantSweeper(everyMs = 60_000) {
  if (timer) return;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await runSweep();
      if (r.linked || r.activated || r.lapsed) console.log("[AccessGrants] sweep", JSON.stringify(r));
    } catch (err) {
      console.error("[AccessGrants] sweep error:", err);
    } finally {
      busy = false;
    }
  }, everyMs);
  timer.unref?.();
}
