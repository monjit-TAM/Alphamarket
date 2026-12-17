// Advisor side: ask for access for joined clients, see requests, withdraw pending ones.
import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { sessionUserId, resultRows, pgCode } from "../advisor-clients/util";
import { MAX_BATCH, rateFor, type Guard } from "./util";

const PAGE = 50;
const STATUSES = ["pending", "approved", "active", "rejected", "withdrawn", "lapsed", "ended"];

interface PlanRow { id: string; name: string; amount: string; duration_days: number | null }

async function optionsFor(advisorId: string) {
  const strategies = resultRows<{ id: string; name: string; type: string; plan_ids: string[] | null }>(
    await db.execute(sql`SELECT id, name, type, plan_ids FROM strategies
                         WHERE advisor_id = ${advisorId} AND status = 'Published' ORDER BY name`));
  const plans = resultRows<PlanRow>(await db.execute(sql`
    SELECT id, name, amount, duration_days FROM plans WHERE advisor_id = ${advisorId} ORDER BY amount::numeric`));
  return strategies.map((s) => ({
    id: s.id, name: s.name, type: s.type,
    plans: plans
      .filter((p) => !s.plan_ids?.length || s.plan_ids.includes(p.id))
      .map((p) => ({ id: p.id, name: p.name, amount: Number(p.amount), durationDays: p.duration_days })),
  }));
}

export function registerAdvisorGrantRoutes(app: Express, requireAdvisor: Guard) {
  app.get("/api/advisor/grant-options", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      res.json({ strategies: await optionsFor(advisorId), commissionRate: await rateFor(advisorId) });
    } catch (err) {
      console.error("[AccessGrants] options error:", err);
      res.status(500).send("Could not load your strategies");
    }
  });

  app.post("/api/advisor/grants", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      const b = req.body ?? {};
      const clientIds: string[] = Array.isArray(b.clientIds) ? b.clientIds.map(String) : [];
      if (!clientIds.length) return res.status(400).send("Choose at least one client");
      if (clientIds.length > MAX_BATCH) return res.status(400).send(`Up to ${MAX_BATCH} clients at a time`);
      const mode = b.mode === "direct" ? "direct" : b.mode === "platform" ? "platform" : null;
      if (!mode) return res.status(400).send("Choose how the client pays");

      const strategy = (await optionsFor(advisorId)).find((s) => s.id === String(b.strategyId));
      if (!strategy) return res.status(400).send("Choose one of your published strategies");
      const plan = strategy.plans.find((p) => p.id === String(b.planId));
      if (!plan) return res.status(400).send("This plan is not offered on that strategy");

      let fee = plan.amount;
      let periodDays = plan.durationDays;
      if (mode === "direct") {
        fee = Math.round(Number(b.fee) * 100) / 100;
        if (!Number.isFinite(fee) || fee <= 0) return res.status(400).send("Enter the fee the client paid you");
        if (fee < plan.amount) return res.status(400).send(`Fee cannot be below the plan price of ₹${plan.amount}`);
        if (fee > 10_000_000) return res.status(400).send("Fee looks too high");
        if (!periodDays) {
          periodDays = parseInt(String(b.periodDays), 10);
          if (!Number.isFinite(periodDays) || periodDays < 1 || periodDays > 3650) {
            return res.status(400).send("Enter the access period in days");
          }
        }
      }
      const note = String(b.note ?? "").trim().slice(0, 300) || null;

      const clients = resultRows<{ id: string; name: string; user_id: string | null; role: string | null;
                                   has_access: boolean; open_request: boolean }>(await db.execute(sql`
        SELECT ac.id, ac.name, ac.user_id, u.role,
          EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = ac.user_id AND s.strategy_id = ${strategy.id}
                    AND s.status = 'active' AND (s.expires_at IS NULL OR s.expires_at > now())) AS has_access,
          EXISTS (SELECT 1 FROM access_grants g WHERE g.user_id = ac.user_id AND g.strategy_id = ${strategy.id}
                    AND g.status IN ('pending', 'approved')) AS open_request
        FROM advisor_clients ac LEFT JOIN users u ON u.id = ac.user_id
        WHERE ac.advisor_id = ${advisorId} AND NOT ac.archived
          AND ac.id IN (${sql.join(clientIds.map((id) => sql`${id}`), sql`, `)})`));

      const skipped: { clientId: string; name: string; reason: string }[] = [];
      const found = new Set(clients.map((c) => c.id));
      for (const id of clientIds) if (!found.has(id)) skipped.push({ clientId: id, name: "", reason: "Not on your list" });

      let created = 0;
      for (const c of clients) {
        const skip = !c.user_id ? "Not joined yet. Send them your invite link first"
          : c.role !== "investor" ? "Not an investor account"
          : c.has_access ? "Already has access to this strategy"
          : c.open_request ? "A request is already open" : null;
        if (skip) { skipped.push({ clientId: c.id, name: c.name, reason: skip }); continue; }
        try {
          await db.execute(sql`
            INSERT INTO access_grants (advisor_id, user_id, client_id, strategy_id, plan_id, mode, fee, period_days, note)
            VALUES (${advisorId}, ${c.user_id}, ${c.id}, ${strategy.id}, ${plan.id}, ${mode}, ${fee}, ${periodDays}, ${note})`);
          created++;
        } catch (e) {
          if (pgCode(e) !== "23505") throw e;
          skipped.push({ clientId: c.id, name: c.name, reason: "A request is already open" });
        }
      }
      res.json({ created, skipped });
    } catch (err) {
      console.error("[AccessGrants] create error:", err);
      res.status(500).send("Could not send the request");
    }
  });

  app.get("/api/advisor/grants", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      const status = STATUSES.includes(String(req.query.status)) ? String(req.query.status) : "";
      const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
      const rows = resultRows(await db.execute(sql`
        SELECT g.id, g.status, g.mode, g.fee, g.period_days AS "periodDays", g.note,
               g.commission_status AS "commissionStatus", g.commission_amount AS "commissionAmount",
               g.waiver_source AS "waiverSource", g.reject_reason AS "rejectReason",
               g.created_at AS "createdAt", g.decided_at AS "decidedAt", g.activated_at AS "activatedAt",
               s.expires_at AS "expiresAt",
               coalesce(ac.name, u.username) AS "clientName", u.phone AS "clientPhone",
               st.name AS "strategyName", p.name AS "planName"
        FROM access_grants g
        JOIN users u ON u.id = g.user_id
        LEFT JOIN advisor_clients ac ON ac.id = g.client_id
        JOIN strategies st ON st.id = g.strategy_id
        JOIN plans p ON p.id = g.plan_id
        LEFT JOIN subscriptions s ON s.id = g.subscription_id
        WHERE g.advisor_id = ${advisorId} AND (${status} = '' OR g.status = ${status})
        ORDER BY g.created_at DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`));
      const counts = resultRows<{ status: string; n: number }>(await db.execute(sql`
        SELECT status, count(*)::int AS n FROM access_grants WHERE advisor_id = ${advisorId} GROUP BY status`));
      const [due] = resultRows<{ due: string }>(await db.execute(sql`
        SELECT coalesce(sum(commission_amount), 0) AS due FROM access_grants
        WHERE advisor_id = ${advisorId} AND mode = 'direct' AND activated_at IS NOT NULL
          AND commission_status IN ('due', 'invoiced')`));
      res.json({
        rows, page, pageSize: PAGE,
        counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
        commissionDue: Number(due?.due ?? 0),
      });
    } catch (err) {
      console.error("[AccessGrants] list error:", err);
      res.status(500).send("Could not load access requests");
    }
  });

  app.delete("/api/advisor/grants/:id", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      const done = resultRows(await db.execute(sql`
        UPDATE access_grants SET status = 'withdrawn', updated_at = now()
        WHERE id = ${String(req.params.id)} AND advisor_id = ${advisorId} AND status = 'pending' RETURNING id`));
      if (!done.length) return res.status(400).send("Only pending requests can be withdrawn");
      res.json({ ok: true });
    } catch (err) {
      console.error("[AccessGrants] withdraw error:", err);
      res.status(500).send("Could not withdraw the request");
    }
  });
}
