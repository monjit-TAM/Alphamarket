// ============================================================================
// Advisor referral codes and the public /join flow
//   Advisor:  GET/POST /api/advisor/referral-codes, PATCH /api/advisor/referral-codes/:id
//   Public:   GET  /api/join/:code            (who invited me)
//   Investor: POST /api/join/:code/attach     (link my account to that advisor)
// ============================================================================

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { advisorClients, advisorReferralCodes, users } from "../../shared/schema";
import { newReferralCode, normPhone, pgCode, resultRows, sessionUserId } from "./util";

type Guard = (req: any, res: any, next: any) => any;

const MAX_CODES_PER_ADVISOR = 20;

async function listCodes(advisorId: string) {
  return resultRows(await db.execute(sql`
    SELECT c.id, c.code, c.label, c.active, c.clicks, c.created_at AS "createdAt",
      (SELECT count(*)::int FROM advisor_clients ac WHERE ac.referral_code_id = c.id) AS signups
    FROM advisor_referral_codes c
    WHERE c.advisor_id = ${advisorId}
    ORDER BY c.created_at`));
}

async function codeSeed(advisorId: string): Promise<string> {
  const [me] = await db.select({ companyName: users.companyName, username: users.username })
    .from(users).where(eq(users.id, advisorId)).limit(1);
  return me?.companyName || me?.username || "";
}

type CodeHit = {
  codeId: string; advisorId: string; username: string;
  companyName: string | null; logoUrl: string | null; sebiRegNumber: string | null;
};

async function resolveCode(raw: unknown): Promise<CodeHit | null> {
  const code = String(raw ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{4,16}$/.test(code)) return null;
  const rows = resultRows<CodeHit>(await db.execute(sql`
    SELECT c.id AS "codeId", c.advisor_id AS "advisorId", u.username,
           u.company_name AS "companyName", u.logo_url AS "logoUrl",
           u.sebi_reg_number AS "sebiRegNumber"
    FROM advisor_referral_codes c JOIN users u ON u.id = c.advisor_id
    WHERE c.code = ${code} AND c.active AND u.role = 'advisor'
    LIMIT 1`));
  return rows[0] ?? null;
}

// Link a registered investor to an advisor's list. Merges into a matching
// imported row (same mobile or email) when there is one.
async function linkUser(
  advisorId: string, userId: string, codeId: string,
  me: { username: string; email: string; phone: string | null },
): Promise<"already" | "linked"> {
  const ac = advisorClients;
  const existing = await db.select({ id: ac.id, archived: ac.archived, referralCodeId: ac.referralCodeId })
    .from(ac).where(and(eq(ac.advisorId, advisorId), eq(ac.userId, userId))).limit(1);
  if (existing.length) {
    const [row] = existing;
    if (row.archived || !row.referralCodeId) {
      // credit the link they came through, and bring back a hidden row
      await db.update(ac).set({
        archived: false, referralCodeId: row.referralCodeId ?? codeId, updatedAt: new Date(),
      }).where(eq(ac.id, row.id));
    }
    return "already";
  }

  const phone = normPhone(me.phone) || null;
  const email = (me.email || "").trim().toLowerCase() || null;
  const conds = [];
  if (phone) conds.push(eq(ac.phone, phone));
  if (email) conds.push(eq(ac.email, email));
  if (conds.length) {
    const match = await db.select({ id: ac.id, referralCodeId: ac.referralCodeId }).from(ac)
      .where(and(eq(ac.advisorId, advisorId), isNull(ac.userId), or(...conds))).limit(1);
    if (match.length) {
      await db.update(ac).set({
        userId, linkedAt: new Date(), archived: false, updatedAt: new Date(),
        referralCodeId: match[0].referralCodeId ?? codeId,
      }).where(eq(ac.id, match[0].id));
      return "linked";
    }
  }

  const base = {
    advisorId, userId, name: me.username, source: "referral",
    referralCodeId: codeId, linkedAt: new Date(),
  };
  try {
    await db.insert(ac).values({ ...base, phone, email });
  } catch (e: any) {
    if (pgCode(e) !== "23505") throw e;
    // mobile or email already sits on another row of this list: link without them
    await db.insert(ac).values(base).onConflictDoNothing();
  }
  return "linked";
}

export function registerReferralCodeRoutes(app: Express, requireAdvisor: Guard): void {

  app.get("/api/advisor/referral-codes", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      let codes = await listCodes(advisorId);
      if (!codes.some((c: any) => c.active)) {
        const code = await newReferralCode(await codeSeed(advisorId));
        await db.insert(advisorReferralCodes).values({ advisorId, code, label: "Main link" });
        codes = await listCodes(advisorId);
      }
      res.json(codes);
    } catch (err: any) {
      console.error("[AdvisorClients] list codes error:", err);
      res.status(500).send("Could not load referral codes");
    }
  });

  app.post("/api/advisor/referral-codes", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      const [{ n }] = resultRows<{ n: number }>(await db.execute(sql`
        SELECT count(*)::int AS n FROM advisor_referral_codes WHERE advisor_id = ${advisorId}`));
      if (n >= MAX_CODES_PER_ADVISOR) {
        return res.status(400).send(`You can have up to ${MAX_CODES_PER_ADVISOR} links`);
      }
      const label = String(req.body?.label ?? "").trim().slice(0, 40) || null;
      const code = await newReferralCode(await codeSeed(advisorId));
      await db.insert(advisorReferralCodes).values({ advisorId, code, label });
      res.json(await listCodes(advisorId));
    } catch (err: any) {
      console.error("[AdvisorClients] create code error:", err);
      res.status(500).send("Could not create a new link");
    }
  });

  app.patch("/api/advisor/referral-codes/:id", requireAdvisor, async (req: Request, res: Response) => {
    try {
      const advisorId = sessionUserId(req);
      if (!advisorId) return res.status(401).send("Not signed in");
      const patch: { active?: boolean; label?: string | null } = {};
      if (typeof req.body?.active === "boolean") patch.active = req.body.active;
      if (typeof req.body?.label === "string") patch.label = req.body.label.trim().slice(0, 40) || null;
      if (!Object.keys(patch).length) return res.status(400).send("Nothing to change");
      const done = await db.update(advisorReferralCodes).set(patch)
        .where(and(eq(advisorReferralCodes.id, req.params.id), eq(advisorReferralCodes.advisorId, advisorId)))
        .returning({ id: advisorReferralCodes.id });
      if (!done.length) return res.status(404).send("Link not found");
      res.json(await listCodes(advisorId));
    } catch (err: any) {
      console.error("[AdvisorClients] update code error:", err);
      res.status(500).send("Could not update the link");
    }
  });

  // Public: who sent this invite
  app.get("/api/join/:code", async (req: Request, res: Response) => {
    try {
      const hit = await resolveCode(req.params.code);
      if (!hit) return res.status(404).send("This invite code is not valid");
      if (req.query.visit === "1") {
        await db.execute(sql`UPDATE advisor_referral_codes SET clicks = clicks + 1 WHERE id = ${hit.codeId}`);
      }
      res.json({
        advisorId: hit.advisorId,
        name: hit.companyName || hit.username,
        logoUrl: hit.logoUrl,
        sebiRegNumber: hit.sebiRegNumber,
      });
    } catch (err: any) {
      console.error("[AdvisorClients] resolve code error:", err);
      res.status(500).send("Could not check this invite");
    }
  });

  // Signed-in investor: link my account to the advisor behind this code
  app.post("/api/join/:code/attach", async (req: Request, res: Response) => {
    try {
      const userId = sessionUserId(req);
      if (!userId) return res.status(401).send("Please sign in first");
      const hit = await resolveCode(req.params.code);
      if (!hit) return res.status(404).send("This invite code is not valid");
      if (hit.advisorId === userId) return res.status(400).send("This is your own invite link");
      const [me] = await db.select({
        username: users.username, email: users.email, phone: users.phone, role: users.role,
      }).from(users).where(eq(users.id, userId)).limit(1);
      if (!me) return res.status(401).send("Please sign in first");
      if (me.role !== "investor") return res.status(400).send("Only investor accounts can join an advisor");
      const result = await linkUser(hit.advisorId, userId, hit.codeId, me);
      res.json({ ok: true, already: result === "already", advisorName: hit.companyName || hit.username });
    } catch (err: any) {
      console.error("[AdvisorClients] attach error:", err);
      res.status(500).send("Could not link your account");
    }
  });
}
