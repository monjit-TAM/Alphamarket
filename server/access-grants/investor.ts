// Investor side: access an advisor has arranged, and the steps left before it starts.
import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { sessionUserId, resultRows } from "../advisor-clients/util";
import { activateReadyGrants, type Guard } from "./util";

async function myGrants(userId: string) {
  return resultRows<any>(await db.execute(sql`
    SELECT g.id, g.status, g.mode, g.period_days AS "periodDays", g.strategy_id AS "strategyId", g.plan_id AS "planId",
           g.subscription_id AS "subscriptionId", g.activated_at AS "activatedAt", s.expires_at AS "expiresAt",
           st.name AS "strategyName", p.name AS "planName", p.amount AS "planPrice",
           coalesce(a.company_name, a.username) AS "advisorName", a.sebi_reg_number AS "advisorSebi",
           EXISTS (SELECT 1 FROM esign_agreements e WHERE e.user_id = g.user_id AND e.strategy_id = g.strategy_id
                   AND e.plan_id = g.plan_id AND e.status = 'signed') AS "esignDone",
           coalesce(s.ekyc_done, false) AS "kycDone",
           coalesce(a.require_risk_profiling, false) AS "riskRequired",
           (coalesce(s.risk_profiling, false) OR EXISTS (SELECT 1 FROM risk_profiles r WHERE r.subscription_id = s.id)) AS "riskDone",
           coalesce(a.require_pmla, false) AS "pmlaRequired", coalesce(s.pmla_done, false) AS "pmlaDone"
    FROM access_grants g
    JOIN users a ON a.id = g.advisor_id
    JOIN strategies st ON st.id = g.strategy_id
    JOIN plans p ON p.id = g.plan_id
    LEFT JOIN subscriptions s ON s.id = g.subscription_id
    WHERE g.user_id = ${userId}
      AND (g.status = 'approved' OR (g.status = 'active' AND g.activated_at > now() - interval '3 days'))
    ORDER BY g.decided_at DESC`));
}

export function registerInvestorGrantRoutes(app: Express, requireAuth: Guard) {
  app.get("/api/my/grants", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = sessionUserId(req);
      if (!userId) return res.status(401).send("Not signed in");
      res.json(await myGrants(userId));
    } catch (err) {
      console.error("[AccessGrants] my grants error:", err);
      res.status(500).send("Could not load your access");
    }
  });

  // called by the dashboard after each onboarding step, so access starts at once
  app.post("/api/my/grants/:id/check", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = sessionUserId(req);
      if (!userId) return res.status(401).send("Not signed in");
      const mine = resultRows(await db.execute(sql`
        SELECT 1 FROM access_grants WHERE id = ${String(req.params.id)} AND user_id = ${userId}`));
      if (!mine.length) return res.status(404).send("Not found");
      const started = (await activateReadyGrants(String(req.params.id))).length > 0;
      const grant = (await myGrants(userId)).find((g) => g.id === String(req.params.id)) ?? null;
      res.json({ started, grant });
    } catch (err) {
      console.error("[AccessGrants] check error:", err);
      res.status(500).send("Could not check");
    }
  });
}
