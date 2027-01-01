/**
 * Shared parser helpers.
 * These handle the "concatenated 3-bureau values" pattern common to both IIQ
 * and FSN web reports — fields like "REVOLVINGREVOLVINGREVOLVING" or
 * "$1,502.00$1,001.00$1,001.00" need to be split into 3 per-bureau values.
 */

import type { AccountCategory, Bureau, BureauAccountDetail, Platform } from "./types.ts";

/** Split a numeric string of length 3*n into 3 equal chunks of length n. */
export function split3Equal(s: string | null | undefined, partLen: number): [string, string, string] | null {
  if (!s || s.length !== partLen * 3) return null;
  return [s.slice(0, partLen), s.slice(partLen, partLen * 2), s.slice(partLen * 2)];
}

/** Try to auto-detect equal split: if length divisible by 3, split equally. Returns null if not. */
export function splitEqualOrNull(s: string): [string, string, string] | null {
  if (!s) return null;
  if (s.length % 3 !== 0) return null;
  const len = s.length / 3;
  return [s.slice(0, len), s.slice(len, len * 2), s.slice(len * 2)];
}

/** Parse a "$1,502.00$1,001.00$1,001.00" string into [tu, ex, eq] dollar values. */
export function splitDollars3(s: string | null | undefined): [number | null, number | null, number | null] {
  if (!s) return [null, null, null];
  const parts = s.split("$").filter(Boolean);
  if (parts.length !== 3) return [null, null, null];
  return parts.map((p) => {
    const cleaned = p.replace(/,/g, "").trim();
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : null;
  }) as [number | null, number | null, number | null];
}

/** Parse a single dollar string (with or without $, with or without commas) to a number. */
export function parseDollar(s: string | null | undefined): number | null {
  if (!s) return null;
  const cleaned = s.replace(/[$,\s]/g, "").trim();
  if (!cleaned || cleaned === "-" || cleaned === "--") return null;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Convert a "6y 7m" / "6y" / "85m" age string to total months. */
export function parseAgeMonths(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = s.match(/(?:(\d+)\s*y(?:ears?)?)?\s*(?:(\d+)\s*m(?:onths?)?)?/i);
  if (!m) return null;
  const years = m[1] ? parseInt(m[1], 10) : 0;
  const months = m[2] ? parseInt(m[2], 10) : 0;
  if (years === 0 && months === 0) return null;
  return years * 12 + months;
}

/** Lowercase keyword check for categorizing an account by status text. */
export function categorizeFromStatus(status: string | undefined): AccountCategory {
  if (!status) return "unknown";
  const s = status.toLowerCase();
  if (/charge.?off/i.test(s)) return "chargeoff";
  if (/collection/i.test(s)) return "collection";
  if (/foreclosure/i.test(s)) return "foreclosure";
  if (/repossess/i.test(s)) return "repossession";
  if (/bankrupt/i.test(s)) return "bankruptcy";
  if (/late\s*150|150\s*days/i.test(s)) return "late150";
  if (/late\s*120|120\s*days/i.test(s)) return "late120";
  if (/late\s*90|90\s*days/i.test(s)) return "late90";
  if (/late\s*60|60\s*days/i.test(s)) return "late60";
  if (/late\s*30|30\s*days/i.test(s)) return "late30";
  if (/settled/i.test(s)) return "settled";
  if (/transferred/i.test(s)) return "transferred";
  if (s === "current" || /^current$/i.test(s)) return "current";
  if (/closed/i.test(s)) return "closed";
  return "unknown";
}

/** Roll up a per-bureau category map to a single account-level category (worst-case wins). */
export function rollupCategory(perBureau: Partial<Record<Bureau, AccountCategory>>): AccountCategory {
  const SEVERITY: AccountCategory[] = [
    "chargeoff",
    "collection",
    "foreclosure",
    "repossession",
    "bankruptcy",
    "late150",
    "late120",
    "late90",
    "late60",
    "late30",
    "settled",
    "transferred",
    "closed",
    "current",
    "unknown",
  ];
  for (const cat of SEVERITY) {
    if (Object.values(perBureau).includes(cat)) return cat;
  }
  return "unknown";
}

/** True if the rolled-up category represents a negative item Bank should flag. */
export function isNegativeCategory(cat: AccountCategory): boolean {
  return [
    "chargeoff",
    "collection",
    "foreclosure",
    "repossession",
    "bankruptcy",
    "late30",
    "late60",
    "late90",
    "late120",
    "late150",
  ].includes(cat);
}

/** Given a per-bureau detail object, infer its category from any signal we have. */
export function categorizeBureau(detail: BureauAccountDetail): AccountCategory {
  // Try paymentStatus first — most explicit
  if (detail.paymentStatus) {
    const cat = categorizeFromStatus(detail.paymentStatus);
    if (cat !== "unknown" && cat !== "current") return cat;
    // "Current" payment status with "Closed" account status → closed
    if (cat === "current" && detail.accountStatus && /^closed$/i.test(detail.accountStatus.trim())) {
      return "closed";
    }
    if (cat !== "unknown") return cat;
  }
  if (detail.accountStatus) {
    const cat = categorizeFromStatus(detail.accountStatus);
    if (cat !== "unknown") return cat;
  }
  // Charge-off amount > 0 = chargeoff
  if ((detail.chargeOffAmount ?? 0) > 0) return "chargeoff";
  // Past due > 0 with no other signal = late, severity unknown
  if ((detail.pastDue ?? 0) > 0) return "late30";
  // Comments scan (FSN-style fallback)
  if (detail.comments) {
    const cat = categorizeFromStatus(detail.comments);
    if (cat !== "unknown") return cat;
  }
  if (detail.accountCondition?.toUpperCase() === "CLOSED") return "closed";
  if (detail.accountCondition?.toUpperCase() === "OPEN") return "current";
  return "unknown";
}

const SUFFIXES = new Set(["JR", "SR", "II", "III", "IV", "V"]);
const SURNAME_PARTICLES = ["DE LA", "VAN DER", "DE", "DEL", "LA", "VAN", "VON", "DA", "DI", "DOS", "DU", "ST"];

function isMiddleInitial(token: string): boolean {
  const t = token.replace(/\.$/, "");
  return t.length === 1 && /^[A-Za-z]$/.test(t);
}

/**
 * Normalize a name from a credit report based on the platform.
 * MFSN (platform "fsn") personal-info names are "LAST [MIDDLE] FIRST" — reorder to First Middle Last.
 * Handles: single-letter middle initials, suffixes (JR/SR/II/III/IV/V),
 * surname particles (DE, DEL, DE LA, LA, VAN, VON, DA, DI, DOS, DU, ST).
 * SmartCredit / IIQ names are already first-last — just title-case.
 */
export function normalizeReportName(raw: string, platform: Platform): string {
  if (!raw) return raw;
  const trimmed = raw.trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length < 2) {
    return titleCase(trimmed);
  }

  if (platform === "fsn") {
    const upper = parts.map((p) => p.toUpperCase());

    const suffixes: string[] = [];
    while (upper.length > 2 && SUFFIXES.has(upper[upper.length - 1]!)) {
      suffixes.unshift(parts.pop()!);
      upper.pop();
    }

    let surnameLen = 1;
    for (const particle of SURNAME_PARTICLES) {
      const pParts = particle.split(" ");
      if (pParts.length > upper.length - 1) continue;
      if (pParts.every((pp, i) => upper[i] === pp)) {
        surnameLen = pParts.length + 1;
        break;
      }
    }

    if (surnameLen >= parts.length) {
      return [...parts, ...suffixes].map(titleCase).join(" ");
    }

    const surname = parts.slice(0, surnameLen);
    const rest = parts.slice(surnameLen);

    const middles: string[] = [];
    const firsts: string[] = [];
    for (const token of rest) {
      if (isMiddleInitial(token)) {
        middles.push(token);
      } else {
        firsts.push(token);
      }
    }

    const reordered = [...firsts, ...middles, ...surname, ...suffixes];
    return reordered.map(titleCase).join(" ");
  }

  return parts.map(titleCase).join(" ");
}

function titleCase(word: string): string {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * Title-case a client-supplied name, preserving hyphens and apostrophes.
 * "GARCIA-LOPEZ" → "Garcia-Lopez", "O'BRIEN" → "O'Brien", "MARY JANE" → "Mary Jane".
 */
export function titleCaseClientName(raw: string): string {
  if (!raw) return raw;
  return raw.trim().split(/\s+/).map(word =>
    word.split("-").map(seg =>
      seg.split("'").map(part =>
        part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()
      ).join("'")
    ).join("-")
  ).join(" ");
}

/**
 * Compare two name strings, treating a spelled-out middle name and its initial
 * (or a missing middle) as equivalent. Used to decide whether a name from a
 * report's personal-info section matches the header name.
 */
export function namesMatchLoosely(a: string, b: string): boolean {
  if (!a || !b) return false;
  const na = normalizeForCompare(a);
  const nb = normalizeForCompare(b);
  if (na === nb) return true;
  const pa = a.toUpperCase().split(/\s+/).filter(Boolean);
  const pb = b.toUpperCase().split(/\s+/).filter(Boolean);
  if (pa.length === 0 || pb.length === 0) return false;
  const first = pa[0] === pb[0];
  const last = pa[pa.length - 1] === pb[pb.length - 1];
  if (!first || !last) return false;
  if (pa.length <= 2 || pb.length <= 2) return true;
  const midA = pa.slice(1, -1);
  const midB = pb.slice(1, -1);
  const shorter = midA.length <= midB.length ? midA : midB;
  const longer = midA.length <= midB.length ? midB : midA;
  return shorter.every((s) =>
    longer.some((l) => l === s || (s.length === 1 && l.startsWith(s)) || (l.length === 1 && s.startsWith(l)))
  );
}

/** Format a 9-digit ZIP as 12345-6789; leave 5-digit and other values untouched. */
export function formatZip(s: string): string {
  return s.replace(/\b(\d{5})(\d{4})\b/g, "$1-$2");
}

/**
 * Normalize a string for comparison: uppercase, strip non-alphanumeric, collapse spaces, ZIP to 5 digits.
 */
export function normalizeForCompare(s: string): string {
  return s
    .toUpperCase()
    .replace(/\b(\d{5})\d{4}\b/g, "$1")
    .replace(/[^A-Z0-9]/g, "");
}
