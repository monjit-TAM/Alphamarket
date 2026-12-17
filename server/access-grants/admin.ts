// Admin side: approval queue, bulk approve / reject, fee edit, waiver override, end early.
import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { sessionUserId, resultRows } from "../advisor-clients/util";
import { MAX_BATCH, money, rateFor, waiverFor, activateReadyGrants, type Guard, type Waiver } from "./util";

const PAGE = 50;
const STATUSES = ["pending", "approved", "active", "rejected", "withdrawn", "lapsed", "ended"];

function ids(body: any): string[] {
  const list = Array.isArray(body?.ids) ? body.ids.map(String) : [];
  return Array.from(new Set(list)).slice(0, MAX_BATCH) as string[];
}

async function approveOne(id: string, adminId: string, force: { waive: boolean; reason: string } | null) {
  const [g] = resultRows<any>(await db.execute(sql`
    SELECT g.*, (SELECT count(*)::int FROM subscriptions s WHERE s.user_id = g.user_id AND s.strategy_id = g.strategy_id
                  AND s.status = 'active' AND (s.expires_at IS NULL OR s.expires_at > now())) AS live
    FROM access_grants g WHERE g.id = ${id}`));
  if (!g) return "Request not found";
  if (g.status !== "pending") return `Already ${g.status}`;
  if (g.live > 0) return "Client already has access to this strategy";

  const rate = await rateFor(g.advisor_id);
  let source: string | null = null;
  let reason: string | null = null;
  if (force?.waive) { source = "admin"; reason = force.reason; }
  else if (g.waiver_source === "admin") { source = "admin"; reason = g.waiver_reason; }
  else {
    const w = await waiverFor(g.advisor_id, g.user_id);
    if (w.waived) { source = w.source; reason = w.reason; }
  }
  const waived = !!source;
  const amount = g.mode === "direct" ? (waived ? 0 : money(Number(g.fee) * rate / 100)) : null;
  const commissionStatus = waived ? "waived" : g.mode === "direct" ? "due" : null;

  return db.transaction(async (tx) => {
    const locked = resultRows(await tx.execute(sql`
      UPDATE access_grants SET status = 'approved', decided_by = ${adminId}, decided_at = now(), updated_at = now(),
             commission_rate = ${rate}, commission_amount = ${amount}, commission_status = ${commissionStatus},
             waiver_source = ${source}, waiver_reason = ${reason}
      WHERE id = ${id} AND status = 'pending' RETURNING id`));
    if (!locked.length) return "Changed by someone else, refresh";
    if (g.mode === "direct") {
      const [sub] = resultRows<{ id: string }>(await tx.execute(sql`
        INSERT INTO subscriptions (plan_id, strategy_id, user_id, advisor_id, status, ekyc_done, risk_profiling)
        VALUES (${g.plan_id}, ${g.strategy_id}, ${g.user_id}, ${g.advisor_id}, 'pending_onboarding', false, false)
        RETURNING id`));
      await tx.execute(sql`UPDATE access_grants SET subscription_id = ${sub.id} WHERE id = ${id}`);
    }
    return null;
  });
}

export function registerAdminGrantRoutes(app: Express, requireAdmin: Guard) {
  app.get("/api/admin/grants", requireAdmin, async (req: Request, res: Response) => {
    try {
      const status = STATUSES.includes(String(req.query.status)) ? String(req.query.status) : "pending";
      const advisorId = String(req.query.advisorId ?? "");
      const q = String(req.query.q ?? "").trim().slice(0, 80);
      const like = `%${q}%`;
      const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
      const rows = resultRows<any>(await db.execute(sql`
        SELECT g.id, g.advisor_id AS "advisorId", g.user_id AS "userId", g.status, g.mode, g.fee,
               g.period_days AS "periodDays", g.note, g.commission_rate AS "commissionRate",
               g.commission_amount AS "commissionAmount", g.commission_status AS "commissionStatus",
               g.waiver_source AS "waiverSource", g.waiver_reason AS "waiverReason", g.reject_reason AS "rejectReason",
               g.created_at AS "createdAt", g.decided_at AS "decidedAt", g.activated_at AS "activatedAt",
               s.expires_at AS "expiresAt", s.status AS "subscriptionStatus",
               coalesce(a.company_name, a.username) AS "advisorName",
               coalesce(ac.name, u.username) AS "clientName", u.phone AS "clientPhone", u.email AS "clientEmail",
               st.name AS "strategyName", p.name AS "planName", p.amount AS "planPrice",
               d.username AS "decidedByName"
        FROM access_grants g
        JOIN users a ON a.id = g.advisor_id
        JOIN users u ON u.id = g.user_id
        LEFT JOIN advisor_clients ac ON ac.id = g.client_id
        JOIN strategies st ON st.id = g.strategy_id
        JOIN plans p ON p.id = g.plan_id
        LEFT JOIN subscriptions s ON s.id = g.subscription_id
        LEFT JOIN users d ON d.id = g.decided_by
        WHERE g.status = ${status} AND (${advisorId} = '' OR g.advisor_id = ${advisorId})
          AND (${q} = '' OR coalesce(ac.name, u.username) ILIKE ${like} OR u.email ILIKE ${like}
               OR coalesce(u.phone, '') ILIKE ${like} OR coalesce(a.company_name, a.username) ILIKE ${like}
               OR st.name ILIKE ${like})
        ORDER BY g.created_at ${status === "pending" ? sql`ASC` : sql`DESC`}
        LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`));
      if (status === "pending") {
        const rates = new Map<string, number>();
        // queue order = approval order: count first-N slots down row by row, as bulk approval would
        const claimed = new Map<string, Set<string>>();
        for (const r of rows) {
          if (!rates.has(r.advisorId)) rates.set(r.advisorId, await rateFor(r.advisorId));
          const rate = rates.get(r.advisorId)!;
          const w: { waived: boolean; source: string | null; reason: string | null; note?: string; slot?: Waiver["slot"] } =
            r.waiverSource === "admin"
              ? { waived: true, source: "admin", reason: r.waiverReason, note: "" }
              : await waiverFor(r.advisorId, r.userId);
          if (w.source === "first_n" || (!w.waived && w.slot)) {
            const s = w.slot!;
            const mine = claimed.get(r.advisorId) ?? new Set<string>();
            claimed.set(r.advisorId, mine);
            if (s.member || mine.has(r.userId)) Object.assign(w, { waived: true, source: "first_n", reason: s.reason, note: "already in first clients" });
            else if (s.used + mine.size < s.limit) { mine.add(r.userId); Object.assign(w, { waived: true, source: "first_n", reason: s.reason, note: `${s.used + mine.size} of ${s.limit}` }); }
            else Object.assign(w, { waived: false, source: null, reason: null, note: `first ${s.limit} used up` });
          }
          r.preview = {
            rate, waived: w.waived, source: w.source, reason: w.reason, note: w.note ?? "",
            commission: w.waived ? 0 : money(Number(r.fee) * rate / 100),
          };
        }
      }
      const counts = resultRows<{ status: string; n: number }>(await db.execute(sql`
        SELECT status, count(*)::int AS n FROM access_grants GROUP BY status`));
      res.json({ rows, page, pageSize: PAGE, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) });
    } catch (err) {
      console.error("[AccessGrants] admin list error:", err);
      res.status(500).send("Could not load requests");
    }
  });

  app.get("/api/admin/grants/pending-count", requireAdmin, async (_req: Request, res: Response) => {
    const [r] = resultRows<{ n: number }>(await db.execute(sql`
      SELECT count(*)::int AS n FROM access_grants WHERE status = 'pending'`));
    res.json({ count: r?.n ?? 0 });
  });

  app.patch("/api/admin/grants/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const fee = Math.round(Number(req.body?.fee) * 100) / 100;
      if (!Number.isFinite(fee) || fee <= 0 || fee > 10_000_000) return res.status(400).send("Enter a valid fee");
      const done = resultRows(await db.execute(sql`
        UPDATE access_grants SET fee = ${fee}, updated_at = now()
        WHERE id = ${String(req.params.id)} AND status = 'pending' AND mode = 'direct' RETURNING id`));
      if (!done.length) return res.status(400).send("Only a pending, already-paid request can be edited");
      res.json({ ok: true });
    } catch (err) {
      console.error("[AccessGrants] fee edit error:", err);
      res.status(500).send("Could not update the fee");
    }
  });

  app.post("/api/admin/grants/approve", requireAdmin, async (req: Request, res: Response) => {
    try {
      const adminId = sessionUserId(req)!;
      const list = ids(req.body);
      if (!list.length) return res.status(400).send("Nothing selected");
      const waive = req.body?.waive === true;
      const reason = String(req.body?.waiveReason ?? "").trim().slice(0, 200);
      if (waive && !reason) return res.status(400).send("Give a reason for the waiver");
      let approved = 0;
      const failed: { id: string; reason: string }[] = [];
      for (const id of list) {
        const err = await approveOne(id, adminId, waive ? { waive, reason } : null);
        if (err) failed.push({ id, reason: err }); else approved++;
      }
      res.json({ approved, failed });
    } catch (err) {
      console.error("[AccessGrants] approve error:", err);
      res.status(500).send("Could not approve");
    }
  });

  app.post("/api/admin/grants/reject", requireAdmin, async (req: Request, res: Response) => {
    try {
      const adminId = sessionUserId(req)!;
      const list = ids(req.body);
      const reason = String(req.body?.reason ?? "").trim().slice(0, 300);
      if (!list.length) return res.status(400).send("Nothing selected");
      if (!reason) return res.status(400).send("Give a reason so the advisor knows why");
      const done = resultRows(await db.execute(sql`
        UPDATE access_grants SET status = 'rejected', reject_reason = ${reason}, decided_by = ${adminId},
               decided_at = now(), updated_at = now()
        WHERE status = 'pending' AND id IN (${sql.join(list.map((i) => sql`${i}`), sql`, `)}) RETURNING id`));
      res.json({ rejected: done.length, skipped: list.length - done.length });
    } catch (err) {
      console.error("[AccessGrants] reject error:", err);
      res.status(500).send("Could not reject");
    }
  });

  // waive or un-waive one request; works before approval and on commission not yet paid
  app.post("/api/admin/grants/:id/waiver", requireAdmin, async (req: Request, res: Response) => {
    try {
      const waived = req.body?.waived === true;
      const reason = String(req.body?.reason ?? "").trim().slice(0, 200);
      if (waived && !reason) return res.status(400).send("Give a reason for the waiver");
      const [g] = resultRows<any>(await db.execute(sql`SELECT * FROM access_grants WHERE id = ${String(req.params.id)}`));
      if (!g) return res.status(404).send("Request not found");
      if (g.commission_status === "paid") return res.status(400).send("Commission already paid");
      if (!["pending", "approved", "active", "ended"].includes(g.status)) return res.status(400).send(`Request is ${g.status}`);
      if (g.status === "pending") {
        await db.execute(sql`UPDATE access_grants SET waiver_source = ${waived ? "admin" : null},
          waiver_reason = ${waived ? reason : null}, updated_at = now() WHERE id = ${g.id}`);
        return res.json({ ok: true });
      }
      const rate = Number(g.commission_rate);
      const base = g.mode === "direct" ? Number(g.fee)
        : g.payment_id ? Number(resultRows<any>(await db.execute(sql`SELECT amount FROM payments WHERE id = ${g.payment_id}`))[0]?.amount ?? 0)
        : null;
      const amount = base === null ? null : waived ? 0 : money(base * rate / 100);
      const status = waived ? "waived" : g.mode === "direct" ? "due" : null;
      await db.execute(sql`UPDATE access_grants SET commission_status = ${status}, commission_amount = ${amount},
        waiver_source = ${waived ? "admin" : null}, waiver_reason = ${waived ? reason : null}, updated_at = now()
        WHERE id = ${g.id}`);
      res.json({ ok: true });
    } catch (err) {
      console.error("[AccessGrants] waiver error:", err);
      res.status(500).send("Could not update the waiver");
    }
  });

  app.post("/api/admin/grants/:id/end", requireAdmin, async (req: Request, res: Response) => {
    try {
      const [g] = resultRows<any>(await db.execute(sql`
        UPDATE access_grants SET status = 'ended', ended_at = now(), updated_at = now()
        WHERE id = ${String(req.params.id)} AND status IN ('approved', 'active') RETURNING subscription_id, status`));
      if (!g) return res.status(400).send("Only an approved or active grant can be ended");
      if (g.subscription_id) {
        await db.execute(sql`UPDATE subscriptions SET status = 'cancelled', expires_at = least(coalesce(expires_at, now()), now())
          WHERE id = ${g.subscription_id} AND status IN ('active', 'pending_onboarding')`);
      }
      res.json({ ok: true });
    } catch (err) {
      console.error("[AccessGrants] end error:", err);
      res.status(500).send("Could not end the grant");
    }
  });

  app.post("/api/admin/grants/sweep", requireAdmin, async (_req: Request, res: Response) => {
    res.json({ activated: (await activateReadyGrants()).length });
  });
}
