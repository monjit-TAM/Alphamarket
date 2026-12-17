// ============================================================================
// Advisor clients: shared helpers
// Normalisation, validation, referral codes, and the sync that links an
// advisor's client list to registered investors and existing subscribers.
// ============================================================================

import type { Request } from "express";
import crypto from "crypto";
import { db } from "../db";
import { sql, eq } from "drizzle-orm";
import { advisorReferralCodes } from "../../shared/schema";

export const CONSENT_TEXT =
  "I confirm that these are my existing clients and that I have their consent to share " +
  "their name and contact details with AlphaMarket so they can be invited to the platform, " +
  "in line with the Digital Personal Data Protection Act, 2023.";

export const MAX_ROWS_PER_CHUNK = 500;
export const MAX_ROWS_PER_IMPORT = 5000;

export function sessionUserId(req: Request): string | null {
  return ((req as any).session?.userId as string) || null;
}

// db.execute() returns { rows } on node-postgres; tolerate other shapes
export function resultRows<T = any>(r: any): T[] {
  if (r && Array.isArray(r.rows)) return r.rows as T[];
  return Array.isArray(r) ? (r as T[]) : [];
}

// Postgres error code, whether or not the driver error is wrapped
export function pgCode(e: any): string | undefined {
  return e?.code ?? e?.cause?.code;
}

function clean(v: unknown, max: number): string | null {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
}

// 10-digit Indian mobile. null = not given, false = given but invalid
export function normPhone(v: unknown): string | null | false {
  const d = String(v ?? "").replace(/[^0-9]/g, "");
  if (!d) return null;
  let n = d;
  if (n.length === 12 && n.startsWith("91")) n = n.slice(2);
  else if (n.length === 11 && n.startsWith("0")) n = n.slice(1);
  return /^[6-9][0-9]{9}$/.test(n) ? n : false;
}

// lower-cased email. null = not given, false = given but invalid
export function normEmail(v: unknown): string | null | false {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return null;
  return s.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? s : false;
}

export function normTags(v: unknown): string[] | null {
  const parts: unknown[] = Array.isArray(v) ? v : String(v ?? "").split(/[,;|]/);
  const tags = parts.map((t) => String(t ?? "").trim().slice(0, 30)).filter(Boolean);
  return tags.length ? Array.from(new Set(tags)).slice(0, 10) : null;
}

export type ClientInput = {
  name: string;
  phone: string | null;
  email: string | null;
  city: string | null;
  tags: string[] | null;
  notes: string | null;
  clientRef: string | null;
};

export function validateClient(raw: any): { value?: ClientInput; error?: string } {
  const name = clean(raw?.name, 100);
  if (!name || name.length < 2) return { error: "Name is missing" };
  const phone = normPhone(raw?.phone);
  if (phone === false) return { error: "Mobile is not a valid 10-digit Indian number" };
  const email = normEmail(raw?.email);
  if (email === false) return { error: "Email is not valid" };
  if (!phone && !email) return { error: "Needs a mobile number or an email" };
  return {
    value: {
      name,
      phone,
      email,
      city: clean(raw?.city, 60),
      tags: normTags(raw?.tags),
      notes: clean(raw?.notes, 500),
      clientRef: clean(raw?.clientRef, 50),
    },
  };
}

// ── Referral codes: up to 4 letters from the firm name + 4 random characters ──
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

function randomPart(n: number): string {
  let s = "";
  for (let i = 0; i < n; i++) s += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
  return s;
}

export async function newReferralCode(seed: string): Promise<string> {
  const letters = String(seed || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  const prefix = letters.length >= 2 ? letters : "AM";
  for (let i = 0; i < 10; i++) {
    const code = prefix + randomPart(4);
    const hit = await db.select({ id: advisorReferralCodes.id })
      .from(advisorReferralCodes).where(eq(advisorReferralCodes.code, code)).limit(1);
    if (hit.length === 0) return code;
  }
  return prefix + randomPart(8);
}

// Derived relationship status for an advisor_clients row aliased "ac"
export const STATUS_SQL = sql`CASE
  WHEN ac.user_id IS NULL THEN 'not_registered'
  WHEN EXISTS (
    SELECT 1 FROM subscriptions s
    WHERE s.user_id = ac.user_id AND s.advisor_id = ac.advisor_id
      AND s.status = 'active' AND (s.expires_at IS NULL OR s.expires_at > now())
  ) THEN 'subscribed'
  ELSE 'registered' END`;

// Bring an advisor's list up to date:
//  1. link not-yet-registered rows to investor accounts by mobile, then email
//  2. un-hide removed rows whose person now holds an active subscription
//  3. add anyone who has ever subscribed to this advisor but is not listed
export async function syncAdvisorClients(advisorId: string): Promise<void> {
  // each investor's mobile is normalised once, then matched with plain equality
  await db.execute(sql`
    WITH unl AS (
      SELECT id, phone, email, created_at FROM advisor_clients
      WHERE advisor_id = ${advisorId} AND user_id IS NULL
    ), inv AS (
      SELECT u.id, right(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g'), 10) AS p,
             lower(u.email) AS e
      FROM users u WHERE u.role = 'investor' AND EXISTS (SELECT 1 FROM unl)
    ), m AS (
      SELECT unl.id AS ac_id, unl.created_at, inv.id AS uid FROM unl JOIN inv ON inv.p = unl.phone
      UNION ALL
      SELECT unl.id, unl.created_at, inv.id FROM unl JOIN inv ON inv.e = unl.email
    ), cand AS (
      SELECT DISTINCT ON (m.uid) m.ac_id, m.uid FROM m
      WHERE NOT EXISTS (
        SELECT 1 FROM advisor_clients x WHERE x.advisor_id = ${advisorId} AND x.user_id = m.uid)
      ORDER BY m.uid, m.created_at
    )
    UPDATE advisor_clients ac
       SET user_id = cand.uid, linked_at = now(), updated_at = now()
      FROM cand WHERE ac.id = cand.ac_id`);

  await db.execute(sql`
    UPDATE advisor_clients ac SET archived = false, updated_at = now()
     WHERE ac.advisor_id = ${advisorId} AND ac.archived AND ac.user_id IN (
       SELECT s.user_id FROM subscriptions s
        WHERE s.advisor_id = ${advisorId} AND s.status = 'active'
          AND (s.expires_at IS NULL OR s.expires_at > now()))`);

  await db.execute(sql`
    INSERT INTO advisor_clients (advisor_id, user_id, name, email, phone, source, linked_at)
    SELECT DISTINCT ON (u.id) ${advisorId}::varchar, u.id, u.username, lower(u.email),
      CASE WHEN length(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g')) >= 10
           THEN right(regexp_replace(u.phone, '[^0-9]', '', 'g'), 10) END,
      'subscriber', now()
    FROM subscriptions s JOIN users u ON u.id = s.user_id
    WHERE s.advisor_id = ${advisorId}
      AND NOT EXISTS (
        SELECT 1 FROM advisor_clients x WHERE x.advisor_id = ${advisorId} AND x.user_id = u.id)
    ORDER BY u.id
    ON CONFLICT DO NOTHING`);
}
