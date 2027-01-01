/**
 * SmartCredit /reports/3b text parser.
 *
 * The /reports/3b page renders bureau names (TransUnion®, Experian®, Equifax®)
 * stacked above three score values, a "Credit Report Date" field, an
 * "Account History" section with per-account rows (3-column per-bureau layout),
 * and an "Inquiries" section followed by "Creditor Contacts".
 *
 * This is a DIFFERENT layout from the FSN ConsumerDirect engine — parseFSNAny
 * returns null/0 on this text.
 */

import type {
  Account,
  AccountCategory,
  Bureau,
  BureauAccountDetail,
  BureauScores,
  BureauSummary,
  CreditReport,
  Inquiry,
  PersonalInfo,
} from "./types.ts";
import {
  categorizeBureau,
  isNegativeCategory,
  parseDollar,
  rollupCategory,
} from "./shared.ts";

const BUREAU_ORDER: readonly Bureau[] = ["transunion", "experian", "equifax"] as const;

function stripBureauSymbols(s: string): string {
  return s.replace(/[®™]/g, "").trim();
}

const BUREAU_HEADER_RE = /^(TransUnion|Experian|Equifax)[®™]?$/i;

function isBureauHeader(line: string): boolean {
  return BUREAU_HEADER_RE.test(line.trim());
}

function emptyReport(): CreditReport {
  return {
    platform: "smartcredit",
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
}

export function looksLikeSmartCredit3B(text: string): boolean {
  const hasAllBureaus =
    /TransUnion/i.test(text) &&
    /Experian/i.test(text) &&
    /Equifax/i.test(text);
  const hasReportDate = /Credit Report Date/i.test(text);
  const hasAccountHistory = /Account History/i.test(text);
  return hasAllBureaus && (hasReportDate || hasAccountHistory);
}

export function parseSmartCredit(text: string): CreditReport {
  const report = emptyReport();

  if (!looksLikeSmartCredit3B(text)) {
    report.errors.push("Not a SmartCredit /reports/3b credit report");
    return report;
  }

  const lines = text.split("\n");

  parseScores(lines, report);
  parseReportDate(lines, report);
  parseSummaryStats(lines, report);
  parsePersonalInfo(lines, report);
  parseAccountHistory(lines, report);
  parseInquiries(lines, report);
  computeAverageAge(report);

  return report;
}

function parseScores(lines: string[], report: CreditReport): void {
  const trimmed = lines.map((l) => l.trim());
  const bureauMap: Record<string, Bureau> = {
    transunion: "transunion",
    experian: "experian",
    equifax: "equifax",
  };

  const nameIndices: number[] = [];
  const nameOrder: Bureau[] = [];
  for (let i = 0; i < trimmed.length; i++) {
    const stripped = stripBureauSymbols(trimmed[i] ?? "").toLowerCase();
    if (bureauMap[stripped] && nameOrder.length < 3) {
      nameIndices.push(i);
      nameOrder.push(bureauMap[stripped]!);
    }
  }

  if (nameIndices.length < 3) return;

  const searchStart = nameIndices[nameIndices.length - 1]! + 1;
  let assigned = 0;
  for (let i = searchStart; i < trimmed.length && assigned < 3; i++) {
    const m = (trimmed[i] ?? "").match(/^(\d{3})$/);
    if (m) {
      const score = parseInt(m[1]!, 10);
      if (score >= 300 && score <= 850) {
        report.scores[nameOrder[assigned]!] = score;
        assigned++;
      }
    }
  }
}

function parseReportDate(lines: string[], report: CreditReport): void {
  for (let i = 0; i < lines.length; i++) {
    if (/Credit Report Date/i.test(lines[i] ?? "")) {
      const sameLine = (lines[i] ?? "").replace(/Credit Report Date[:\s]*/i, "").trim();
      if (sameLine) {
        report.reportDate = sameLine;
        return;
      }
      for (let j = i + 1; j < lines.length; j++) {
        const val = (lines[j] ?? "").trim();
        if (val) {
          report.reportDate = val;
          return;
        }
      }
    }
  }
}

function parseSummaryStats(lines: string[], report: CreditReport): void {
  const trimmed = lines.map((l) => (l ?? "").trim());

  const summaryFields: Array<{
    labels: string[];
    field: keyof BureauSummary;
    isDollar?: boolean;
  }> = [
    { labels: ["Total Accounts"], field: "totalAccounts" },
    { labels: ["Open Accounts"], field: "openAccounts" },
    { labels: ["Closed Accounts"], field: "closedAccounts" },
    { labels: ["Total Balances", "Balances"], field: "totalBalance", isDollar: true },
    { labels: ["Total Credit Limit"], field: "totalCreditLimit", isDollar: true },
    { labels: ["Inquiries", "Inquiries (2 Years)"], field: "inquiries" },
  ];

  const allLabels = new Set(summaryFields.flatMap((f) => f.labels));

  for (const { labels, field, isDollar } of summaryFields) {
    let found = false;
    for (const label of labels) {
      if (found) break;
      for (let i = 0; i < trimmed.length; i++) {
        if (trimmed[i] !== label) continue;
        const values: { bureau: Bureau; n: number }[] = [];
        for (let j = i + 1; j < trimmed.length && values.length < 3; j++) {
          const val = trimmed[j] ?? "";
          if (!val) continue;
          if (allLabels.has(val) || /^Account History$/i.test(val)) break;
          const bureau = BUREAU_ORDER[values.length];
          if (!bureau) break;
          const n = isDollar ? parseDollar(val) : parseInt(val.replace(/[^\d]/g, ""), 10);
          if (n !== null && Number.isFinite(n)) {
            values.push({ bureau, n });
          } else {
            break;
          }
        }
        if (values.length === 3) {
          for (const { bureau, n } of values) {
            (report.summary[bureau] as any)[field] = n;
          }
          found = true;
          break;
        }
      }
    }
  }
}

const ACCOUNT_DETAIL_LABELS = new Set([
  "Account #",
  "Account Number",
  "Account Type",
  "Account Status",
  "Date Opened",
  "Balance",
  "Balance Owed",
  "Credit Limit",
  "High Credit",
  "High Balance",
  "Monthly Payment",
  "Payment Amount",
  "Past Due",
  "Past Due Amount",
  "Payment Status",
  "Last Reported",
  "Date Closed",
  "Closed Date",
  "Condition",
]);

/**
 * SmartCredit /reports/3b puts personal info in a 3-column block:
 *   Personal Information
 *   TransUnion®  Experian®  Equifax®
 *   Name
 *   JOHN DOE     JOHN DOE   JOHN DOE
 *   Date of Birth
 *   01/15/1990   01/15/1990 01/15/1990
 *   Address
 *   123 MAIN ST  123 MAIN ST 123 MAIN ST
 *   ANYTOWN, ST 12345  ...
 */
function parsePersonalInfo(lines: string[], report: CreditReport): void {
  const trimmed = lines.map(l => l.trim());
  let start = -1;
  for (let i = 0; i < trimmed.length; i++) {
    if (/^Personal\s+Information$/i.test(trimmed[i]!)) {
      start = i + 1;
      break;
    }
  }
  if (start < 0) return;

  const end = Math.min(start + 40, trimmed.length);
  const info: PersonalInfo = {};

  function readTriple(idx: number): Partial<Record<Bureau, string>> | null {
    if (idx >= end) return null;
    const raw = trimmed[idx]!;
    if (!raw || /^(Name|Date of Birth|Address|SSN|Employer|Phone)/i.test(raw)) return null;
    const parts = raw.split(/\s{2,}/).map(s => s.trim()).filter(Boolean);
    if (parts.length === 0) return null;
    const result: Partial<Record<Bureau, string>> = {};
    if (parts[0]) result.transunion = parts[0];
    if (parts[1]) result.experian = parts[1];
    else if (parts[0]) result.experian = parts[0];
    if (parts[2]) result.equifax = parts[2];
    else if (parts[0]) result.equifax = parts[0];
    return result;
  }

  for (let i = start; i < end; i++) {
    const line = trimmed[i]!;
    if (/^Account History$/i.test(line)) break;

    if (/^Name$/i.test(line)) {
      const val = readTriple(i + 1);
      if (val) info.name = val;
    } else if (/^Date of Birth$/i.test(line)) {
      const val = readTriple(i + 1);
      if (val) info.birthYear = val;
    } else if (/^(Current\s+)?Address$/i.test(line)) {
      const val = readTriple(i + 1);
      if (val) {
        if (!info.currentAddress) info.currentAddress = val;
        const addr2 = readTriple(i + 2);
        if (addr2) {
          for (const b of BUREAU_ORDER) {
            if (val[b] && addr2[b]) val[b] = `${val[b]}, ${addr2[b]}`;
          }
        }
      }
    } else if (/^Employer$/i.test(line)) {
      const val = readTriple(i + 1);
      if (val) info.employer = val;
    } else if (/^Phone$/i.test(line)) {
      const val = readTriple(i + 1);
      if (val) info.phone = val;
    }
  }

  report.personalInfo = info;
}

function parseAccountHistory(lines: string[], report: CreditReport): void {
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^Account History$/i.test((lines[i] ?? "").trim())) startIdx = i;
  }
  if (startIdx === -1) return;

  let inquiryIdx = -1;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (/^Inquiries(\s|$)/i.test((lines[i] ?? "").trim())) inquiryIdx = i;
  }
  const endIdx = inquiryIdx !== -1 ? inquiryIdx : lines.length;
  const section = lines.slice(startIdx, endIdx);
  const trimmed = section.map((l) => l.trim());

  const accountNumIndices: number[] = [];
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === "Account Number" || trimmed[i] === "Account #") {
      accountNumIndices.push(i);
    }
  }

  for (let a = 0; a < accountNumIndices.length; a++) {
    const acctNumIdx = accountNumIndices[a]!;
    const blockEnd = a + 1 < accountNumIndices.length
      ? accountNumIndices[a + 1]!
      : trimmed.length;

    const prevBoundary = a > 0 ? accountNumIndices[a - 1]! : 0;
    let creditor = "Unknown";
    for (let j = acctNumIdx - 1; j >= prevBoundary; j--) {
      const line = trimmed[j] ?? "";
      if (!line) continue;
      if (ACCOUNT_DETAIL_LABELS.has(line)) continue;
      if (/^(Account History|Inquiries|Summary|Credit Report Date)/i.test(line)) continue;
      if (isBureauHeader(line)) continue;
      if (/^(Recently|Newly)\s+Added$/i.test(line)) continue;
      if (/\d+%\s*utilization/i.test(line)) continue;
      if (/^Credit Utilization$/i.test(line)) continue;
      if (/^(Open|Closed|In Dispute|Recently Removed|Negative|Chargeoff|Charge Off)$/i.test(line)) continue;
      if (/^Closed On\s+/i.test(line)) continue;
      if (/^Last Payment:/i.test(line)) continue;
      if (/^\d+(\.\d+)?%$/.test(line)) continue;
      creditor = line.replace(/\s+\S*[*#X]{1,}\S*$/, "").trim() || line;
      break;
    }

    const fields: Map<string, string[]> = new Map();
    for (let j = acctNumIdx; j < blockEnd; j++) {
      const line = trimmed[j] ?? "";
      if (!line) continue;
      for (const label of ACCOUNT_DETAIL_LABELS) {
        if (line === label || line.startsWith(label + ":") || line.startsWith(label + "\t")) {
          if (fields.has(label)) break;

          const valueOnLine = line.slice(label.length).replace(/^[:\s]+/, "").trim();
          if (valueOnLine) {
            fields.set(label, [valueOnLine]);
          } else {
            const values: string[] = [];
            for (let k = j + 1; k < blockEnd && values.length < 3; k++) {
              const val = (trimmed[k] ?? "").trim();
              if (!val) continue;
              if (ACCOUNT_DETAIL_LABELS.has(val)) break;
              if (isBureauHeader(val)) break;
              if (/^(Recently|Newly)\s+Added$/i.test(val)) break;
              values.push(val);
            }
            if (values.length > 0) {
              fields.set(label, values);
            }
          }
          break;
        }
      }
    }

    const getField = (labels: string[], bureauIdx: number): string | undefined => {
      for (const label of labels) {
        const vals = fields.get(label);
        if (!vals) continue;
        if (vals.length === 1) return vals[0];
        const val = vals[bureauIdx];
        if (!val) return undefined;
        if (/^[—–\-]{1,4}$/.test(val)) return undefined;
        return val;
      }
      return undefined;
    };

    const getDollar = (labels: string[], bureauIdx: number): number | null => {
      return parseDollar(getField(labels, bureauIdx));
    };

    const bureaus: Partial<Record<Bureau, BureauAccountDetail>> = {};
    let anyBureauHasData = false;

    for (let bIdx = 0; bIdx < BUREAU_ORDER.length; bIdx++) {
      const bureau = BUREAU_ORDER[bIdx]!;

      const acctNum = getField(["Account #", "Account Number"], bIdx);
      const rawType = getField(["Account Type"], bIdx);
      const acctType = normalizeAccountType(rawType);
      const acctStatus = getField(["Account Status"], bIdx);
      const dateOpened = getField(["Date Opened"], bIdx);
      const dateClosed = getField(["Date Closed", "Closed Date"], bIdx);
      const balance = getDollar(["Balance", "Balance Owed"], bIdx);
      const creditLimit = getDollar(["Credit Limit"], bIdx);
      const highCredit = getDollar(["High Credit", "High Balance"], bIdx);
      const monthlyPayment = getDollar(["Monthly Payment", "Payment Amount"], bIdx);
      const pastDue = getDollar(["Past Due", "Past Due Amount"], bIdx);
      const paymentStatus = getField(["Payment Status"], bIdx);
      const lastReported = getField(["Last Reported"], bIdx);
      const condition = getField(["Condition"], bIdx);

      const hasData = acctNum || acctType || acctStatus || dateOpened ||
        balance !== null || creditLimit !== null || paymentStatus;

      if (!hasData) continue;

      anyBureauHasData = true;
      bureaus[bureau] = {
        accountNumber: acctNum,
        accountType: acctType,
        accountStatus: acctStatus,
        accountCondition: condition,
        dateOpened,
        dateClosed,
        balance,
        creditLimit,
        highCredit,
        monthlyPayment,
        pastDue,
        paymentStatus,
        lastReported,
      };
    }

    if (!anyBureauHasData) continue;

    const perBureauCat: Partial<Record<Bureau, AccountCategory>> = {};
    for (const bureau of BUREAU_ORDER) {
      if (bureaus[bureau]) {
        perBureauCat[bureau] = categorizeBureau(bureaus[bureau]!);
      }
    }

    const category = rollupCategory(perBureauCat);
    report.accounts.push({
      creditor,
      category,
      isNegative: isNegativeCategory(category),
      bureaus,
    });
  }
}

function normalizeAccountType(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  const lower = raw.toLowerCase();
  if (
    lower === "credit card" ||
    lower === "flexible spending credit card" ||
    lower === "charge account"
  ) {
    return "Revolving";
  }
  return raw;
}

function parseInquiries(lines: string[], report: CreditReport): void {
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^Inquiries(\s|$)/i.test((lines[i] ?? "").trim())) startIdx = i;
  }
  if (startIdx === -1) return;

  const section = lines.slice(startIdx + 1);
  const trimmed = section.map((l) => l.trim());

  let currentBureau: Bureau = "transunion";
  const bureauMap: Record<string, Bureau> = {
    transunion: "transunion",
    experian: "experian",
    equifax: "equifax",
  };

  for (let i = 0; i < trimmed.length; i++) {
    const line = trimmed[i] ?? "";

    if (/^Creditor Contacts/i.test(line)) break;

    const stripped = stripBureauSymbols(line).toLowerCase();

    if (bureauMap[stripped]) {
      currentBureau = bureauMap[stripped]!;
      continue;
    }

    const dateMatch = line.match(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/);
    if (dateMatch) {
      let creditorLine = "Unknown";
      let inquiryBureau: Bureau | undefined;
      for (let k = i + 1; k < trimmed.length; k++) {
        const next = trimmed[k] ?? "";
        if (!next) continue;
        if (/^Creditor Contacts/i.test(next)) break;
        const nextStripped = stripBureauSymbols(next).toLowerCase();
        if (bureauMap[nextStripped]) {
          inquiryBureau = bureauMap[nextStripped]!;
          break;
        }
        if (!next.match(/^\d{1,2}[\/\-]/)) {
          creditorLine = next;
          for (let m = k + 1; m < trimmed.length; m++) {
            const after = trimmed[m] ?? "";
            if (!after) continue;
            const afterStripped = stripBureauSymbols(after).toLowerCase();
            if (bureauMap[afterStripped]) inquiryBureau = bureauMap[afterStripped]!;
            break;
          }
          break;
        }
        break;
      }
      const bureau = inquiryBureau ?? currentBureau;
      if (creditorLine !== "Unknown") {
        report.inquiries.push({
          bureau,
          creditor: creditorLine,
          date: dateMatch[1]!,
          type: "hard",
        });
      }
      if (inquiryBureau) currentBureau = inquiryBureau;
    }
  }
}

function computeAverageAge(report: CreditReport): void {
  let refDate = new Date();
  if (report.reportDate) {
    const parts = report.reportDate.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (parts) {
      refDate = new Date(
        parseInt(parts[3]!, 10),
        parseInt(parts[1]!, 10) - 1,
        parseInt(parts[2]!, 10),
      );
    }
  }

  for (const bureau of BUREAU_ORDER) {
    const ages: number[] = [];
    for (const account of report.accounts) {
      const detail = account.bureaus[bureau];
      if (!detail?.dateOpened) continue;
      const parts = detail.dateOpened.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (!parts) continue;
      const opened = new Date(
        parseInt(parts[3]!, 10),
        parseInt(parts[1]!, 10) - 1,
        parseInt(parts[2]!, 10),
      );
      const months =
        (refDate.getFullYear() - opened.getFullYear()) * 12 +
        (refDate.getMonth() - opened.getMonth());
      if (months >= 0) ages.push(months);
    }
    if (ages.length > 0) {
      report.summary[bureau].averageAgeMonths = Math.round(
        ages.reduce((sum, a) => sum + a, 0) / ages.length,
      );
    }
  }
}
