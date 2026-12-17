// Small fetch helper + shared types for the advisor "My Clients" pages.
export type ClientStatus = "not_registered" | "registered" | "subscribed";

export interface ClientRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  tags: string[] | null;
  notes: string | null;
  clientRef: string | null;
  source: string;
  userId: string | null;
  createdAt: string;
  linkedAt: string | null;
  status: ClientStatus;
}

export interface ClientStats {
  total: number;
  notRegistered: number;
  registered: number;
  subscribed: number;
}

export interface ClientListResponse {
  rows: ClientRow[];
  total: number;
  page: number;
  pageSize: number;
  stats: ClientStats;
}

export interface ReferralCode {
  id: string;
  code: string;
  label: string | null;
  active: boolean;
  clicks: number;
  signups: number;
  createdAt: string;
}

export interface ImportResult {
  inserted: number;
  updated: number;
  skipped: number;
  errors: { row: number; reason: string }[];
}

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text.length < 200 && text ? text : `Something went wrong (${res.status})`);
  return (text ? JSON.parse(text) : null) as T;
}

export function joinLink(code: string): string {
  return `${window.location.origin}/join/${code}`;
}

export function whatsappUrl(text: string, phone?: string | null): string {
  const to = phone ? `91${phone}` : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export function inviteText(code: string, clientName?: string): string {
  const hi = clientName ? `Hi ${clientName.split(" ")[0]}, ` : "Hi, ";
  return `${hi}I now share my research and advice on AlphaMarket. ` +
    `Join me here so you get every update first: ${joinLink(code)} (invite code ${code})`;
}

export const STATUS_LABEL: Record<ClientStatus, string> = {
  not_registered: "Not joined",
  registered: "Joined",
  subscribed: "Subscribed",
};
