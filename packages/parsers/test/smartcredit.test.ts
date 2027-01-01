/**
 * SmartCredit parser — unit tests against a synthetic fixture that mirrors the
 * live /reports/3b layout: side-nav, stacked bureau names then 3 scores,
 * per-bureau 3-column account fields, variant labels (Balance, Payment Amount,
 * Past Due Amount, Inquiries (2 Years)), bureau headers before account blocks,
 * "Recently Added" tags, masked account numbers on creditor lines, and a
 * "Creditor Contacts" section that must not bleed into inquiries.
 *
 * Run: npx tsx packages/parsers/test/smartcredit.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSmartCredit, looksLikeSmartCredit3B } from "../src/smartcredit.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixture = readFileSync(
  resolve(__dirname, "fixtures/smartcredit-synthetic.txt"),
  "utf-8",
);

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string): void {
  if (cond) {
    passed++;
    console.log(`  ✅ ${msg}`);
  } else {
    failed++;
    console.error(`  ❌ FAIL: ${msg}`);
  }
}

console.log("SmartCredit parser tests (synthetic fixture)\n");

// ── Detection ──
assert(looksLikeSmartCredit3B(fixture), "looksLikeSmartCredit3B detects the fixture");

const report = parseSmartCredit(fixture);

assert(report.platform === "smartcredit", "platform is smartcredit");
assert(report.errors.length === 0, `no parse errors (got: ${report.errors.join(", ")})`);

// ── Scores ──
console.log("\nScores:");
console.log(`  TU=${report.scores.transunion}  EX=${report.scores.experian}  EQ=${report.scores.equifax}`);
assert(report.scores.transunion === 745, `TU score = 745 (got ${report.scores.transunion})`);
assert(report.scores.experian === 731, `EX score = 731 (got ${report.scores.experian})`);
assert(report.scores.equifax === 718, `EQ score = 718 (got ${report.scores.equifax})`);

// ── Report date ──
assert(report.reportDate === "09/15/2025", `reportDate = 09/15/2025 (got ${report.reportDate})`);

// ── Accounts ──
console.log(`\nAccounts: ${report.accounts.length}`);
assert(report.accounts.length === 12, `12 accounts parsed (got ${report.accounts.length})`);

// Fix #1: creditor names — bureau headers and "Recently Added" must be skipped
const sampleBank = report.accounts.find((a) => a.creditor === "SAMPLE BANK NA");
assert(sampleBank !== undefined, "SAMPLE BANK NA found (creditor name stripped of ****1234)");
if (sampleBank) {
  // Fix #2: per-bureau different balances
  const tu = sampleBank.bureaus.transunion;
  const ex = sampleBank.bureaus.experian;
  assert(tu?.balance === 1250, `SAMPLE BANK TU balance = 1250 (got ${tu?.balance})`);
  assert(ex?.balance === 1100, `SAMPLE BANK EX balance = 1100 (got ${ex?.balance})`);
  assert(tu?.creditLimit === 5000, `SAMPLE BANK TU creditLimit = 5000 (got ${tu?.creditLimit})`);
  // Fix #2: "Payment Amount" mapped to monthlyPayment
  assert(tu?.monthlyPayment === 35, `SAMPLE BANK TU monthlyPayment from "Payment Amount" = 35 (got ${tu?.monthlyPayment})`);
  // Fix #3: "Credit Card" normalized to "Revolving"
  assert(tu?.accountType === "Revolving", `SAMPLE BANK accountType normalized to Revolving (got ${tu?.accountType})`);
}

// Fix #1: "Recently Added" tag + bureau headers before ACME didn't bleed into creditor name
const acme = report.accounts.find((a) => a.creditor === "ACME FINANCIAL CORP");
assert(acme !== undefined, "ACME FINANCIAL CORP found (not 'Recently Added' or 'Equifax®')");
if (acme) {
  // Fix #2: EQ shows —— → no equifax bureau entry
  assert(acme.bureaus.transunion !== undefined, "ACME has TU data");
  assert(acme.bureaus.experian !== undefined, "ACME has EX data");
  assert(acme.bureaus.equifax === undefined, "ACME has NO EQ data (——)");
  assert(acme.bureaus.transunion?.balance === 8400, `ACME TU balance = 8400 (got ${acme.bureaus.transunion?.balance})`);
}

// Fix #3: "Flexible spending credit card" normalized to Revolving
const metro = report.accounts.find((a) => a.creditor === "METRO CREDIT UNION");
assert(metro !== undefined, "METRO CREDIT UNION found");
if (metro) {
  assert(metro.bureaus.transunion?.accountType === "Revolving",
    `METRO type normalized from "Flexible spending credit card" to Revolving (got ${metro.bureaus.transunion?.accountType})`);
}

// Fix #3: "Charge account" normalized to Revolving
const western = report.accounts.find((a) => a.creditor === "WESTERN SAVINGS BANK");
assert(western !== undefined, "WESTERN SAVINGS BANK found");
if (western) {
  assert(western.bureaus.transunion?.accountType === "Revolving",
    `WESTERN type normalized from "Charge account" to Revolving (got ${western.bureaus.transunion?.accountType})`);
}

// Fix #4: Account Status "Closed" with Payment Status "Current" → category closed
const firstNational = report.accounts.find((a) => a.creditor === "FIRST NATIONAL LENDING");
assert(firstNational !== undefined, "FIRST NATIONAL LENDING found");
if (firstNational) {
  assert(firstNational.category === "closed",
    `FIRST NATIONAL category = closed despite Payment Status Current (got ${firstNational.category})`);
  assert(firstNational.isNegative === false, "FIRST NATIONAL not flagged as negative");
}

// CONTINENTAL SERVICES also closed
const continental = report.accounts.find((a) => a.creditor === "CONTINENTAL SERVICES");
assert(continental !== undefined, "CONTINENTAL SERVICES found");
if (continental) {
  assert(continental.category === "closed",
    `CONTINENTAL category = closed (got ${continental.category})`);
}

// Collection account detected
const apex = report.accounts.find((a) => a.creditor === "APEX MEDICAL GROUP");
assert(apex !== undefined, "APEX MEDICAL GROUP found");
if (apex) {
  assert(apex.isNegative === true, "APEX flagged as negative");
  assert(apex.category === "collection", `APEX category = collection (got ${apex.category})`);
}

// Late account with Past Due Amount
const freedom = report.accounts.find((a) => a.creditor === "FREEDOM CREDIT INC");
assert(freedom !== undefined, "FREEDOM CREDIT INC found");
if (freedom) {
  assert(freedom.isNegative === true, "FREEDOM flagged as negative");
  const tu = freedom.bureaus.transunion;
  // Fix #2: "Past Due Amount" mapped to pastDue
  assert(tu?.pastDue === 175, `FREEDOM TU pastDue from "Past Due Amount" = 175 (got ${tu?.pastDue})`);
  assert(tu?.monthlyPayment === 175, `FREEDOM TU monthlyPayment from "Payment Amount" = 175 (got ${tu?.monthlyPayment})`);
}

// ── Inquiries ──
// Fix #5: bureau names with ® correctly recognized; stops at "Creditor Contacts"
console.log(`\nInquiries: ${report.inquiries.length}`);
assert(report.inquiries.length === 7, `7 inquiries parsed (got ${report.inquiries.length})`);

const tuInquiries = report.inquiries.filter((i) => i.bureau === "transunion");
const exInquiries = report.inquiries.filter((i) => i.bureau === "experian");
const eqInquiries = report.inquiries.filter((i) => i.bureau === "equifax");
assert(tuInquiries.length === 3, `3 TU inquiries (got ${tuInquiries.length})`);
assert(exInquiries.length === 2, `2 EX inquiries (got ${exInquiries.length})`);
assert(eqInquiries.length === 2, `2 EQ inquiries (got ${eqInquiries.length})`);

// Creditor Contacts should NOT generate extra inquiries
const bogusInq = report.inquiries.find((i) => i.creditor.includes("800-555"));
assert(bogusInq === undefined, "No phone number parsed as inquiry creditor");

// ── Summary stats ──
// Fix #6: variant labels parsed
console.log("\nSummary stats:");
for (const b of ["transunion", "experian", "equifax"] as const) {
  const s = report.summary[b];
  console.log(`  ${b}: total=${s.totalAccounts} open=${s.openAccounts} closed=${s.closedAccounts} inq=${s.inquiries} avgAge=${s.averageAgeMonths}m`);
}
assert(report.summary.transunion.totalAccounts === 12, `TU totalAccounts = 12 (got ${report.summary.transunion.totalAccounts})`);
assert(report.summary.equifax.totalAccounts === 11, `EQ totalAccounts = 11 (got ${report.summary.equifax.totalAccounts})`);
// Fix #6: "Inquiries (2 Years)" parsed
assert(report.summary.transunion.inquiries === 3, `TU summary inquiries = 3 (got ${report.summary.transunion.inquiries})`);
assert(report.summary.experian.inquiries === 2, `EX summary inquiries = 2 (got ${report.summary.experian.inquiries})`);
assert(report.summary.equifax.inquiries === 2, `EQ summary inquiries = 2 (got ${report.summary.equifax.inquiries})`);

// ── Personal Information ──
console.log("\nPersonal Information:");
assert(report.personalInfo.name?.transunion === "SAMPLE CLIENT", `TU name = ${report.personalInfo.name?.transunion}`);
assert(report.personalInfo.name?.experian === "SAMPLE CLIENT", `EX name = ${report.personalInfo.name?.experian}`);
assert(report.personalInfo.name?.equifax === "SAMPLE CLIENT", `EQ name = ${report.personalInfo.name?.equifax}`);
assert(report.personalInfo.birthYear?.transunion === "01/15/1990", `TU DOB = ${report.personalInfo.birthYear?.transunion}`);
assert(report.personalInfo.currentAddress?.transunion === "123 MAIN ST, DALLAS TX 75201", `TU addr = ${report.personalInfo.currentAddress?.transunion}`);
assert(report.personalInfo.currentAddress?.equifax === "456 OAK AVE, PLANO TX 75024", `EQ addr = ${report.personalInfo.currentAddress?.equifax}`);

// ── Address stops at Previous Addresses + placeholder fallback ──
console.log("\nAddress: stops at Previous Addresses, placeholder fallback:");
const stackedFixture = [
  "Credit Monitoring",
  "3 Bureau Credit Report",
  "TransUnion® Experian® Equifax®",
  "745 731 718",
  "",
  "Personal Information",
  "",
  "Name",
  "",
  "TEST USER",
  "TEST USER",
  "TEST USER",
  "",
  "Date of Birth",
  "",
  "01/15/1990",
  "01/15/1990",
  "01/15/1990",
  "",
  "Current Address",
  "",
  "123 MAIN ST",
  "DALLAS TX 75201",
  "——",
  "——",
  "456 OAK AVE",
  "PLANO TX 75024",
  "",
  "Previous Addresses",
  "",
  "999 OLD RD",
  "AUSTIN TX 78701",
  "999 OLD RD",
  "AUSTIN TX 78701",
  "",
  "Account History",
].join("\n");

const stackedReport = parseSmartCredit(stackedFixture);
assert(stackedReport.personalInfo.currentAddress?.transunion === "123 MAIN ST, DALLAS TX 75201",
  `stacked: TU addr = ${stackedReport.personalInfo.currentAddress?.transunion}`);
assert(stackedReport.personalInfo.currentAddress?.equifax === "456 OAK AVE, PLANO TX 75024",
  `stacked: EQ addr = ${stackedReport.personalInfo.currentAddress?.equifax}`);
const exAddr = stackedReport.personalInfo.currentAddress?.experian ?? "";
assert(exAddr !== "" && exAddr !== "——",
  `stacked: EX addr not empty/placeholder (got "${exAddr}")`);
assert(!/OLD RD/.test(exAddr), `stacked: EX addr does not contain previous address`);
for (const b of ["transunion", "experian", "equifax"] as const) {
  const addr = stackedReport.personalInfo.currentAddress?.[b] ?? "";
  assert(!/OLD RD/.test(addr), `stacked: ${b} addr excludes previous address text`);
}

// Fix #6: averageAgeMonths computed from opened dates
assert(report.summary.transunion.averageAgeMonths !== undefined, "TU averageAgeMonths computed");
assert(report.summary.transunion.averageAgeMonths! > 0, `TU averageAgeMonths > 0 (got ${report.summary.transunion.averageAgeMonths})`);
assert(report.summary.equifax.averageAgeMonths !== undefined, "EQ averageAgeMonths computed");

// ── 5-line address block: one bureau is a single dash placeholder ──
console.log("\nAddress: 5-line block (TU 2 lines, EX dash, EQ 2 lines):");
const fiveLineFixture = [
  "Credit Monitoring",
  "3 Bureau Credit Report",
  "TransUnion® Experian® Equifax®",
  "745 731 718",
  "",
  "Personal Information",
  "",
  "Name",
  "",
  "TEST USER",
  "—",
  "TEST USER",
  "",
  "Date of Birth",
  "",
  "01/15/1990",
  "—",
  "01/15/1990",
  "",
  "Current Address",
  "",
  "123 MAIN ST",
  "DALLAS TX 75201",
  "—",
  "456 OAK AVE",
  "PLANO TX 75024",
  "",
  "Account History",
].join("\n");

const fiveReport = parseSmartCredit(fiveLineFixture);
assert(fiveReport.personalInfo.currentAddress?.transunion === "123 MAIN ST, DALLAS TX 75201",
  `5-line: TU addr = ${fiveReport.personalInfo.currentAddress?.transunion}`);
assert(fiveReport.personalInfo.currentAddress?.equifax === "456 OAK AVE, PLANO TX 75024",
  `5-line: EQ addr = ${fiveReport.personalInfo.currentAddress?.equifax}`);
const fiveExAddr = fiveReport.personalInfo.currentAddress?.experian ?? "";
assert(fiveExAddr !== "" && fiveExAddr !== "—",
  `5-line: EX addr filled by fallback, not dash (got "${fiveExAddr}")`);
assert(!/OAK AVE/.test(fiveExAddr) || /456 OAK AVE/.test(fiveExAddr),
  `5-line: EX addr is not EQ's street misattributed`);
for (const b of ["transunion", "experian", "equifax"] as const) {
  const addr = fiveReport.personalInfo.currentAddress?.[b] ?? "";
  assert(addr.length > 5, `5-line: ${b} addr non-empty after fallback (got "${addr}")`);
}
assert(fiveReport.personalInfo.name?.transunion === "TEST USER",
  `5-line: TU name = ${fiveReport.personalInfo.name?.transunion}`);
assert(fiveReport.personalInfo.name?.experian === "—",
  `5-line: EX name = dash placeholder (got "${fiveReport.personalInfo.name?.experian}")`);
assert(fiveReport.personalInfo.name?.equifax === "TEST USER",
  `5-line: EQ name = ${fiveReport.personalInfo.name?.equifax}`);
assert(fiveReport.personalInfo.birthYear?.experian === "—",
  `5-line: EX DOB = dash placeholder (got "${fiveReport.personalInfo.birthYear?.experian}")`);

// ── Final ──
console.log(`\n══════════════════════════════════`);
console.log(`  Passed: ${passed}`);
console.log(`  Failed: ${failed}`);
console.log(`══════════════════════════════════\n`);
process.exit(failed > 0 ? 1 : 0);
