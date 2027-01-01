/**
 * FSN / MFSN downloaded "Three Bureau Credit Report" PDF parser.
 *
 * When a member clicks "Print Selected Document" on MFSN, the page generates
 * a downloadable PDF that pdf-parse extracts as text in this layout:
 *
 *   Three Bureau Credit Report
 *   <Client Name> | <Date>
 *   <Table of contents — sections numbered>
 *
 *   1. Report Summary
 *   ...
 *   Equifax Experian TransUnion
 *   Report Date <date> <date> <date>
 *   Average Account Age <age> <age> <age>
 *   ...
 *   Equifax<rank>
 *   <score>
 *   <rating>
 *   Experian<rank>
 *   <score>
 *   <rating>
 *   ...
 *   Other Credit Items table:
 *     Equifax Experian TransUnion
 *     Collections N N N
 *     Inquiries N N N
 *     ...
 *
 *   2. Revolving Accounts
 *   2.1 <Creditor> (<STATUS>)
 *   ... per-bureau columns Reported / Account Number / Account Status / Credit Limit / Balance ...
 *   ... Days Past Due / Collection / Charge Off rows ...
 *   ... Account Type / Status / Activity Designator / Date Opened ...
 *
 *   3. Mortgage Accounts
 *   4. Installment Accounts
 *   5. Other Accounts
 *   11. Collections
 *
 * STATUS in the heading is one of: OPEN, CLOSED, COLLECTION, BANKRUPTCY,
 * CHARGE-OFF — that alone is a fast negative-detection signal.
 */

import {
  type Account,
  type AccountCategory,
  type Bureau,
  type BureauAccountDetail,
  type BureauSummary,
  type CreditReport,
  type Inquiry,
  type PersonalInfo,
} from "./types.ts";
import { parseDollar } from "./shared.ts";

const BUREAUS: readonly Bureau[] = ["equifax", "experian", "transunion"] as const;

export interface PositionedItem {
  str: string;
  x: number;
  y: number;
  page?: number;
}

const NEGATIVE_STATUS_TOKENS = [
  "COLLECTION",
  "CHARGE-OFF",
  "CHARGEOFF",
  "CHARGE OFF",
  "BANKRUPTCY",
  "FORECLOSURE",
  "REPOSSESSION",
  "PAST DUE",
  "DELINQUENT",
];

export function isFSNPdfFormat(text: string): boolean {
  return /Three Bureau Credit Report/i.test(text);
}

export function parseFSNPDF(text: string): CreditReport {
  const report: CreditReport = {
    platform: "fsn",
    reportDate: null,
    referenceNumber: null,
    scores: { equifax: null, experian: null, transunion: null },
    summary: { equifax: {}, experian: {}, transunion: {} },
    accounts: [],
    inquiries: [],
    publicRecords: [],
    personalInfo: {},
    warnings: [],
    errors: [],
  };

  if (!isFSNPdfFormat(text)) {
    report.errors.push("Not a Three Bureau Credit Report PDF");
    return report;
  }

  const lines = text.split(/\r?\n/);

  report.reportDate = extractReportDate(lines);
  extractScores(lines, report);
  extractOtherCreditItems(lines, report);
  extractAccountTypeSummary(lines, report);
  extractAccounts(lines, report);
  extractCollectionsSection(lines, report);
  extractPersonalInfo(lines, report);
  extractInquiries(lines, report);

  if (!report.scores.equifax) report.warnings.push("Missing equifax score");
  if (!report.scores.experian) report.warnings.push("Missing experian score");
  if (!report.scores.transunion) report.warnings.push("Missing transunion score");

  return report;
}

export function parseFSNPDFPositioned(text: string, positionedItems?: PositionedItem[]): CreditReport {
  const report: CreditReport = {
    platform: "fsn",
    reportDate: null,
    referenceNumber: null,
    scores: { equifax: null, experian: null, transunion: null },
    summary: { equifax: {}, experian: {}, transunion: {} },
    accounts: [],
    inquiries: [],
    publicRecords: [],
    personalInfo: {},
    warnings: [],
    errors: [],
  };

  if (!isFSNPdfFormat(text)) {
    report.errors.push("Not a Three Bureau Credit Report PDF");
    return report;
  }

  const lines = text.split(/\r?\n/);

  report.reportDate = extractReportDate(lines);
  extractScores(lines, report);
  extractOtherCreditItems(lines, report);
  extractAccountTypeSummary(lines, report);

  if (positionedItems && positionedItems.length > 0) {
    extractAccountsPositioned(positionedItems, lines, report);
  } else {
    extractAccounts(lines, report);
  }
  extractCollectionsSection(lines, report);

  if (positionedItems && positionedItems.length > 0) {
    extractPersonalInfoPositioned(positionedItems, report);
    const hasName = report.personalInfo.name?.equifax || report.personalInfo.name?.experian || report.personalInfo.name?.transunion;
    const hasAddr = report.personalInfo.currentAddress?.equifax || report.personalInfo.currentAddress?.experian || report.personalInfo.currentAddress?.transunion;
    if (!hasName || !hasAddr) {
      extractPersonalInfo(lines, report);
    }
  } else {
    extractPersonalInfo(lines, report);
  }

  extractInquiries(lines, report);

  if (!report.scores.equifax) report.warnings.push("Missing equifax score");
  if (!report.scores.experian) report.warnings.push("Missing experian score");
  if (!report.scores.transunion) report.warnings.push("Missing transunion score");

  return report;
}

// ── Report date ──────────────────────────────────────────────────

function extractReportDate(lines: string[]): string | null {
  for (const raw of lines.slice(0, 30)) {
    const line = raw.trim();
    // "Client Name | May 08, 2026"
    const m = line.match(/\|\s*([A-Z][a-z]+\s+\d{1,2},\s*\d{4})\s*$/);
    if (m && m[1]) return m[1].trim();
  }
  // Fallback — look for "Report Date <Mon DD, YYYY>"
  for (const raw of lines.slice(0, 200)) {
    const line = raw.trim();
    const m = line.match(/Report Date\s+([A-Z][a-z]+\s+\d{1,2},\s*\d{4})/);
    if (m && m[1]) return m[1].trim();
  }
  return null;
}

// ── Scores ───────────────────────────────────────────────────────
//
// pdf-parse 2.x squashes "Equifax1\n582\nFair" together. The score is always
// 300-850 and the rating is one of Excellent/Good/Fair/Poor/Very Poor/Bad.

function extractScores(lines: string[], report: CreditReport): void {
  const ratingRe = /^(Excellent|Very Good|Good|Fair|Average|Poor|Very Poor|Bad)\s*$/i;
  for (let i = 0; i < lines.length - 4; i++) {
    const a = (lines[i] ?? "").trim();
    const b = (lines[i + 1] ?? "").trim();
    const c = (lines[i + 2] ?? "").trim();

    // pattern A: bureau+rank concatenated ("Equifax1"), score, rating
    let m = a.match(/^(Equifax|Experian|TransUnion)\s*[1-3]?$/i);
    if (m && /^\d{3}$/.test(b) && ratingRe.test(c)) {
      assignScore(report, m[1]!, parseInt(b, 10));
      continue;
    }
    // pattern B: bureau alone, rank line, score, rating (older layout)
    m = a.match(/^(Equifax|Experian|TransUnion)\s*$/i);
    if (m && /^[1-3]$/.test(b) && /^\d{3}$/.test(c)) {
      const score = parseInt(c, 10);
      assignScore(report, m[1]!, score);
      continue;
    }
  }
}

function assignScore(report: CreditReport, bureau: string, score: number): void {
  if (score < 300 || score > 850) return;
  const key = bureau.toLowerCase() as Bureau;
  if (key === "equifax" || key === "experian" || key === "transunion") {
    report.scores[key] = score;
  }
}

// ── "Other Credit Items" summary table ───────────────────────────
//
// Layout in the print PDF:
//   Equifax Experian TransUnion
//   Consumer Statements N N N
//   Personal Information N N N
//   Inquiries N N N
//   Public Records N N N
//   Collections N N N

function extractOtherCreditItems(lines: string[], report: CreditReport): void {
  for (let i = 0; i < lines.length - 5; i++) {
    if (!/^Equifax\s+Experian\s+TransUnion\s*$/i.test(lines[i] ?? "")) continue;
    // Read up to 8 following rows looking for label+3-numbers
    for (let j = i + 1; j < Math.min(i + 12, lines.length); j++) {
      const row = (lines[j] ?? "").trim();
      const m = row.match(/^([A-Za-z][A-Za-z ]+?)\s+(\d+|N\/A)\s+(\d+|N\/A)\s+(\d+|N\/A)\s*$/);
      if (!m) continue;
      const label = (m[1] ?? "").toLowerCase().trim();
      const eq = parseCount(m[2]);
      const ex = parseCount(m[3]);
      const tu = parseCount(m[4]);
      if (label === "collections" || label === "collection") {
        if (eq !== null) report.summary.equifax.collection = eq;
        if (ex !== null) report.summary.experian.collection = ex;
        if (tu !== null) report.summary.transunion.collection = tu;
      } else if (label === "inquiries") {
        if (eq !== null) report.summary.equifax.inquiries = eq;
        if (ex !== null) report.summary.experian.inquiries = ex;
        if (tu !== null) report.summary.transunion.inquiries = tu;
      } else if (label === "public records") {
        if (eq !== null) report.summary.equifax.publicRecords = eq;
        if (ex !== null) report.summary.experian.publicRecords = ex;
        if (tu !== null) report.summary.transunion.publicRecords = tu;
      }
    }
  }
}

function parseCount(s: string | undefined): number | null {
  if (!s) return null;
  if (/^N\/A$/i.test(s)) return null;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
}

// ── Account-type summary tables (per bureau totals) ──────────────
//
// Layout:
//   Account Type Open With Balance Total Balance Available Credit Limit Debt-To-Credit Payment
//   Revolving 0 0 $0 $0 $0 0% $0
//   Mortgage 1 1 $46,285 $36,215 $82,500 56% $1,042
//   Installment N/A N/A N/A N/A N/A N/A N/A
//   Other N/A N/A N/A N/A N/A N/A N/A
//   Total 1 1 $46,285 $36,215 $82,500 0% $1,042
//
// One table per bureau. We harvest open/total per type.

function extractAccountTypeSummary(lines: string[], report: CreditReport): void {
  let bureauIdx = 0;
  for (let i = 0; i < lines.length - 6; i++) {
    if (!/Account Type\s+Open\s+With Balance/i.test(lines[i] ?? "")) continue;
    const sum: BureauSummary = report.summary[BUREAUS[bureauIdx] ?? "equifax"] ?? {};
    let totalAccounts = 0;
    let openAccounts = 0;
    for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
      const row = (lines[j] ?? "").trim();
      // Total row terminates the table
      if (/^Total\s/.test(row)) {
        const tm = row.match(/^Total\s+(\d+|N\/A)\s+(\d+|N\/A)\s/);
        if (tm) {
          const open = parseCount(tm[1]);
          const total = parseCount(tm[2]);
          if (open !== null) sum.openAccounts = open;
          if (total !== null) sum.totalAccounts = total;
        }
        break;
      }
      const tm = row.match(/^(Revolving|Mortgage|Installment|Other)\s+(\d+|N\/A)\s+(\d+|N\/A)\s/);
      if (tm) {
        const open = parseCount(tm[2]);
        const total = parseCount(tm[3]);
        if (open !== null) openAccounts += open;
        if (total !== null) totalAccounts += total;
      }
    }
    if (sum.totalAccounts === undefined && totalAccounts > 0) sum.totalAccounts = totalAccounts;
    if (sum.openAccounts === undefined && openAccounts > 0) sum.openAccounts = openAccounts;
    const bureauKey = BUREAUS[bureauIdx];
    if (bureauKey) report.summary[bureauKey] = sum;
    bureauIdx++;
    if (bureauIdx >= BUREAUS.length) break;
  }
}

// ── Accounts ─────────────────────────────────────────────────────
//
// Each account starts at "<section>.<num> <Creditor> (<STATUS>)" — e.g.
// "2.1 Comenity Bank/expres (CLOSED)". The STATUS in the header is the most
// reliable negative-detection signal:
//   - OPEN, CLOSED → not necessarily negative on its own
//   - COLLECTION, CHARGE-OFF, CHARGEOFF, BANKRUPTCY → negative
//
// Inside each block, the per-bureau detail rows are space-separated:
//   "Account Status Closed Closed N/A"
//   "Credit Limit $500 $500 N/A"
//   "Reported Balance $0 $0 N/A"
//
// We match each account's full block to dig out per-bureau detail.
//
// Section numbers:
//   2 = Revolving · 3 = Mortgage · 4 = Installment · 5 = Other · 11 = Collections
//
// Section 11 entries are inherently negative regardless of status text.

// Status in parens is optional — many OPEN accounts omit it.
const HEADER_RE = /^(\d+)\.(\d+)\s+(.+?)(?:\s+\(([A-Z][A-Z0-9 \-\/]*?)\))?\s*$/;
// TOC lines end with a bare page number (with or without a status in parens before it).
const TOC_TAIL_RE = /\s+\d{1,3}$/;
const TOC_PAREN_TAIL_RE = /\)\s+\d{1,3}$/;

// Top-level section heading ("11. Collections", "12. Public Records") — NOT a sub-item like "2.1"
const SECTION_HEADING_RE = /^\d+\.\s+[A-Za-z]/;

function extractAccounts(lines: string[], report: CreditReport): void {
  type AccountHeader = {
    line: number;
    section: number;
    idx: number;
    creditor: string;
    statusToken: string;
  };
  const headers: AccountHeader[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = (lines[i] ?? "").trim();
    // Skip TOC entries — trailing page number, with or without status parens
    if (TOC_TAIL_RE.test(raw) && (!raw.includes("(") || TOC_PAREN_TAIL_RE.test(raw))) continue;
    const m = raw.match(HEADER_RE);
    if (!m) continue;
    headers.push({
      line: i,
      section: parseInt(m[1]!, 10),
      idx: parseInt(m[2]!, 10),
      creditor: m[3]!.trim(),
      statusToken: (m[4] ?? "OPEN").trim(),
    });
  }

  // Sort all headers by position in the file so blocks don't overlap
  headers.sort((a, b) => a.line - b.line);

  // Parse every block, then content-dedupe afterward
  type ParsedEntry = {
    header: AccountHeader;
    account: Account;
    bureaus: Partial<Record<Bureau, BureauAccountDetail>>;
  };
  const parsed: ParsedEntry[] = [];
  for (let h = 0; h < headers.length; h++) {
    const header = headers[h]!;
    const next = headers[h + 1];
    let blockEnd = next?.line ?? lines.length;
    // Cap at the next top-level section heading so the last account in a
    // section doesn't bleed into Collections / Public Records / Inquiries.
    for (let k = header.line + 1; k < blockEnd; k++) {
      const raw = (lines[k] ?? "").trim();
      if (SECTION_HEADING_RE.test(raw) && !HEADER_RE.test(raw)) {
        blockEnd = k;
        break;
      }
    }
    const block = lines.slice(header.line + 1, blockEnd);

    const isCollectionsSection = header.section === 11;
    const isHeaderNegative = NEGATIVE_STATUS_TOKENS.some((t) => header.statusToken.includes(t));

    const detail = parseAccountBlock(block, header);
    const blockNegative = detail.blockNegativeFlag;

    const isNeg = isCollectionsSection || isHeaderNegative || blockNegative;
    const category = pickCategory(header.statusToken, blockNegative, isCollectionsSection);

    parsed.push({
      header,
      account: { creditor: header.creditor, category, isNegative: isNeg, bureaus: detail.bureaus },
      bureaus: detail.bureaus,
    });
  }

  // Content-based dedupe: collapse only when creditor + account# + dateOpened + balance + status + bureaus ALL match
  function accountFingerprint(e: ParsedEntry): string {
    const parts: string[] = [e.header.creditor.toUpperCase()];
    for (const b of BUREAUS) {
      const d = e.bureaus[b];
      if (!d) { parts.push("-"); continue; }
      parts.push([
        d.accountNumber ?? "",
        d.dateOpened ?? "",
        String(d.balance ?? ""),
        d.accountStatus ?? "",
      ].join("|"));
    }
    return parts.join("||");
  }

  const seen = new Set<string>();
  for (const entry of parsed) {
    const fp = accountFingerprint(entry);
    if (seen.has(fp)) continue;
    seen.add(fp);
    report.accounts.push(entry.account);
  }
}

interface ParsedAccountBlock {
  bureaus: Partial<Record<Bureau, BureauAccountDetail>>;
  blockNegativeFlag: boolean;
}

// Split a remainder string into 3 bureau values when multi-word values foil the
// column regex. Strategy: if the text contains "N/A" tokens, use those as anchors.
// Otherwise, try to find the longest repeating token sequence and split on it.
function splitThreeValues(text: string): [string, string, string] | null {
  const raw = text.trim();
  // Fast path: double-space separated (some PDFs preserve column gaps)
  const ds = raw.split(/\s{2,}/);
  if (ds.length === 3) return [ds[0]!.trim(), ds[1]!.trim(), ds[2]!.trim()];

  // Split by N/A anchors — replace N/A tokens and split
  const tokens = raw.split(/\s+/);
  const naIndices = tokens.reduce<number[]>((acc, t, i) => {
    if (/^N\/A$/i.test(t)) acc.push(i);
    return acc;
  }, []);

  if (naIndices.length >= 2) {
    // At least 2 N/A — take them as boundaries
    const first = tokens.slice(0, naIndices[0]).join(" ") || "N/A";
    const second = naIndices.length === 2
      ? tokens.slice(naIndices[0]! + 1, naIndices[1]).join(" ") || "N/A"
      : "N/A";
    const third = tokens.slice(naIndices[naIndices.length - 1]! + 1).join(" ") || "N/A";
    return [first, second, third];
  }
  if (naIndices.length === 1) {
    const naIdx = naIndices[0]!;
    const before = tokens.slice(0, naIdx).join(" ");
    const after = tokens.slice(naIdx + 1).join(" ");
    // N/A is one of the three; figure out which bureau by position
    if (!before) return ["N/A", after || "N/A", "N/A"];
    if (!after) return [before, "N/A", "N/A"];
    // N/A in the middle or we guess based on word counts
    return [before, "N/A", after];
  }

  // No N/A — try repeating-pattern detection. Count total words.
  if (tokens.length % 3 === 0) {
    const n = tokens.length / 3;
    return [
      tokens.slice(0, n).join(" "),
      tokens.slice(n, 2 * n).join(" "),
      tokens.slice(2 * n).join(" "),
    ];
  }

  return null;
}

function parseAccountBlock(block: string[], header: { creditor: string }): ParsedAccountBlock {
  const bureaus: Partial<Record<Bureau, BureauAccountDetail>> = {
    equifax: {},
    experian: {},
    transunion: {},
  };
  let blockNegativeFlag = false;

  // Walk the block, matching label+3-bureau-values rows.
  for (let i = 0; i < block.length; i++) {
    const row = (block[i] ?? "").trim();
    if (!row) continue;

    // Known multi-word labels whose values can also be multi-word (e.g.
    // "Account Status Paid As Agreed Paid As Agreed Paid As Agreed").
    // Try these BEFORE the generic regex, which mis-splits them.
    const KNOWN_LABELS_RE = /^(Account Status|Account Number|Activity Designator|Loan Type|Account Type|Date Opened|Date Closed|Date Reported|Credit Limit|Reported Balance|Balance|High Credit|High Balance|Monthly Payment Amount|Monthly Payment|Amount Past Due|Past Due|Charge Off Amount|Collection Account|Charge Off|Included in Bankruptcy)\s+(.+)$/;
    const mw = row.match(KNOWN_LABELS_RE);
    if (mw) {
      const mwLabel = mw[1]!;
      const mwRest = mw[2]!;
      const parts = splitThreeValues(mwRest);
      if (parts) {
        const mwLower = mwLabel.toLowerCase();
        if (
          mwLower === "collection account" ||
          mwLower === "charge off" ||
          mwLower === "included in bankruptcy" ||
          /past due/.test(mwLower)
        ) {
          if (parseNonZero(parts[0]) || parseNonZero(parts[1]) || parseNonZero(parts[2])) {
            blockNegativeFlag = true;
          }
        } else {
          assignField(bureaus.equifax!, mwLabel, parts[0]);
          assignField(bureaus.experian!, mwLabel, parts[1]);
          assignField(bureaus.transunion!, mwLabel, parts[2]);
        }
      }
      continue;
    }

    // Generic three-column pattern: "<Label> <eq> <ex> <tu>"
    const m = row.match(/^([A-Za-z][A-Za-z0-9 \-\/]+?)\s{1,}([A-Za-z0-9$,.\-\/]+(?:\s[A-Za-z0-9$,.\-]+)?)\s+([A-Za-z0-9$,.\-\/]+(?:\s[A-Za-z0-9$,.\-]+)?)\s+([A-Za-z0-9$,.\-\/]+(?:\s[A-Za-z0-9$,.\-]+)?)\s*$/);
    if (!m) continue;
    const label = (m[1] ?? "").trim();
    const eq = (m[2] ?? "").trim();
    const ex = (m[3] ?? "").trim();
    const tu = (m[4] ?? "").trim();

    // Negative-status indicator rows — non-zero counts mean negative history
    const lowerLabel = label.toLowerCase();
    if (
      lowerLabel === "collection account" ||
      lowerLabel === "charge off" ||
      lowerLabel === "included in bankruptcy" ||
      /past due/.test(lowerLabel)
    ) {
      if (parseNonZero(eq) || parseNonZero(ex) || parseNonZero(tu)) {
        blockNegativeFlag = true;
      }
      continue;
    }

    // Map labels to BureauAccountDetail fields
    assignField(bureaus.equifax!, label, eq);
    assignField(bureaus.experian!, label, ex);
    assignField(bureaus.transunion!, label, tu);
  }

  // Drop bureaus with no useful data
  for (const b of BUREAUS) {
    const d = bureaus[b];
    if (!d || Object.keys(d).length === 0) delete bureaus[b];
  }

  return { bureaus, blockNegativeFlag };
}

function parseNonZero(s: string): boolean {
  if (!s) return false;
  if (/^N\/A$/i.test(s) || /^0$/.test(s) || s === "$0" || s === "-") return false;
  // numeric or dollar — non-zero means hit
  const n = parseInt(s.replace(/[$,]/g, ""), 10);
  return Number.isFinite(n) && n > 0;
}

function assignField(detail: BureauAccountDetail, label: string, value: string) {
  if (!value || value === "N/A" || value === "-") return;
  const v = value.trim();
  switch (label) {
    case "Account Number":
      detail.accountNumber = v;
      return;
    case "Account Status":
    case "Status":
      detail.accountStatus = v;
      return;
    case "Activity Designator":
      detail.accountCondition = v;
      return;
    case "Account Type":
      detail.accountType = v;
      return;
    case "Loan Type":
      detail.loanType = v;
      return;
    case "Date Opened":
      detail.dateOpened = v;
      return;
    case "Date Closed":
      detail.dateClosed = v;
      return;
    case "Date Reported":
      detail.lastReported = v;
      return;
    case "Credit Limit":
      detail.creditLimit = parseDollar(v);
      return;
    case "Reported Balance":
    case "Balance":
      detail.balance = parseDollar(v);
      return;
    case "High Credit":
    case "High Balance":
      detail.highCredit = parseDollar(v);
      return;
    case "Monthly Payment Amount":
    case "Monthly Payment":
      detail.monthlyPayment = parseDollar(v);
      return;
    case "Amount Past Due":
    case "Past Due":
      detail.pastDue = parseDollar(v);
      return;
    case "Charge Off Amount":
      detail.chargeOffAmount = parseDollar(v);
      return;
  }
}

// ── Collections section (Section 11) ────────────────────────────
//
// Custom layout — not the standard "X.Y Creditor (STATUS)" header. Instead:
//
//   11. Collections
//   <narrative>
//   TransUnion          ← bureau header
//   Date Reported: <date>
//   Agency Client: <CREDITOR>
//   Equifax             ← next bureau header
//   Date Reported: <date>
//   Agency Client: <CREDITOR>
//   ...
//   <per-collection detail blocks>
//
// Each "Agency Client: X" with a preceding "Date Reported: Y" is a separate
// collection. Bureau context resets when we hit a bureau header line.

function extractCollectionsSection(lines: string[], report: CreditReport): void {
  const startIdx = lines.findIndex((l) => /^\s*11\.\s*Collections\s*$/.test((l ?? "").trim()));
  if (startIdx === -1) return;

  // The collections section ends at "12." or end-of-file
  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (/^\s*12\.\s/.test((lines[i] ?? "").trim())) {
      endIdx = i;
      break;
    }
  }

  let currentBureau: Bureau | null = null;
  let pendingDateReported: string | null = null;

  for (let i = startIdx + 1; i < endIdx; i++) {
    const line = (lines[i] ?? "").trim();

    // Bureau header line — exact match, no other content
    if (/^Equifax$/i.test(line)) { currentBureau = "equifax"; continue; }
    if (/^Experian$/i.test(line)) { currentBureau = "experian"; continue; }
    if (/^TransUnion$/i.test(line)) { currentBureau = "transunion"; continue; }

    const dateMatch = line.match(/^Date Reported:\s*(.+)$/);
    if (dateMatch) {
      pendingDateReported = dateMatch[1]?.trim() ?? null;
      continue;
    }

    const agencyMatch = line.match(/^Agency Client:\s*(.+)$/);
    if (agencyMatch && currentBureau) {
      const creditor = (agencyMatch[1] ?? "").trim();
      if (!creditor) continue;
      const detail: BureauAccountDetail = {
        accountStatus: "Collection",
        paymentStatus: "Collection",
        accountType: "COLLECTION",
        lastReported: pendingDateReported ?? undefined,
      };
      report.accounts.push({
        creditor,
        category: "collection",
        isNegative: true,
        bureaus: { [currentBureau]: detail },
      });
      pendingDateReported = null;
    }
  }
}

// ── Category mapping ────────────────────────────────────────────

function pickCategory(
  headerStatus: string,
  blockNegativeFlag: boolean,
  isCollectionsSection: boolean
): AccountCategory {
  const upper = headerStatus.toUpperCase();
  if (isCollectionsSection) return "collection";
  if (upper.includes("CHARGE")) return "chargeoff";
  if (upper.includes("COLLECTION")) return "collection";
  if (upper.includes("BANKRUPTCY")) return "bankruptcy";
  if (upper.includes("FORECLOSURE")) return "foreclosure";
  if (upper.includes("REPOSSESSION")) return "repossession";
  if (upper.includes("PAST DUE") || upper.includes("DELINQUENT")) {
    if (upper.includes("150")) return "late150";
    if (upper.includes("120")) return "late120";
    if (upper.includes("90")) return "late90";
    if (upper.includes("60")) return "late60";
    if (upper.includes("30")) return "late30";
    return "late30";
  }
  if (blockNegativeFlag) return "late30"; // generic late if unknown specifics
  if (upper === "CLOSED") return "closed";
  if (upper === "OPEN") return "current";
  return "unknown";
}

// ── Personal Information extraction ─────────────────────────────

const PI_BUREAU_RE = /^(Equifax|Experian|TransUnion)\s*$/i;

type PIField = "name" | "birthYear" | "currentAddress" | "employer" | "phone" | "ssnLast4";

const PI_LABEL_MAP: [RegExp, PIField][] = [
  [/^Name$/i, "name"],
  [/^Date of Birth$/i, "birthYear"],
  [/^Year of Birth$/i, "birthYear"],
  [/^DOB$/i, "birthYear"],
  [/^Current Address$/i, "currentAddress"],
  [/^Employer$/i, "employer"],
  [/^Phone$/i, "phone"],
];

function extractPersonalInfo(lines: string[], report: CreditReport): void {
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\d+\.\s*Personal Information\s*$/i.test(lines[i] ?? "")) {
      start = i + 1;
      break;
    }
  }
  if (start < 0) return;

  let end = lines.length;
  for (let i = start; i < lines.length; i++) {
    if (/^\s*\d+\./.test(lines[i] ?? "") && !/Personal Information/i.test(lines[i] ?? "")) {
      end = i;
      break;
    }
  }

  let horizHeader = -1;
  for (let i = start; i < end; i++) {
    if (/^Equifax\s+Experian\s+TransUnion\s*$/i.test((lines[i] ?? "").trim())) {
      horizHeader = i;
      break;
    }
  }

  if (horizHeader >= 0) {
    extractPersonalInfoHorizontal(lines, horizHeader + 1, end, report);
  } else {
    extractPersonalInfoVertical(lines, start, end, report);
  }
}

const PI_HORIZ_RE: [RegExp, PIField][] = [
  [/^Name\s+(.+)$/i, "name"],
  [/^Social Security Number\s+(.+)$/i, "ssnLast4"],
  [/^SSN\s+(.+)$/i, "ssnLast4"],
  [/^Date Of Birth\s+(.+)$/i, "birthYear"],
  [/^Date of Birth\s+(.+)$/i, "birthYear"],
  [/^DOB\s+(.+)$/i, "birthYear"],
  [/^(?:Current )?Address\s+(.+)$/i, "currentAddress"],
  [/^Employer\s+(.+)$/i, "employer"],
  [/^Phone\s+(.+)$/i, "phone"],
];

function splitPIValues(rest: string, field: PIField): string[] {
  const bySpaces = rest.split(/\s{2,}/).map(s => s.trim()).filter(Boolean);
  if (bySpaces.length >= 3) return bySpaces;

  if (field === "ssnLast4") {
    const m = rest.match(/(?:x{3,}\s*\d{4}|\*{3}[-*]*\d{4}|N\/A)/gi);
    if (m && m.length >= 3) return m.map(s => {
      const digits = s.match(/\d{4}$/);
      return digits ? digits[0] : s.trim();
    });
  }
  if (field === "birthYear") {
    const m = rest.match(/(?:[A-Z][a-z]{2,8}\s+\d{1,2},\s*\d{4}|\d{1,2}\/\d{1,2}\/\d{4}|\d{4}|N\/A|-+)/gi);
    if (m && m.length >= 3) return m.map(s => s.trim());
  }
  if (field === "currentAddress") {
    const zipMatches = [...rest.matchAll(/[A-Z]{2}\s+\d{5}/g)];
    if (zipMatches.length >= 3) {
      const parts: string[] = [];
      let cursor = 0;
      for (let z = 0; z < 3; z++) {
        const zm = zipMatches[z]!;
        const segEnd = zm.index! + zm[0].length;
        parts.push(rest.slice(cursor, segEnd).trim());
        cursor = segEnd;
      }
      if (parts.every(p => p.length > 0)) return parts;
    }
    return ["", "", ""];
  }
  if (field === "name") {
    return ["", "", ""];
  }

  return [rest];
}

const PI_STOP_RE = /^(Status|Date Reported|Information Reported|Formerly|Former|Previous\s+Address|Equifax\s+Experian)/i;

function extractPersonalInfoHorizontal(
  lines: string[], start: number, end: number, report: CreditReport
): void {
  const info: typeof report.personalInfo = {};

  for (let i = start; i < end; i++) {
    const line = (lines[i] ?? "").trim();
    if (!line) continue;
    if (/Three Bureau Credit Report/i.test(line)) continue;

    let matched = false;
    for (const [re, field] of PI_HORIZ_RE) {
      const m = line.match(re);
      if (!m) continue;
      matched = true;
      if (field === "currentAddress" && info.currentAddress) break;
      const rest = m[1]!.trim();
      if (!rest) break;
      const parts = splitPIValues(rest, field);
      if (parts.length >= 3) {
        info[field] = {
          equifax: parts[0]!,
          experian: parts[1]!,
          transunion: parts[2]!,
        };
      } else if (parts.length === 1) {
        info[field] = {
          equifax: parts[0]!,
          experian: parts[0]!,
          transunion: parts[0]!,
        };
      }

      if (field === "currentAddress") {
        const contBureau: [string[], string[], string[]] = [[], [], []];
        let j = i + 1;
        for (; j < end; j++) {
          const nl = (lines[j] ?? "").trim();
          if (!nl) continue;
          if (PI_HORIZ_RE.some(([r]) => r.test(nl))) break;
          if (PI_STOP_RE.test(nl)) break;
          if (/Three Bureau Credit Report/i.test(nl)) break;
          const cleaned = nl.replace(/\bN\/A\b/g, "").trim();
          if (!cleaned) continue;
          const split = splitPIValues(cleaned, "currentAddress");
          if (split.length >= 3) {
            contBureau[0].push(split[0]!);
            contBureau[1].push(split[1]!);
            contBureau[2].push(split[2]!);
          }
        }
        if (info.currentAddress) {
          const bureaus = ["equifax", "experian", "transunion"] as const;
          for (let bi = 0; bi < 3; bi++) {
            const b = bureaus[bi];
            const v = info.currentAddress[b] ?? "";
            const cont = contBureau[bi].filter(Boolean).join(", ");
            if (v && v !== "N/A" && cont) {
              info.currentAddress[b] = v + ", " + cont;
            } else if ((!v || v === "N/A") && cont) {
              info.currentAddress[b] = cont;
            }
          }
        }
        i = j - 1;
      }
      break;
    }
  }

  report.personalInfo = info;
}

function extractPersonalInfoVertical(
  lines: string[], start: number, end: number, report: CreditReport
): void {
  const info: typeof report.personalInfo = {};
  let currentField: PIField | null = null;
  let currentBureau: Bureau | null = null;

  for (let i = start; i < end; i++) {
    const line = (lines[i] ?? "").trim();
    if (!line) continue;

    const labelMatch = PI_LABEL_MAP.find(([re]) => re.test(line));
    if (labelMatch) {
      currentField = labelMatch[1];
      currentBureau = null;
      continue;
    }

    const bureauMatch = line.match(PI_BUREAU_RE);
    if (bureauMatch) {
      currentBureau = bureauMatch[1]!.toLowerCase() as Bureau;
      continue;
    }

    if (currentField && currentBureau) {
      if (!info[currentField]) info[currentField] = {};
      const existing = info[currentField]![currentBureau];
      if (existing) {
        info[currentField]![currentBureau] = existing + ", " + line;
      } else {
        info[currentField]![currentBureau] = line;
      }
    }
  }

  report.personalInfo = info;
}

// ── X-position personal info extraction (from pdfjs getTextContent) ─

const PI_POS_LABELS: [RegExp, PIField][] = [
  [/^Name$/i, "name"],
  [/^Also Known As$/i, "name"],
  [/^Formerly Known As$/i, "name"],
  [/^Date of Birth$/i, "birthYear"],
  [/^Year of Birth$/i, "birthYear"],
  [/^DOB$/i, "birthYear"],
  [/^Current Address$/i, "currentAddress"],
  [/^Address$/i, "currentAddress"],
  [/^Social Security Number$/i, "ssnLast4"],
];

const PI_POS_STOP_RE = /^(Previous\s+Address|Former|Employer|Phone)/i;
const PI_POS_SKIP_RE = /^(Date Reported|Information Reported|Contact Information|Identification|Creditors use|Contact information|Identification is)/i;

function extractPersonalInfoPositioned(items: PositionedItem[], report: CreditReport): void {
  // Sort by page asc, y desc (top-to-bottom per page), x asc
  const sorted = [...items].sort((a, b) => {
    const pa = a.page ?? 1;
    const pb = b.page ?? 1;
    if (pa !== pb) return pa - pb;
    if (Math.abs(a.y - b.y) > 3) return b.y - a.y;
    return a.x - b.x;
  });

  // Group into lines — items from different pages never merge
  const lines: PositionedItem[][] = [];
  let cur: PositionedItem[] = [];
  let lastY: number | null = null;
  let lastPage: number | null = null;
  for (const it of sorted) {
    const pg = it.page ?? 1;
    if (lastY === null || lastPage !== pg || Math.abs(it.y - lastY) > 3) {
      if (cur.length > 0) lines.push(cur);
      cur = [it];
      lastY = it.y;
      lastPage = pg;
    } else {
      cur.push(it);
    }
  }
  if (cur.length > 0) lines.push(cur);

  // Anchor on the LAST numbered section heading — the first match is typically the
  // TOC (which has a trailing page number that pdfjs may or may not split out).
  let piStart = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const lineText = lines[i]!.map(it => it.str).join(" ").trim();
    if (/^\d+\.\s*Personal Information(\s+\d{1,3})?$/i.test(lineText)) {
      piStart = i;
      break;
    }
  }
  if (piStart < 0) return;

  let piEnd = lines.length;
  for (let i = piStart + 1; i < lines.length; i++) {
    const lineText = lines[i]!.map(it => it.str).join(" ");
    if (/^\d+\.\s/.test(lineText) && !/Personal Information/i.test(lineText)) {
      piEnd = i;
      break;
    }
  }

  const piLines = lines.slice(piStart, piEnd);

  type ColDef = { bureau: Bureau; xStart: number; xEnd: number };
  let columns: ColDef[] | null = null;

  function parseBureauHeader(line: PositionedItem[]): ColDef[] | null {
    const bureauTokens: { bureau: Bureau; x: number }[] = [];
    for (const it of line) {
      if (/^TransUnion$/i.test(it.str)) bureauTokens.push({ bureau: "transunion", x: it.x });
      else if (/^Experian$/i.test(it.str)) bureauTokens.push({ bureau: "experian", x: it.x });
      else if (/^Equifax$/i.test(it.str)) bureauTokens.push({ bureau: "equifax", x: it.x });
    }
    if (bureauTokens.length < 3) return null;
    bureauTokens.sort((a, b) => a.x - b.x);
    return bureauTokens.map((bt, idx) => ({
      bureau: bt.bureau,
      xStart: bt.x,
      xEnd: idx < bureauTokens.length - 1 ? bureauTokens[idx + 1]!.x : 9999,
    }));
  }

  for (const line of piLines) {
    columns = parseBureauHeader(line);
    if (columns) break;
  }

  if (!columns) {
    report.warnings.push("Positioned items: could not find bureau header columns");
    return;
  }

  function assignToBureau(x: number): Bureau | null {
    for (const col of columns!) {
      if (x >= col.xStart - 5 && x < col.xEnd - 5) return col.bureau;
    }
    return null;
  }

  const info: PersonalInfo = {};
  let currentField: PIField | null = null;
  let isAddrCont = false;
  let hadCurrentAddr = false;

  for (let li = 0; li < piLines.length; li++) {
    const line = piLines[li]!;
    if (line.length === 0) continue;

    // Bureau header row — update column defs (handles subsections with different x-positions)
    const newCols = parseBureauHeader(line);
    if (newCols) { columns = newCols; continue; }

    const leftToken = line[0]!.str;
    const lineText = line.map(it => it.str).join(" ").trim();

    // Section heading line itself — skip
    if (/^\d+\.\s*Personal Information$/i.test(lineText)) continue;

    if (PI_POS_STOP_RE.test(leftToken)) {
      currentField = null;
      isAddrCont = false;
      continue;
    }

    // Neutral rows that appear between Address blocks — skip without killing state
    if (PI_POS_SKIP_RE.test(leftToken)) continue;

    // Status row: if it follows an Address label, check Current vs Former
    if (/^Status$/i.test(leftToken)) {
      const statusValues = line.slice(1).map(it => it.str).join(" ").trim();
      if (/Former/i.test(statusValues) && currentField === "currentAddress") {
        if (info.currentAddress && !hadCurrentAddr) {
          delete info.currentAddress;
        }
        currentField = null;
        isAddrCont = false;
      } else if (/Current/i.test(statusValues) && currentField === "currentAddress") {
        hadCurrentAddr = true;
      }
      continue;
    }

    const labelMatch = PI_POS_LABELS.find(([re]) => re.test(leftToken));
    if (labelMatch) {
      currentField = labelMatch[1];
      isAddrCont = false;

      // For address: skip if we already captured a Current address
      if (currentField === "currentAddress" && hadCurrentAddr) {
        currentField = null;
        continue;
      }

      if (info[currentField] && currentField !== "currentAddress") {
        continue;
      }

      const valueTokens = line.filter(it =>
        !PI_POS_LABELS.some(([re]) => re.test(it.str)) &&
        !/^N\/A$/i.test(it.str)
      );
      if (valueTokens.length > 0) {
        const perBureau: Record<Bureau, string[]> = { equifax: [], experian: [], transunion: [] };
        for (const it of valueTokens) {
          const b = assignToBureau(it.x);
          if (b) perBureau[b].push(it.str);
        }
        if (!info[currentField]) info[currentField] = {};
        for (const b of BUREAUS) {
          const val = perBureau[b].join(" ").trim();
          if (val) info[currentField]![b] = val;
        }
        if (currentField === "currentAddress") isAddrCont = true;
      }
      continue;
    }

    if (isAddrCont && currentField === "currentAddress") {
      const isNewLabel = PI_HORIZ_RE.some(([re]) => re.test(lineText));
      const isNextPosLabel = PI_POS_LABELS.some(([re]) => re.test(leftToken));
      if (isNewLabel || isNextPosLabel) {
        isAddrCont = false;
        hadCurrentAddr = true;
        continue;
      }

      const perBureau: Record<Bureau, string[]> = { equifax: [], experian: [], transunion: [] };
      for (const it of line) {
        const b = assignToBureau(it.x);
        if (b) perBureau[b].push(it.str);
      }
      for (const b of BUREAUS) {
        const val = perBureau[b].join(" ").trim();
        if (val && info.currentAddress?.[b]) {
          info.currentAddress[b] = info.currentAddress[b] + ", " + val;
        }
      }
      continue;
    }

    currentField = null;
    isAddrCont = false;
  }

  // Mark address as captured if we got here with one
  if (info.currentAddress) hadCurrentAddr = true;

  report.personalInfo = info;
}

// ── Positioned-items account extraction ─────────────────────────
//
// Uses pdfjs x-coordinates to assign each text fragment to its bureau
// column, avoiding the text-merging artifacts that foil regex splitting
// (e.g. "Pays as Agreed Pays as Agreed" in one cell, or "$15,300$15,300"
// concatenated into "$1,530,015,300").

type PosColDef = { bureau: Bureau; xStart: number; xEnd: number };

const ACCT_DETAIL_LABELS = new Set([
  "Account Status", "Account Number", "Activity Designator", "Loan Type",
  "Account Type", "Date Opened", "Date Closed", "Date Reported",
  "Credit Limit", "Reported Balance", "Balance", "High Credit",
  "High Balance", "Monthly Payment Amount", "Monthly Payment",
  "Amount Past Due", "Past Due", "Charge Off Amount",
]);
const ACCT_NEG_LABELS = new Set([
  "Collection Account", "Charge Off", "Included in Bankruptcy",
]);

function groupIntoLines(items: PositionedItem[]): PositionedItem[][] {
  const sorted = [...items].sort((a, b) => {
    const pa = a.page ?? 1;
    const pb = b.page ?? 1;
    if (pa !== pb) return pa - pb;
    if (Math.abs(a.y - b.y) > 3) return b.y - a.y;
    return a.x - b.x;
  });
  const lines: PositionedItem[][] = [];
  let cur: PositionedItem[] = [];
  let lastY: number | null = null;
  let lastPage: number | null = null;
  for (const it of sorted) {
    const pg = it.page ?? 1;
    if (lastY === null || lastPage !== pg || Math.abs(it.y - lastY) > 3) {
      if (cur.length > 0) lines.push(cur);
      cur = [it];
      lastY = it.y;
      lastPage = pg;
    } else {
      cur.push(it);
    }
  }
  if (cur.length > 0) lines.push(cur);
  return lines;
}

function findBureauColumns(line: PositionedItem[]): PosColDef[] | null {
  const tokens: { bureau: Bureau; x: number }[] = [];
  for (const it of line) {
    if (/^Equifax$/i.test(it.str)) tokens.push({ bureau: "equifax", x: it.x });
    else if (/^Experian$/i.test(it.str)) tokens.push({ bureau: "experian", x: it.x });
    else if (/^TransUnion$/i.test(it.str)) tokens.push({ bureau: "transunion", x: it.x });
  }
  if (tokens.length < 3) return null;
  tokens.sort((a, b) => a.x - b.x);
  return tokens.map((t, i) => ({
    bureau: t.bureau,
    xStart: t.x,
    xEnd: i < tokens.length - 1 ? tokens[i + 1]!.x : 9999,
  }));
}

function assignBureauByX(x: number, cols: PosColDef[]): Bureau | null {
  for (const col of cols) {
    if (x >= col.xStart - 5 && x < col.xEnd - 5) return col.bureau;
  }
  return null;
}

function extractAccountsPositioned(
  items: PositionedItem[],
  textLines: string[],
  report: CreditReport,
): void {
  const posLines = groupIntoLines(items);

  // Find account section headers: "N.M Creditor (STATUS)" lines by matching
  // the positioned text against the same HEADER_RE, skipping TOC entries.
  type PosAccountHeader = {
    posLineIdx: number;
    section: number;
    idx: number;
    creditor: string;
    statusToken: string;
  };
  const headers: PosAccountHeader[] = [];
  for (let li = 0; li < posLines.length; li++) {
    const lineText = posLines[li]!.map(it => it.str).join(" ").trim();
    if (TOC_TAIL_RE.test(lineText) && (!lineText.includes("(") || TOC_PAREN_TAIL_RE.test(lineText))) continue;
    const m = lineText.match(HEADER_RE);
    if (!m) continue;
    headers.push({
      posLineIdx: li,
      section: parseInt(m[1]!, 10),
      idx: parseInt(m[2]!, 10),
      creditor: m[3]!.trim(),
      statusToken: (m[4] ?? "OPEN").trim(),
    });
  }

  headers.sort((a, b) => a.posLineIdx - b.posLineIdx);

  type ParsedPosEntry = {
    header: PosAccountHeader;
    account: Account;
    bureaus: Partial<Record<Bureau, BureauAccountDetail>>;
  };
  const parsed: ParsedPosEntry[] = [];

  for (let h = 0; h < headers.length; h++) {
    const header = headers[h]!;
    let nextIdx = headers[h + 1]?.posLineIdx ?? posLines.length;
    // Cap at the next top-level section heading so the last account in a
    // section doesn't bleed into Collections / Public Records / Inquiries.
    for (let k = header.posLineIdx + 1; k < nextIdx; k++) {
      const lineText = posLines[k]!.map(it => it.str).join(" ").trim();
      if (SECTION_HEADING_RE.test(lineText) && !HEADER_RE.test(lineText)) {
        nextIdx = k;
        break;
      }
    }
    const blockLines = posLines.slice(header.posLineIdx + 1, nextIdx);

    const isCollectionsSection = header.section === 11;
    const isHeaderNegative = NEGATIVE_STATUS_TOKENS.some(t => header.statusToken.includes(t));

    // Find bureau column header within this block
    let columns: PosColDef[] | null = null;
    for (const line of blockLines) {
      columns = findBureauColumns(line);
      if (columns) break;
    }

    const bureaus: Partial<Record<Bureau, BureauAccountDetail>> = {
      equifax: {},
      experian: {},
      transunion: {},
    };
    let blockNegativeFlag = false;

    if (columns) {
      // The label column is everything to the left of the first bureau column
      const labelXEnd = columns[0]!.xStart - 5;

      for (const line of blockLines) {
        if (findBureauColumns(line)) continue;
        const lineText = line.map(it => it.str).join(" ").trim();
        if (!lineText || /^Three Bureau Credit Report/i.test(lineText)) continue;

        // Extract label from items in the label column
        const labelItems = line.filter(it => it.x < labelXEnd);
        const label = labelItems.map(it => it.str).join(" ").trim();
        if (!label) continue;

        // Extract per-bureau values from items in bureau columns
        const perBureau: Record<Bureau, string[]> = { equifax: [], experian: [], transunion: [] };
        for (const it of line) {
          if (it.x < labelXEnd) continue;
          const b = assignBureauByX(it.x, columns);
          if (b) perBureau[b].push(it.str);
        }
        const eq = perBureau.equifax.join(" ").trim();
        const ex = perBureau.experian.join(" ").trim();
        const tu = perBureau.transunion.join(" ").trim();

        // Check for negative indicator labels
        const lowerLabel = label.toLowerCase();
        const isNegLabel = ACCT_NEG_LABELS.has(label) || /past due/i.test(lowerLabel);
        if (isNegLabel) {
          if (parseNonZero(eq) || parseNonZero(ex) || parseNonZero(tu)) {
            blockNegativeFlag = true;
          }
          continue;
        }

        // Match known detail labels and assign
        const matchedLabel = [...ACCT_DETAIL_LABELS].find(
          dl => lowerLabel === dl.toLowerCase() || label === dl,
        );
        if (matchedLabel) {
          assignField(bureaus.equifax!, matchedLabel, eq);
          assignField(bureaus.experian!, matchedLabel, ex);
          assignField(bureaus.transunion!, matchedLabel, tu);
        }
      }
    } else {
      // No column header found in positioned data — fall back to text parse
      // Find the same block in the text lines and use the text-based parser
      const textBlock = findTextBlock(header, textLines);
      if (textBlock) {
        const result = parseAccountBlock(textBlock, header);
        Object.assign(bureaus, result.bureaus);
        blockNegativeFlag = result.blockNegativeFlag;
      }
    }

    // Drop bureaus with no useful data
    for (const b of BUREAUS) {
      const d = bureaus[b];
      if (!d || Object.keys(d).length === 0) delete bureaus[b];
    }

    const isNeg = isCollectionsSection || isHeaderNegative || blockNegativeFlag;
    const category = pickCategory(header.statusToken, blockNegativeFlag, isCollectionsSection);

    parsed.push({
      header,
      account: { creditor: header.creditor, category, isNegative: isNeg, bureaus },
      bureaus,
    });
  }

  // Content-based dedupe
  function fp(e: ParsedPosEntry): string {
    const parts: string[] = [e.header.creditor.toUpperCase()];
    for (const b of BUREAUS) {
      const d = e.bureaus[b];
      if (!d) { parts.push("-"); continue; }
      parts.push([d.accountNumber ?? "", d.dateOpened ?? "", String(d.balance ?? ""), d.accountStatus ?? ""].join("|"));
    }
    return parts.join("||");
  }
  const seen = new Set<string>();
  for (const entry of parsed) {
    const f = fp(entry);
    if (seen.has(f)) continue;
    seen.add(f);
    report.accounts.push(entry.account);
  }
}

function findTextBlock(
  header: { creditor: string; section: number; idx: number },
  lines: string[],
): string[] | null {
  const pattern = new RegExp(
    `^${header.section}\\.${header.idx}\\s+` +
    header.creditor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  for (let i = 0; i < lines.length; i++) {
    if (pattern.test((lines[i] ?? "").trim())) {
      let end = lines.length;
      for (let j = i + 1; j < lines.length; j++) {
        if (HEADER_RE.test((lines[j] ?? "").trim())) { end = j; break; }
      }
      return lines.slice(i + 1, end);
    }
  }
  return null;
}

// ── Inquiry extraction ──────────────────────────────────────────

const DATE_RE = /^([A-Z][a-z]{2}\s+\d{1,2},\s*\d{4})\s+(.+)$/;
const BUREAU_NAME_RE = /^(Equifax|Experian|TransUnion)\s*$/i;

const ADDR_SUFFIXES = new Set([
  "STREET", "ST", "STRE", "AVENUE", "AVE", "AVEN", "ROAD", "RD",
  "DRIVE", "DR", "BOULEVARD", "BLVD", "LANE", "LN", "COURT", "CT",
  "CIRCLE", "CIR", "PLACE", "PL", "PARKWAY", "PKWY", "HIGHWAY", "HWY",
  "FREEWAY", "FWY", "FW", "TRAIL", "TRL", "WAY", "TERRACE", "TER",
  "PLAZA", "PLZ", "SQUARE", "SQ", "LOOP", "CENTER", "CTR", "FLOOR", "FL",
]);

const ADDR_DIRECTIONALS = new Set([
  "N", "S", "E", "W", "NE", "NW", "SE", "SW",
  "NORTH", "SOUTH", "EAST", "WEST",
]);

export function stripInquiryAddress(raw: string): string {
  const tokens = raw.split(/\s+/);
  for (let i = 0; i < tokens.length; i++) {
    if (!/^\d{1,6}$/.test(tokens[i]!)) continue;

    let hasSuffix = false;
    for (let j = i + 1; j < tokens.length; j++) {
      if (ADDR_SUFFIXES.has(tokens[j]!.toUpperCase())) { hasSuffix = true; break; }
    }

    const nextUp = (tokens[i + 1] ?? "").toUpperCase();
    if (hasSuffix || ADDR_DIRECTIONALS.has(nextUp)) {
      const result = tokens.slice(0, i).join(" ").trim();
      if (result) return result;
    }
  }

  const poBox = raw.match(/\s+PO\s+BOX\s+\d+/i);
  if (poBox) return raw.slice(0, poBox.index).trim();

  const suite = raw.match(/\s+(?:SUITE|STE)[\s.]+\S+/i);
  if (suite) return raw.slice(0, suite.index).trim();

  const sz = raw.match(/[,\s]\s*[A-Z]{2}\s+\d{5}/);
  if (sz) return raw.slice(0, sz.index).trim();

  return raw.trim();
}

function extractInquiries(lines: string[], report: CreditReport): void {
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\d+\.\s*Inquiries\s*$/.test(lines[i] ?? "")) {
      start = i + 1;
      break;
    }
  }
  if (start < 0) return;

  let end = lines.length;
  for (let i = start; i < lines.length; i++) {
    if (/^\s*\d+\./.test(lines[i] ?? "") && !/Inquiries/i.test(lines[i] ?? "")) {
      end = i;
      break;
    }
  }

  let hardIdx = -1;
  let softIdx = -1;
  for (let i = start; i < end; i++) {
    const line = (lines[i] ?? "").trim();
    if (/^Hard\s+Inquiries$/i.test(line)) hardIdx = i;
    if (/^Soft\s+Inquiries$/i.test(line)) softIdx = i;
  }

  const softLines = new Set<number>();
  if (softIdx >= 0) {
    let softEnd: number;
    if (hardIdx > softIdx) {
      softEnd = hardIdx;
    } else if (hardIdx >= 0 && hardIdx < softIdx) {
      softEnd = end;
      for (let i = softIdx + 1; i < end; i++) {
        const line = (lines[i] ?? "").trim();
        if (/^Date\s+Company\s+Address$/i.test(line)) {
          let hasBureauBetween = false;
          for (let j = softIdx + 1; j < i; j++) {
            if (BUREAU_NAME_RE.test((lines[j] ?? "").trim())) {
              hasBureauBetween = true;
              break;
            }
          }
          if (!hasBureauBetween) { softEnd = i; break; }
        }
      }
    } else {
      softEnd = softIdx + 1;
      for (let i = softIdx + 1; i < end; i++) {
        const line = (lines[i] ?? "").trim();
        if (!line) { softEnd = i + 1; continue; }
        if (BUREAU_NAME_RE.test(line)) break;
        if (DATE_RE.test(line)) break;
        softEnd = i + 1;
      }
    }
    for (let i = softIdx; i < softEnd; i++) softLines.add(i);
  }

  const bureauOrder: Bureau[] = [];
  for (let i = start; i < end; i++) {
    if (softLines.has(i)) continue;
    const line = (lines[i] ?? "").trim();
    const bm = line.match(BUREAU_NAME_RE);
    if (bm) bureauOrder.push(bm[1]!.toLowerCase() as Bureau);
  }

  let dcaCount = 0;
  let currentBureau: Bureau | null = null;
  for (let i = start; i < end; i++) {
    if (softLines.has(i)) continue;
    const line = (lines[i] ?? "").trim();
    if (!line) continue;
    if (/^(Hard|Soft)\s+Inquiries$/i.test(line)) continue;
    if (/Three Bureau Credit Report/i.test(line)) continue;
    if (BUREAU_NAME_RE.test(line)) continue;

    if (/^Date\s+Company\s+Address$/i.test(line)) {
      currentBureau = bureauOrder[dcaCount] ?? null;
      dcaCount++;
      continue;
    }

    if (currentBureau) {
      const dateMatch = line.match(DATE_RE);
      if (dateMatch) {
        const rawCompany = dateMatch[2]!.split(/\s{2,}/)[0]?.trim() || dateMatch[2]!.trim();
        const company = stripInquiryAddress(rawCompany);
        report.inquiries.push({
          bureau: currentBureau,
          creditor: company,
          date: dateMatch[1]!,
          type: "hard",
        });
      }
    }
  }
}
