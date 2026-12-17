// Admin commission desk: rates, waiver rules, dues from already-paid grants,
// and crediting the advisor's share of payments taken on AlphaMarket.
import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { sessionUserId, resultRows } from "../advisor-clients/util";
import { MAX_BATCH, money, defaultRate, setting, waiverFor, type Guard } from "./util";

const inList = (list: string[]) => sql.join(list.map((i) => sql`${i}`), sql`, `);
const pickIds = (b: any) => (Array.isArray(b?.ids) ? Array.from(new Set(b.ids.map(String))) : []).slice(0, MAX_BATCH) as string[];
const validRate = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null; };

// Paid payments since tracking began, with the platform / advisor split.
async function paymentRows(advisorId: string) {
  const from = (await setting("commission_tracking_from")) || "2100-01-01";
  const rows = resultRows<any>(await db.execute(sql`
    SELECT p.id, p.order_id AS "orderId", p.amount, p.paid_at AS "paidAt", p.user_id AS "userId",
           p.advisor_id AS "advisorId", coalesce(a.company_name, a.username) AS "advisorName",
           u.username AS "clientName", st.name AS "strategyName", pl.name AS "planName",
           g.id AS "grantId", g.commission_rate AS "grantRate", g.commission_status AS "grantCommissionStatus",
           c.advisor_share AS "creditedShare", c.credited_at AS "creditedAt",
           coalesce(r.rate, NULL) AS "advisorRate"
    FROM payments p
    JOIN users a ON a.id = p.advisor_id
    JOIN users u ON u.id = p.user_id
    LEFT JOIN strategies st ON st.id = p.strategy_id
    LEFT JOIN plans pl ON pl.id = p.plan_id
    LEFT JOIN access_grants g ON g.payment_id = p.id
    LEFT JOIN commission_payment_credits c ON c.payment_id = p.id
    LEFT JOIN advisor_commission_rates r ON r.advisor_id = p.advisor_id
    WHERE p.status = 'PAID' AND p.paid_at >= ${from}::timestamp AND (${advisorId} = '' OR p.advisor_id = ${advisorId})
    ORDER BY p.paid_at DESC LIMIT 500`));
  const def = await defaultRate();
  for (const r of rows) {
    const rate = r.grantId ? Number(r.grantRate) : r.advisorRate !== null ? Number(r.advisorRate) : def;
    const waived = r.grantId ? r.grantCommissionStatus === "waived" : (await waiverFor(r.advisorId, r.userId)).waived;
    const gross = Number(r.amount);
    r.rate = rate; r.waived = waived; r.gross = gross;
    r.platformShare = waived ? 0 : money(gross * rate / 100);
    r.advisorShare = money(gross - r.platformShare);
    r.credited = r.creditedAt !== null;
  }
  return { from, rows };
}

export function registerCommissionRoutes(app: Express, requireAdmin: Guard) {
  app.get("/api/admin/commission/advisors", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const def = await defaultRate();
      const rows = resultRows<any>(await db.execute(sql`
        SELECT u.id, coalesce(u.company_name, u.username) AS name, u.sebi_reg_number AS "sebiReg", r.rate AS "customRate",
          (SELECT count(*)::int FROM access_grants g WHERE g.advisor_id = u.id AND g.status = 'pending') AS pending,
          (SELECT count(*)::int FROM commission_waivers w WHERE w.advisor_id = u.id AND w.active) AS waivers
        FROM users u LEFT JOIN advisor_commission_rates r ON r.advisor_id = u.id
        WHERE u.role = 'advisor' ORDER BY name`));
      res.json({ defaultRate: def, advisors: rows.map((r) => ({ ...r, rate: r.customRate !== null ? Number(r.customRate) : def })) });
    } catch (err) {
      console.error("[Commission] advisors error:", err);
      res.status(500).send("Could not load advisors");
    }
  });

  app.put("/api/admin/commission/default", requireAdmin, async (req: Request, res: Response) => {
    const rate = validRate(req.body?.rate);
    if (rate === null) return res.status(400).send("Rate must be between 0 and 100");
    await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES ('advisor_commission_default', ${String(rate)}, now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
    res.json({ ok: true });
  });

  app.put("/api/admin/commission/rates/:advisorId", requireAdmin, async (req: Request, res: Response) => {
    const adminId = sessionUserId(req);
    if (req.body?.rate === null) {
      await db.execute(sql`DELETE FROM advisor_commission_rates WHERE advisor_id = ${String(req.params.advisorId)}`);
      return res.json({ ok: true });
    }
    const rate = validRate(req.body?.rate);
    if (rate === null) return res.status(400).send("Rate must be between 0 and 100");
    await db.execute(sql`INSERT INTO advisor_commission_rates (advisor_id, rate, updated_by, updated_at)
      VALUES (${String(req.params.advisorId)}, ${rate}, ${adminId}, now())
      ON CONFLICT (advisor_id) DO UPDATE SET rate = EXCLUDED.rate, updated_by = EXCLUDED.updated_by, updated_at = now()`);
    res.json({ ok: true });
  });

  // ── waiver rules ──
  app.get("/api/admin/commission/waivers", requireAdmin, async (req: Request, res: Response) => {
    const advisorId = String(req.query.advisorId ?? "");
    res.json(resultRows(await db.execute(sql`
      SELECT w.id, w.advisor_id AS "advisorId", coalesce(a.company_name, a.username) AS "advisorName", w.scope,
             w.first_n AS "firstN", w.reason, w.active, w.created_at AS "createdAt",
             ac.name AS "clientName", ac.phone AS "clientPhone", i.file_name AS "importFile",
             i.inserted AS "importRows", i.created_at AS "importDate",
             CASE WHEN w.scope = 'first_n' THEN (SELECT count(DISTINCT g.user_id)::int FROM access_grants g
               WHERE g.advisor_id = w.advisor_id AND g.waiver_source = 'first_n'
                 AND g.status IN ('approved', 'active', 'ended')) END AS "firstNUsed"
      FROM commission_waivers w JOIN users a ON a.id = w.advisor_id
      LEFT JOIN advisor_clients ac ON ac.id = w.client_id
      LEFT JOIN advisor_client_imports i ON i.id = w.import_id
      WHERE (${advisorId} = '' OR w.advisor_id = ${advisorId})
      ORDER BY w.active DESC, w.created_at DESC`)));
  });

  app.post("/api/admin/commission/waivers", requireAdmin, async (req: Request, res: Response) => {
    try {
      const b = req.body ?? {};
      const advisorId = String(b.advisorId ?? "");
      const reason = String(b.reason ?? "").trim().slice(0, 200);
      if (!advisorId) return res.status(400).send("Choose an advisor");
      if (!reason) return res.status(400).send("Give a reason");
      const scope = ["client", "import", "first_n"].includes(b.scope) ? b.scope : null;
      if (!scope) return res.status(400).send("Choose what the waiver covers");
      const clientId = scope === "client" ? String(b.clientId ?? "") : null;
      const importId = scope === "import" ? String(b.importId ?? "") : null;
      const firstN = scope === "first_n" ? parseInt(String(b.firstN), 10) : null;
      if (scope === "first_n" && (!firstN || firstN < 1 || firstN > 100000)) return res.status(400).send("Enter how many clients");
      if (clientId !== null) {
        const ok = resultRows(await db.execute(sql`SELECT 1 FROM advisor_clients WHERE id = ${clientId} AND advisor_id = ${advisorId}`));
        if (!ok.length) return res.status(400).send("Client not found for this advisor");
      }
      if (importId !== null) {
        const ok = resultRows(await db.execute(sql`SELECT 1 FROM advisor_client_imports WHERE id = ${importId} AND advisor_id = ${advisorId}`));
        if (!ok.length) return res.status(400).send("Upload not found for this advisor");
      }
      if (scope === "first_n") {
        await db.execute(sql`UPDATE commission_waivers SET active = false WHERE advisor_id = ${advisorId} AND scope = 'first_n'`);
      }
      await db.execute(sql`INSERT INTO commission_waivers (advisor_id, scope, client_id, import_id, first_n, reason, created_by)
        VALUES (${advisorId}, ${scope}, ${clientId}, ${importId}, ${firstN}, ${reason}, ${sessionUserId(req)})`);
      res.json({ ok: true });
    } catch (err) {
      console.error("[Commission] waiver create error:", err);
      res.status(500).send("Could not save the waiver");
    }
  });

  app.patch("/api/admin/commission/waivers/:id", requireAdmin, async (req: Request, res: Response) => {
    if (typeof req.body?.active !== "boolean") return res.status(400).send("Nothing to change");
    await db.execute(sql`UPDATE commission_waivers SET active = ${req.body.active} WHERE id = ${String(req.params.id)}`);
    res.json({ ok: true });
  });

  // pickers for the waiver form
  app.get("/api/admin/commission/advisors/:id/imports", requireAdmin, async (req: Request, res: Response) => {
    res.json(resultRows(await db.execute(sql`
      SELECT id, file_name AS "fileName", total_rows AS "totalRows", inserted, created_at AS "createdAt"
      FROM advisor_client_imports WHERE advisor_id = ${String(req.params.id)} ORDER BY created_at`)));
  });

  app.get("/api/admin/commission/advisors/:id/clients", requireAdmin, async (req: Request, res: Response) => {
    const q = String(req.query.q ?? "").trim().slice(0, 60);
    const like = `%${q}%`;
    res.json(resultRows(await db.execute(sql`
      SELECT id, name, phone, email, user_id IS NOT NULL AS joined FROM advisor_clients
      WHERE advisor_id = ${String(req.params.id)} AND NOT archived
        AND (${q} = '' OR name ILIKE ${like} OR coalesce(phone, '') ILIKE ${like} OR coalesce(email, '') ILIKE ${like})
      ORDER BY name LIMIT 20`)));
  });

  // ── dues: advisor collected the fee directly, owes the platform share ──
  app.get("/api/admin/commission/dues", requireAdmin, async (req: Request, res: Response) => {
    const advisorId = String(req.query.advisorId ?? "");
    const status = ["due", "invoiced", "paid", "waived"].includes(String(req.query.status)) ? String(req.query.status) : "";
    const rows = resultRows(await db.execute(sql`
      SELECT g.id, g.advisor_id AS "advisorId", coalesce(a.company_name, a.username) AS "advisorName",
             coalesce(ac.name, u.username) AS "clientName", st.name AS "strategyName", p.name AS "planName",
             g.fee, g.commission_rate AS "rate", g.commission_amount AS "amount", g.commission_status AS "status",
             g.waiver_source AS "waiverSource", g.waiver_reason AS "waiverReason",
             g.activated_at AS "activatedAt", g.status AS "grantStatus"
      FROM access_grants g JOIN users a ON a.id = g.advisor_id JOIN users u ON u.id = g.user_id
      LEFT JOIN advisor_clients ac ON ac.id = g.client_id
      JOIN strategies st ON st.id = g.strategy_id JOIN plans p ON p.id = g.plan_id
      WHERE g.mode = 'direct' AND g.activated_at IS NOT NULL
        AND (${advisorId} = '' OR g.advisor_id = ${advisorId}) AND (${status} = '' OR g.commission_status = ${status})
      ORDER BY g.activated_at DESC LIMIT 1000`));
    const totals = resultRows(await db.execute(sql`
      SELECT g.advisor_id AS "advisorId", coalesce(a.company_name, a.username) AS "advisorName",
        coalesce(sum(g.commission_amount) FILTER (WHERE g.commission_status = 'due'), 0) AS due,
        coalesce(sum(g.commission_amount) FILTER (WHERE g.commission_status = 'invoiced'), 0) AS invoiced,
        coalesce(sum(g.commission_amount) FILTER (WHERE g.commission_status = 'paid'), 0) AS paid,
        coalesce(sum(g.fee * g.commission_rate / 100) FILTER (WHERE g.commission_status = 'waived'), 0) AS waived
      FROM access_grants g JOIN users a ON a.id = g.advisor_id
      WHERE g.mode = 'direct' AND g.activated_at IS NOT NULL GROUP BY 1, 2 ORDER BY due DESC`));
    res.json({ rows, totals });
  });

  app.post("/api/admin/commission/dues/mark", requireAdmin, async (req: Request, res: Response) => {
    const list = pickIds(req.body);
    const to = ["due", "invoiced", "paid"].includes(req.body?.status) ? req.body.status : null;
    if (!list.length || !to) return res.status(400).send("Choose rows and a status");
    const done = resultRows(await db.execute(sql`
      UPDATE access_grants SET commission_status = ${to}, updated_at = now()
      WHERE mode = 'direct' AND activated_at IS NOT NULL AND commission_status IN ('due', 'invoiced', 'paid')
        AND id IN (${inList(list)}) RETURNING id`));
    res.json({ updated: done.length });
  });

  // ── payments taken on AlphaMarket: credit the advisor's share ──
  app.get("/api/admin/commission/payments", requireAdmin, async (req: Request, res: Response) => {
    try {
      res.json(await paymentRows(String(req.query.advisorId ?? "")));
    } catch (err) {
      console.error("[Commission] payments error:", err);
      res.status(500).send("Could not load payments");
    }
  });

  app.post("/api/admin/commission/payments/credit", requireAdmin, async (req: Request, res: Response) => {
    try {
      const adminId = sessionUserId(req);
      const list = new Set(pickIds(req.body));
      if (!list.size) return res.status(400).send("Choose payments to credit");
      const { rows } = await paymentRows("");
      let credited = 0;
      for (const r of rows.filter((x: any) => list.has(x.id) && !x.credited)) {
        await db.transaction(async (tx) => {
          const claim = resultRows(await tx.execute(sql`
            INSERT INTO commission_payment_credits (payment_id, advisor_id, gross, rate, waived, advisor_share, credited_by)
            VALUES (${r.id}, ${r.advisorId}, ${r.gross}, ${r.rate}, ${r.waived}, ${r.advisorShare}, ${adminId})
            ON CONFLICT (payment_id) DO NOTHING RETURNING payment_id`));
          if (!claim.length) return;
          const note = `Share of ${r.orderId} (${r.strategyName ?? ""} - ${r.planName ?? ""})${r.waived ? ", commission waived" : ""}`;
          const [ap] = resultRows<{ id: string }>(await tx.execute(sql`
            INSERT INTO advisor_payments (advisor_id, amount, type, status, notes, processed_by, processed_at)
            VALUES (${r.advisorId}, ${r.advisorShare}, 'credit', 'completed', ${note}, ${adminId}, now()) RETURNING id`));
          await tx.execute(sql`UPDATE commission_payment_credits SET advisor_payment_id = ${ap.id}::uuid WHERE payment_id = ${r.id}`);
          credited++;
        });
      }
      res.json({ credited });
    } catch (err) {
      console.error("[Commission] credit error:", err);
      res.status(500).send("Could not credit");
    }
  });
}
