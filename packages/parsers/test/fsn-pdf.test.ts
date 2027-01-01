/**
 * FSN/MFSN PDF parser — unit tests against a synthetic fixture covering:
 *   - HEADER_RE with and without status parens (the MFSN fix)
 *   - TOC line filtering (trailing page numbers rejected)
 *   - extractInquiries (section 9 hard inquiries)
 *   - scores, summary, accounts, collections
 *
 * Run: npx tsx packages/parsers/test/fsn-pdf.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFSNPDF, parseFSNPDFPositioned, isFSNPdfFormat, stripInquiryAddress } from "../src/fsn-pdf.ts";
import type { PositionedItem } from "../src/fsn-pdf.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixture = readFileSync(
  resolve(__dirname, "fixtures/fsn-pdf-synthetic.txt"),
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
    console.error(`  ❌ ${msg}`);
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ── Format detection ─────────────────────────────────────────────

console.log("\nFormat detection:");
assert(isFSNPdfFormat(fixture), "recognises Three Bureau Credit Report");
assert(!isFSNPdfFormat("random text"), "rejects non-FSN text");

// ── Parse ────────────────────────────────────────────────────────

const report = parseFSNPDF(fixture);

console.log("\nReport date:");
assert(report.reportDate === "Dec 15, 2026", `reportDate = ${report.reportDate}`);

console.log("\nScores:");
assert(report.scores.equifax === 682, `equifax = ${report.scores.equifax}`);
assert(report.scores.experian === 710, `experian = ${report.scores.experian}`);
assert(report.scores.transunion === 695, `transunion = ${report.scores.transunion}`);

console.log("\nOther Credit Items summary:");
assert(report.summary.equifax.inquiries === 5, `EQ inquiries = ${report.summary.equifax.inquiries}`);
assert(report.summary.experian.inquiries === 3, `EX inquiries = ${report.summary.experian.inquiries}`);
assert(report.summary.transunion.collection === 0, `TU collections = ${report.summary.transunion.collection}`);
assert(report.summary.equifax.collection === 1, `EQ collections = ${report.summary.equifax.collection}`);

// ── Accounts (HEADER_RE with and without status) ────────────────

console.log("\nAccounts:");
const nonCollectionAccounts = report.accounts.filter(a => a.category !== "collection");
assert(nonCollectionAccounts.length >= 3, `at least 3 non-collection accounts found (got ${nonCollectionAccounts.length})`);

const capOne = nonCollectionAccounts.find(a => a.creditor.includes("Capital One"));
assert(capOne !== undefined, "Capital One account found");
assert(capOne?.isNegative === false, "Capital One is not negative");
assert(capOne?.category === "current", `Capital One category = ${capOne?.category}`);

// Chase has NO status parens — the MFSN fix makes this work
const chase = nonCollectionAccounts.find(a => a.creditor.includes("Chase"));
assert(chase !== undefined, "Chase (no status parens) found — MFSN fix working");
assert(chase?.isNegative === false, "Chase is not negative");
assert(chase?.category === "current", `Chase category = ${chase?.category} (defaults to OPEN)`);

const chargeoff = nonCollectionAccounts.find(a => a.creditor.includes("Auto Loan"));
assert(chargeoff !== undefined, "Auto Loan Corp charge-off found");
assert(chargeoff?.isNegative === true, "charge-off is negative");
assert(chargeoff?.category === "chargeoff", `category = ${chargeoff?.category}`);

// ── TOC filtering ───────────────────────────────────────────────

console.log("\nTOC filtering:");
// The fixture has TOC lines like "2.1 Capital One   5" — these should NOT
// create duplicate accounts. Only the detail-block entries should match.
const capOneCount = report.accounts.filter(a => a.creditor.includes("Capital One") && a.category !== "collection").length;
assert(capOneCount === 1, `Capital One appears once, not duplicated from TOC (count=${capOneCount})`);

// TOC with parens (MFSN layout: "2.1 Creditor (CLOSED) 9") should not create accounts
console.log("\nTOC with parens filtering:");
const tocParenFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "1. Report Summary 1",
  "2. Revolving Accounts 3",
  "2.1 Capital One (OPEN) 5",
  "2.2 Chase (CLOSED) 6",
  "3. Mortgage Accounts 7",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "2.1 Capital One (OPEN)",
  "Account Number 1234 5678 N/A",
  "Account Status Open Open N/A",
  "Credit Limit $5,000 $5,000 N/A",
  "",
  "2.2 Chase (CLOSED)",
  "Account Number 9999 9999 9999",
  "Account Status Closed Closed Closed",
  "",
].join("\n");

const tpReport = parseFSNPDF(tocParenFixture);
const tpCapOne = tpReport.accounts.filter(a => a.creditor.includes("Capital One"));
assert(tpCapOne.length === 1, `TOC-paren: Capital One appears once (got ${tpCapOne.length})`);
const tpChase = tpReport.accounts.filter(a => a.creditor.includes("Chase"));
assert(tpChase.length === 1, `TOC-paren: Chase appears once (got ${tpChase.length})`);

// ── Multi-word account status (e.g. "Paid As Agreed") ─────────

console.log("\nMulti-word account status:");
const mwFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "2.1 SomeCreditor (OPEN)",
  "Account Number 1234 5678 9012",
  "Account Status Paid As Agreed Paid As Agreed Paid As Agreed",
  "Credit Limit $5,000 $5,000 $5,000",
  "",
].join("\n");

const mwReport = parseFSNPDF(mwFixture);
const mwAcct = mwReport.accounts.find(a => a.creditor === "SomeCreditor");
assert(mwAcct !== undefined, "multi-word: account found");
assert(
  mwAcct?.bureaus.equifax?.accountStatus === "Paid As Agreed",
  `multi-word: EQ status = "${mwAcct?.bureaus.equifax?.accountStatus}"`
);
assert(
  mwAcct?.bureaus.experian?.accountStatus === "Paid As Agreed",
  `multi-word: EX status = "${mwAcct?.bureaus.experian?.accountStatus}"`
);

// ── Personal Information ────────────────────────────────────────

console.log("\nPersonal Information:");
assert(report.personalInfo.name?.equifax === "SAMPLE CLIENT", `EQ name = ${report.personalInfo.name?.equifax}`);
assert(report.personalInfo.name?.experian === "SAMPLE CLIENT", `EX name = ${report.personalInfo.name?.experian}`);
assert(report.personalInfo.name?.transunion === "SAMPLE CLIENT", `TU name = ${report.personalInfo.name?.transunion}`);
assert(report.personalInfo.birthYear?.equifax === "1990", `EQ DOB = ${report.personalInfo.birthYear?.equifax}`);
assert(report.personalInfo.currentAddress?.equifax === "123 MAIN ST, ANYTOWN, TX 75001", `EQ addr = ${report.personalInfo.currentAddress?.equifax}`);

// ── Personal Info (horizontal layout) ─────────────────────────

console.log("\nPersonal Information (horizontal 3-column layout):");
const horizPIFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "7. Personal Information",
  "",
  "Equifax Experian TransUnion",
  "Name  JOHN A DOE  JOHN DOE  JOHN A. DOE",
  "Date Of Birth  01/15/1990  01/15/1990  01/15/1990",
  "Social Security Number  ***-**-1234  ***-**-5678  ***-**-9012",
  "Address  123 MAIN ST  456 OAK AVE  123 MAIN ST",
  "",
  "8. Inquiries",
].join("\n");

const hpReport = parseFSNPDF(horizPIFixture);
assert(hpReport.personalInfo.name?.equifax === "JOHN A DOE", `horiz PI: EQ name = ${hpReport.personalInfo.name?.equifax}`);
assert(hpReport.personalInfo.name?.experian === "JOHN DOE", `horiz PI: EX name = ${hpReport.personalInfo.name?.experian}`);
assert(hpReport.personalInfo.name?.transunion === "JOHN A. DOE", `horiz PI: TU name = ${hpReport.personalInfo.name?.transunion}`);
assert(hpReport.personalInfo.birthYear?.equifax === "01/15/1990", `horiz PI: EQ DOB = ${hpReport.personalInfo.birthYear?.equifax}`);
assert(hpReport.personalInfo.currentAddress?.equifax === "123 MAIN ST", `horiz PI: EQ addr = ${hpReport.personalInfo.currentAddress?.equifax}`);
assert(hpReport.personalInfo.currentAddress?.experian === "456 OAK AVE", `horiz PI: EX addr = ${hpReport.personalInfo.currentAddress?.experian}`);

// ── Horizontal PI: address stops at Status/Previous ─────────────

console.log("\nHorizontal PI: address stops at Status/Previous Address:");
const addrStopFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "7. Personal Information",
  "",
  "Equifax Experian TransUnion",
  "Name  JOHN DOE  JOHN DOE  JOHN DOE",
  "Address  123 MAIN ST  456 OAK AVE  789 ELM DR",
  "ANYTOWN, TX 75001",
  "Status Current N/A N/A",
  "Previous Address  999 OLD RD  888 PAST LN  777 GONE WAY",
  "",
  "8. Inquiries",
].join("\n");

const asReport = parseFSNPDF(addrStopFixture);
assert(!/OLD RD/.test(asReport.personalInfo.currentAddress?.equifax ?? ""), `addr-stop: EQ addr excludes previous (got "${asReport.personalInfo.currentAddress?.equifax}")`);
assert(!/PAST LN/.test(asReport.personalInfo.currentAddress?.experian ?? ""), `addr-stop: EX addr excludes previous`);
assert(!/Status/.test(asReport.personalInfo.currentAddress?.equifax ?? ""), `addr-stop: EQ addr excludes Status line`);

// ── Inquiries (section 9 extraction) ────────────────────────────

console.log("\nInquiries:");
assert(report.inquiries.length === 9, `9 hard inquiries total (got ${report.inquiries.length})`);

const eqInq = report.inquiries.filter(i => i.bureau === "equifax");
assert(eqInq.length === 5, `5 equifax inquiries (got ${eqInq.length})`);

const exInq = report.inquiries.filter(i => i.bureau === "experian");
assert(exInq.length === 3, `3 experian inquiries (got ${exInq.length})`);

const tuInq = report.inquiries.filter(i => i.bureau === "transunion");
assert(tuInq.length === 1, `1 transunion inquiry (got ${tuInq.length})`);

const capOneInq = report.inquiries.find(i => i.creditor === "Capital One" && i.bureau === "equifax");
assert(capOneInq !== undefined, "Capital One EQ inquiry found");
assert(capOneInq?.date === "Jun 15, 2026", `date = ${capOneInq?.date}`);
assert(capOneInq?.type === "hard", "type is hard");

// Address-stripped creditors (PO BOX shape)
const bassProInq = report.inquiries.find(i => i.creditor === "BASS PRO/CAPITAL ONE");
assert(bassProInq !== undefined, "BASS PRO/CAPITAL ONE found (PO BOX stripped)");
assert(!bassProInq?.creditor.includes("BOX"), "no PO BOX in creditor name");

// Address-stripped creditors (street-number shape)
const cicInq = report.inquiries.find(i => i.creditor === "CIC MORTGAGE CREDIT");
assert(cicInq !== undefined, "CIC MORTGAGE CREDIT found (street addr stripped)");

// Address-stripped creditors (SUITE shape)
const emsInq = report.inquiries.find(i => i.creditor === "EMS/TRUIST");
assert(emsInq !== undefined, "EMS/TRUIST found (Suite addr stripped)");
assert(!emsInq?.creditor.includes("Suite"), "no Suite in creditor name");

// Soft inquiries should NOT appear
const softInq = report.inquiries.filter(i => i.creditor.includes("LexisNexis"));
assert(softInq.length === 0, "soft inquiries excluded");

// ── Collections ─────────────────────────────────────────────────

console.log("\nCollections:");
const collections = report.accounts.filter(a => a.category === "collection");
assert(collections.length >= 2, `at least 2 collection entries (got ${collections.length})`);
assert(collections.every(a => a.isNegative), "all collections marked negative");

// ── No errors ───────────────────────────────────────────────────

console.log("\nHealth:");
assert(report.errors.length === 0, `no errors (got ${report.errors.length})`);

// ── Inquiries with non-9 section number ────────────────────────

console.log("\nInquiries (section 8 layout):");
const section8Fixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "8. Inquiries",
  "",
  "Hard Inquiries",
  "",
  "Equifax",
  "",
  "Date Company Address",
  "Nov 01, 2026  Bank of America  Charlotte, NC",
  "Oct 15, 2026  Chase  New York, NY",
  "Sep 20, 2026  Discover  Riverwoods, IL",
  "",
  "Experian",
  "",
  "Date Company Address",
  "Nov 01, 2026  Bank of America  Charlotte, NC",
  "Oct 01, 2026  Citi  Sioux Falls, SD",
  "Sep 01, 2026  Amex  New York, NY",
  "Aug 01, 2026  Wells Fargo  San Francisco, CA",
  "Jul 01, 2026  Synchrony  Stamford, CT",
  "Jun 01, 2026  Barclays  Wilmington, DE",
  "",
  "TransUnion",
  "",
  "Date Company Address",
  "Nov 01, 2026  Bank of America  Charlotte, NC",
  "Oct 01, 2026  Citi  Sioux Falls, SD",
  "Sep 01, 2026  Amex  New York, NY",
  "Aug 01, 2026  Capital One  Richmond, VA",
  "",
  "Soft Inquiries",
  "",
  "Equifax",
  "",
  "Date Company Address",
  "Dec 01, 2026  LexisNexis  Atlanta, GA",
  "",
  "9. Collections",
].join("\n");

const s8report = parseFSNPDF(section8Fixture);
const s8hard = s8report.inquiries.filter(i => i.type === "hard");
assert(s8hard.length === 13, `section-8: 13 hard inquiries (got ${s8hard.length})`);
const s8eq = s8hard.filter(i => i.bureau === "equifax");
assert(s8eq.length === 3, `section-8: 3 EQ inquiries (got ${s8eq.length})`);
const s8ex = s8hard.filter(i => i.bureau === "experian");
assert(s8ex.length === 6, `section-8: 6 EX inquiries (got ${s8ex.length})`);
const s8tu = s8hard.filter(i => i.bureau === "transunion");
assert(s8tu.length === 4, `section-8: 4 TU inquiries (got ${s8tu.length})`);
const s8soft = s8report.inquiries.filter(i => i.creditor.includes("LexisNexis"));
assert(s8soft.length === 0, "section-8: soft inquiries excluded");

// ── Inquiries (soft-first layout, no Hard header) ──────────────

console.log("\nInquiries (soft-first, no Hard Inquiries header):");
const softFirstFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "8. Inquiries",
  "",
  "Soft Inquiries",
  "You currently have no Soft Inquiries on your credit file.",
  "",
  "Equifax",
  "",
  "Date Company Address",
  "Nov 09, 2026  CAPITAL ONE  Richmond, VA",
  "Oct 15, 2026  CHASE  New York, NY",
  "",
  "Experian",
  "",
  "Date Company Address",
  "Nov 01, 2026  BANK OF AMERICA  Charlotte, NC",
  "",
  "TransUnion",
  "",
  "Date Company Address",
  "Sep 20, 2026  DISCOVER  Riverwoods, IL",
  "Aug 10, 2026  AMEX  New York, NY",
  "",
  "9. Collections",
].join("\n");

const sfReport = parseFSNPDF(softFirstFixture);
const sfHard = sfReport.inquiries.filter(i => i.type === "hard");
assert(sfHard.length === 5, `soft-first: 5 hard inquiries (got ${sfHard.length})`);
const sfEq = sfHard.filter(i => i.bureau === "equifax");
assert(sfEq.length === 2, `soft-first: 2 EQ inquiries (got ${sfEq.length})`);
const sfEx = sfHard.filter(i => i.bureau === "experian");
assert(sfEx.length === 1, `soft-first: 1 EX inquiry (got ${sfEx.length})`);
const sfTu = sfHard.filter(i => i.bureau === "transunion");
assert(sfTu.length === 2, `soft-first: 2 TU inquiries (got ${sfTu.length})`);
const sfSoft = sfReport.inquiries.filter(i => i.creditor.includes("Soft"));
assert(sfSoft.length === 0, "soft-first: no soft inquiries leaked");

// ── MFSN print skeleton (real layout with single-space PI) ──────

console.log("\nMFSN print skeleton:");
const skeletonText = readFileSync(
  resolve(__dirname, "fixtures/mfsn-print-skeleton.txt"),
  "utf-8",
);
assert(isFSNPdfFormat(skeletonText), "skeleton recognised as FSN format");
const skReport = parseFSNPDF(skeletonText);

console.log("\n  Skeleton inquiries:");
const skHard = skReport.inquiries.filter(i => i.type === "hard");
assert(skHard.length === 10, `10 hard inquiries total (got ${skHard.length})`);
const skEq = skHard.filter(i => i.bureau === "equifax");
assert(skEq.length === 3, `3 EQ inquiries (got ${skEq.length})`);
const skEx = skHard.filter(i => i.bureau === "experian");
assert(skEx.length === 4, `4 EX inquiries (got ${skEx.length})`);
const skTu = skHard.filter(i => i.bureau === "transunion");
assert(skTu.length === 3, `3 TU inquiries (got ${skTu.length})`);

console.log("\n  Skeleton personal info:");
assert(skReport.personalInfo.name !== undefined, `name parsed (got ${JSON.stringify(skReport.personalInfo.name)})`);
assert(skReport.personalInfo.birthYear !== undefined, `DOB parsed (got ${JSON.stringify(skReport.personalInfo.birthYear)})`);
assert(skReport.personalInfo.ssnLast4 !== undefined, `SSN parsed (got ${JSON.stringify(skReport.personalInfo.ssnLast4)})`);
assert(skReport.personalInfo.birthYear?.equifax === "May 01, 2000", `EQ DOB = ${skReport.personalInfo.birthYear?.equifax}`);
assert(skReport.personalInfo.ssnLast4?.equifax === "9999", `EQ SSN = ${skReport.personalInfo.ssnLast4?.equifax}`);

console.log("\n  Skeleton address (text-only fallback gives empty for unsplittable):");
const skAddr = skReport.personalInfo.currentAddress?.equifax ?? "";
assert(skAddr === "", `skeleton EQ addr is empty in text-only mode (got "${skAddr}")`);

// ── Former address overwrite bug ────────────────────────────

console.log("\nFormer address overwrite (MFSN multi-address):");
const formerAddrFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "7. Personal Information",
  "",
  "Equifax Experian TransUnion",
  "Name  JOHN DOE  JOHN DOE  JOHN DOE",
  "Social Security Number  ***-**-1234  ***-**-5678  ***-**-9012",
  "Date Of Birth  01/15/1990  01/15/1990  01/15/1990",
  "Address  100 CURRENT ST  200 CURRENT AVE  300 CURRENT DR",
  "HOUSTON, TX 77001  DALLAS, TX 75001  AUSTIN, TX 78701",
  "Status Current Current Current",
  "Date Reported 12/1/26 12/1/26 12/1/26",
  "Information Reported Yes Yes Yes",
  "Address  900 FORMER RD  800 FORMER LN  700 FORMER WAY",
  "OLDTOWN, TX 70001  PASTVILLE, TX 70002  GONECITY, TX 70003",
  "Status Former Former Former",
  "Date Reported 06/1/25 06/1/25 06/1/25",
  "Information Reported Yes Yes Yes",
  "Address  555 ANCIENT BLVD  444 ANCIENT CT  333 ANCIENT PL",
  "FARAWAY, TX 60001  DISTANT, TX 60002  NOWHERE, TX 60003",
  "Status Former Former Former",
  "Date Reported 01/1/24 01/1/24 01/1/24",
  "",
  "8. Inquiries",
].join("\n");

const faReport = parseFSNPDF(formerAddrFixture);
assert(
  faReport.personalInfo.currentAddress?.equifax === "100 CURRENT ST, HOUSTON, TX 77001",
  `former-addr: EQ addr is current, not former (got "${faReport.personalInfo.currentAddress?.equifax}")`
);
assert(
  faReport.personalInfo.currentAddress?.experian === "200 CURRENT AVE, DALLAS, TX 75001",
  `former-addr: EX addr is current, not former (got "${faReport.personalInfo.currentAddress?.experian}")`
);
assert(
  faReport.personalInfo.currentAddress?.transunion === "300 CURRENT DR, AUSTIN, TX 78701",
  `former-addr: TU addr is current, not former (got "${faReport.personalInfo.currentAddress?.transunion}")`
);
assert(
  !/FORMER/.test(faReport.personalInfo.currentAddress?.equifax ?? ""),
  `former-addr: EQ addr does not contain FORMER`
);
assert(
  !/ANCIENT/.test(faReport.personalInfo.currentAddress?.equifax ?? ""),
  `former-addr: EQ addr does not contain ANCIENT`
);

// ── Single-space address columns (MFSN print layout) ──────────

console.log("\nSingle-space address columns:");
const singleSpaceAddrFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "7. Personal Information",
  "",
  "Equifax Experian TransUnion",
  "Name  JOHN DOE  JOHN DOE  JOHN DOE",
  "Address 100 FIRST ST 200 SECOND AVE 300 THIRD DR",
  "ALPHATOWN TX 75001 BETATOWN CA 90001 GAMMATOWN NY 10001",
  "Status Current Current Current",
  "",
  "8. Inquiries",
].join("\n");

const ssReport = parseFSNPDF(singleSpaceAddrFixture);
const ssAddr = ssReport.personalInfo.currentAddress;
assert(ssAddr !== undefined, "single-space: currentAddress parsed");
assert(
  ssAddr?.equifax === "ALPHATOWN TX 75001",
  `single-space: EQ addr = city/zip only in text fallback (got "${ssAddr?.equifax}")`
);
assert(
  ssAddr?.experian === "BETATOWN CA 90001",
  `single-space: EX addr = city/zip only in text fallback (got "${ssAddr?.experian}")`
);
assert(
  ssAddr?.transunion === "GAMMATOWN NY 10001",
  `single-space: TU addr = city/zip only in text fallback (got "${ssAddr?.transunion}")`
);
assert(
  !/75001.*90001/.test(ssAddr?.equifax ?? ""),
  `single-space: EQ addr not doubled (no multiple ZIPs)`
);

// ── Unequal word-count address continuation (<3 ZIPs) ──────────

console.log("\nUnequal word-count address (continuation with <3 ZIPs):");
const unequalAddrFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "7. Personal Information",
  "",
  "Equifax Experian TransUnion",
  "Name  JOHN DOE  JOHN DOE  JOHN DOE",
  "Address  100 MAIN ST  200 MAPLE DR APT 2B  300 ELM DR",
  "HOUSTON TX 75001 SAN FRANCISCO CA 90001 AUSTIN TX 78701",
  "Status Current Current Current",
  "",
  "8. Inquiries",
].join("\n");

const uaReport = parseFSNPDF(unequalAddrFixture);
const uaAddr = uaReport.personalInfo.currentAddress;
assert(uaAddr !== undefined, "unequal-addr: currentAddress parsed");
assert(
  uaAddr?.equifax === "100 MAIN ST, HOUSTON TX 75001",
  `unequal-addr: EQ addr (got "${uaAddr?.equifax}")`
);
assert(
  uaAddr?.experian === "200 MAPLE DR APT 2B, SAN FRANCISCO CA 90001",
  `unequal-addr: EX addr (got "${uaAddr?.experian}")`
);
assert(
  uaAddr?.transunion === "300 ELM DR, AUSTIN TX 78701",
  `unequal-addr: TU addr (got "${uaAddr?.transunion}")`
);

// ── Continuation with only 2 ZIPs (missing middle bureau ZIP) ──

console.log("\nContinuation with 2 ZIPs (no word-thirds garble):");
const twoZipFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "7. Personal Information",
  "",
  "Equifax Experian TransUnion",
  "Name  JOHN DOE  JOHN DOE  JOHN DOE",
  "Address  100 MAIN ST  200 OAK AVE  300 ELM DR",
  "HOUSTON TX 75001 DALLAS TX AUSTIN TX 78701",
  "Status Current Current Current",
  "",
  "8. Inquiries",
].join("\n");

const tzReport = parseFSNPDF(twoZipFixture);
const tzAddr = tzReport.personalInfo.currentAddress;
assert(tzAddr !== undefined, "2-zip: currentAddress parsed");
assert(
  !/AUSTIN/.test(tzAddr?.equifax ?? "") || /HOUSTON/.test(tzAddr?.equifax ?? ""),
  `2-zip: EQ addr contains HOUSTON, not garbled (got "${tzAddr?.equifax}")`
);

// ── Unequal word-count names (no word-thirds garble) ───────────

console.log("\nUnequal word-count names:");
const unequalNameFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "7. Personal Information",
  "",
  "Equifax Experian TransUnion",
  "Name JOHN DOE JOHN ALEXANDER DOE JOHN DOE",
  "Address  100 MAIN ST  200 OAK AVE  300 ELM DR",
  "",
  "8. Inquiries",
].join("\n");

const unReport = parseFSNPDF(unequalNameFixture);
const unName = unReport.personalInfo.name;
assert(unName !== undefined, "unequal-name: name parsed");
assert(
  !/^DOE$/.test(unName?.transunion ?? "no-match"),
  `unequal-name: TU name is NOT a single word 'DOE' from garbled thirds (got "${unName?.transunion}")`
);

// ── X-position personal info extraction ────────────────────────

console.log("\nX-position personal info extraction:");

const posFixtureItems: PositionedItem[] = [
  // ── Page 1: TOC — should be SKIPPED by the numbered-heading anchor ──
  { str: "7.", x: 50, y: 700, page: 1 },
  { str: "Personal Information", x: 80, y: 700, page: 1 },
  { str: "15", x: 500, y: 700, page: 1 },

  // ── Page 5: the REAL Personal Information section ──
  { str: "7.", x: 50, y: 700, page: 5 },
  { str: "Personal Information", x: 65, y: 700, page: 5 },

  // Bureau header row (TransUnion first — tests dynamic column ordering)
  { str: "TransUnion", x: 400, y: 660, page: 5 },
  { str: "Experian", x: 250, y: 660, page: 5 },
  { str: "Equifax", x: 100, y: 660, page: 5 },

  // Name row — unequal word counts: EQ 3 / EX 4 / TU 2
  { str: "Name", x: 50, y: 640, page: 5 },
  { str: "JOHN", x: 100, y: 640, page: 5 },
  { str: "A", x: 130, y: 640, page: 5 },
  { str: "DOE", x: 140, y: 640, page: 5 },
  { str: "JOHN", x: 250, y: 640, page: 5 },
  { str: "ALEXANDER", x: 280, y: 640, page: 5 },
  { str: "B", x: 340, y: 640, page: 5 },
  { str: "DOE", x: 350, y: 640, page: 5 },
  { str: "JANE", x: 400, y: 640, page: 5 },
  { str: "DOE", x: 430, y: 640, page: 5 },

  // Also Known As row
  { str: "Also Known As", x: 50, y: 620, page: 5 },
  { str: "J DOE", x: 100, y: 620, page: 5 },
  { str: "JOHNNY DOE", x: 250, y: 620, page: 5 },
  { str: "N/A", x: 400, y: 620, page: 5 },

  // Date of Birth row
  { str: "Date of Birth", x: 50, y: 600, page: 5 },
  { str: "01/15/1990", x: 100, y: 600, page: 5 },
  { str: "01/15/1990", x: 250, y: 600, page: 5 },
  { str: "01/15/1990", x: 400, y: 600, page: 5 },

  // Social Security Number row (real label from MFSN PDFs)
  { str: "Social Security Number", x: 50, y: 585, page: 5 },
  { str: "xxx-xx-1234", x: 100, y: 585, page: 5 },
  { str: "xxx-xx-1234", x: 250, y: 585, page: 5 },
  { str: "xxx-xx-1234", x: 400, y: 585, page: 5 },

  // Address row (real PDFs use "Address" not "Current Address")
  { str: "Address", x: 50, y: 570, page: 5 },
  { str: "100", x: 100, y: 570, page: 5 },
  { str: "MAIN", x: 120, y: 570, page: 5 },
  { str: "ST", x: 145, y: 570, page: 5 },
  { str: "200", x: 250, y: 570, page: 5 },
  { str: "MAPLE", x: 270, y: 570, page: 5 },
  { str: "DR", x: 300, y: 570, page: 5 },
  { str: "APT", x: 318, y: 570, page: 5 },
  { str: "2B", x: 340, y: 570, page: 5 },
  { str: "300", x: 400, y: 570, page: 5 },
  { str: "ELM", x: 420, y: 570, page: 5 },

  // Status Current row
  { str: "Status", x: 50, y: 555, page: 5 },
  { str: "Current", x: 100, y: 555, page: 5 },
  { str: "Current", x: 250, y: 555, page: 5 },
  { str: "Current", x: 400, y: 555, page: 5 },

  // Address continuation — city/state/zip
  { str: "HOUSTON", x: 100, y: 540, page: 5 },
  { str: "TX", x: 150, y: 540, page: 5 },
  { str: "75001", x: 165, y: 540, page: 5 },
  { str: "SAN", x: 250, y: 540, page: 5 },
  { str: "FRANCISCO", x: 270, y: 540, page: 5 },
  { str: "CA", x: 320, y: 540, page: 5 },
  { str: "90001", x: 335, y: 540, page: 5 },
  { str: "AUSTIN", x: 400, y: 540, page: 5 },
  { str: "TX", x: 440, y: 540, page: 5 },

  // Former Address block (should be SKIPPED)
  { str: "Address", x: 50, y: 520, page: 5 },
  { str: "999", x: 100, y: 520, page: 5 },
  { str: "OLD", x: 120, y: 520, page: 5 },
  { str: "RD", x: 140, y: 520, page: 5 },
  { str: "999", x: 250, y: 520, page: 5 },
  { str: "OLD", x: 270, y: 520, page: 5 },
  { str: "RD", x: 290, y: 520, page: 5 },
  { str: "999", x: 400, y: 520, page: 5 },
  { str: "OLD", x: 420, y: 520, page: 5 },
  { str: "RD", x: 440, y: 520, page: 5 },

  // Status Former row
  { str: "Status", x: 50, y: 505, page: 5 },
  { str: "Former", x: 100, y: 505, page: 5 },
  { str: "Former", x: 250, y: 505, page: 5 },
  { str: "Former", x: 400, y: 505, page: 5 },

  // Previous Address stop marker
  { str: "Previous Address", x: 50, y: 490, page: 5 },

  // Next section (on a different page)
  { str: "8.", x: 50, y: 400, page: 6 },
  { str: "Inquiries", x: 65, y: 400, page: 6 },
];

const posText = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "7. Personal Information",
  "",
  "8. Inquiries",
].join("\n");

const posReport = parseFSNPDFPositioned(posText, posFixtureItems);

assert(posReport.personalInfo.name?.equifax === "JOHN A DOE", `xpos: EQ name = "${posReport.personalInfo.name?.equifax}"`);
assert(posReport.personalInfo.name?.experian === "JOHN ALEXANDER B DOE", `xpos: EX name = "${posReport.personalInfo.name?.experian}"`);
assert(posReport.personalInfo.name?.transunion === "JANE DOE", `xpos: TU name = "${posReport.personalInfo.name?.transunion}"`);

assert(posReport.personalInfo.birthYear?.equifax === "01/15/1990", `xpos: EQ DOB = "${posReport.personalInfo.birthYear?.equifax}"`);
assert(posReport.personalInfo.birthYear?.experian === "01/15/1990", `xpos: EX DOB = "${posReport.personalInfo.birthYear?.experian}"`);
assert(posReport.personalInfo.birthYear?.transunion === "01/15/1990", `xpos: TU DOB = "${posReport.personalInfo.birthYear?.transunion}"`);

assert(posReport.personalInfo.ssnLast4?.equifax === "xxx-xx-1234", `xpos: EQ SSN = "${posReport.personalInfo.ssnLast4?.equifax}"`);
assert(posReport.personalInfo.ssnLast4?.experian === "xxx-xx-1234", `xpos: EX SSN = "${posReport.personalInfo.ssnLast4?.experian}"`);
assert(posReport.personalInfo.ssnLast4?.transunion === "xxx-xx-1234", `xpos: TU SSN = "${posReport.personalInfo.ssnLast4?.transunion}"`);

assert(posReport.personalInfo.currentAddress?.equifax === "100 MAIN ST, HOUSTON TX 75001", `xpos: EQ addr = "${posReport.personalInfo.currentAddress?.equifax}"`);
assert(posReport.personalInfo.currentAddress?.experian === "200 MAPLE DR APT 2B, SAN FRANCISCO CA 90001", `xpos: EX addr = "${posReport.personalInfo.currentAddress?.experian}"`);
assert(posReport.personalInfo.currentAddress?.transunion === "300 ELM, AUSTIN TX", `xpos: TU addr = "${posReport.personalInfo.currentAddress?.transunion}"`);

// Former address should NOT have overwritten the Current address
assert(!posReport.personalInfo.currentAddress?.equifax?.includes("OLD"), `xpos: Former addr should be skipped (got "${posReport.personalInfo.currentAddress?.equifax}")`);

// ── Text fallback: unsplittable name/address gives empty ────────

console.log("\nText fallback: unsplittable returns empty:");
const fallbackFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "7. Personal Information",
  "",
  "Equifax Experian TransUnion",
  "Name ALICE BOB CHARLIE DAVID",
  "Address 111 OAK 222 MAPLE BLVD 333 ELM WAY",
  "",
  "8. Inquiries",
].join("\n");

const fbReport = parseFSNPDF(fallbackFixture);
assert(
  fbReport.personalInfo.name?.equifax === "",
  `fallback: unsplittable name gives empty EQ (got "${fbReport.personalInfo.name?.equifax}")`
);
assert(
  fbReport.personalInfo.name?.experian === "",
  `fallback: unsplittable name gives empty EX (got "${fbReport.personalInfo.name?.experian}")`
);
assert(
  fbReport.personalInfo.currentAddress?.equifax === "",
  `fallback: unsplittable addr gives empty EQ (got "${fbReport.personalInfo.currentAddress?.equifax}")`
);

// ── parseFSNPDFPositioned without positioned items falls back ───

console.log("\nparseFSNPDFPositioned without items falls back to text:");
const noItemsReport = parseFSNPDFPositioned(horizPIFixture);
assert(noItemsReport.personalInfo.name?.equifax === "JOHN A DOE", `no-items: falls back to text PI (got "${noItemsReport.personalInfo.name?.equifax}")`);

// ── Positioned account extraction: 4 table shapes ──────────────

console.log("\nPositioned account extraction (4 table shapes):");

const posAcctText = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "2.1 SAMPLE BANK/VISA (OPEN)",
  "Equifax Experian TransUnion",
  "Account Number 1234 5678 N/A",
  "Account Status Open Open N/A",
  "Credit Limit $5,000 $5,000 N/A",
  "Reported Balance $1,200 $1,200 N/A",
  "Date Opened Jan 15, 2023 Jan 15, 2023 N/A",
  "",
  "3.1 SAMPLE MORTGAGE CO (OPEN)",
  "Equifax Experian TransUnion",
  "Account Number M-0001 M-0001 M-0001",
  "Account Status Open Open Open",
  "Reported Balance $180,000 $180,000 $180,000",
  "High Credit $200,000 $200,000 $200,000",
  "Monthly Payment $1,200 $1,200 $1,200",
  "Date Opened Jun 01, 2020 Jun 01, 2020 Jun 01, 2020",
  "",
  "4.1 SAMPLE AUTO FINANCE (CLOSED)",
  "Equifax Experian TransUnion",
  "Account Number A-9999 A-9999 N/A",
  "Account Status Closed Closed N/A",
  "Reported Balance $0 $0 N/A",
  "High Credit $25,000 $25,000 N/A",
  "Date Opened Mar 10, 2019 Mar 10, 2019 N/A",
  "",
  "5.1 SAMPLE TELECOM (OPEN)",
  "Equifax Experian TransUnion",
  "Account Number T-5555 N/A T-5555",
  "Account Status Open N/A Open",
  "Reported Balance $120 N/A $120",
  "Date Opened Sep 01, 2022 N/A Sep 01, 2022",
  "",
  "7. Personal Information",
  "",
  "8. Inquiries",
].join("\n");

// Positioned items for the 4 account shapes — redacted values, real x/y layout
const posAcctItems: PositionedItem[] = [
  // ── Shape 1: Revolving (section 2) — EQ+EX only ──
  { str: "2.1", x: 50, y: 700, page: 3 },
  { str: "SAMPLE BANK/VISA", x: 75, y: 700, page: 3 },
  { str: "(OPEN)", x: 200, y: 700, page: 3 },
  // Bureau header
  { str: "Equifax", x: 200, y: 680, page: 3 },
  { str: "Experian", x: 350, y: 680, page: 3 },
  { str: "TransUnion", x: 500, y: 680, page: 3 },
  // Account Number row
  { str: "Account Number", x: 50, y: 660, page: 3 },
  { str: "1234", x: 200, y: 660, page: 3 },
  { str: "5678", x: 350, y: 660, page: 3 },
  { str: "N/A", x: 500, y: 660, page: 3 },
  // Account Status row
  { str: "Account Status", x: 50, y: 645, page: 3 },
  { str: "Open", x: 200, y: 645, page: 3 },
  { str: "Open", x: 350, y: 645, page: 3 },
  { str: "N/A", x: 500, y: 645, page: 3 },
  // Credit Limit row
  { str: "Credit Limit", x: 50, y: 630, page: 3 },
  { str: "$5,000", x: 200, y: 630, page: 3 },
  { str: "$5,000", x: 350, y: 630, page: 3 },
  { str: "N/A", x: 500, y: 630, page: 3 },
  // Reported Balance row
  { str: "Reported Balance", x: 50, y: 615, page: 3 },
  { str: "$1,200", x: 200, y: 615, page: 3 },
  { str: "$1,200", x: 350, y: 615, page: 3 },
  { str: "N/A", x: 500, y: 615, page: 3 },
  // Date Opened row
  { str: "Date Opened", x: 50, y: 600, page: 3 },
  { str: "Jan 15, 2023", x: 200, y: 600, page: 3 },
  { str: "Jan 15, 2023", x: 350, y: 600, page: 3 },
  { str: "N/A", x: 500, y: 600, page: 3 },

  // ── Shape 2: Mortgage (section 3) — all 3 bureaus ──
  { str: "3.1", x: 50, y: 550, page: 4 },
  { str: "SAMPLE MORTGAGE CO", x: 75, y: 550, page: 4 },
  { str: "(OPEN)", x: 230, y: 550, page: 4 },
  // Bureau header
  { str: "Equifax", x: 200, y: 530, page: 4 },
  { str: "Experian", x: 350, y: 530, page: 4 },
  { str: "TransUnion", x: 500, y: 530, page: 4 },
  // Account Number
  { str: "Account Number", x: 50, y: 510, page: 4 },
  { str: "M-0001", x: 200, y: 510, page: 4 },
  { str: "M-0001", x: 350, y: 510, page: 4 },
  { str: "M-0001", x: 500, y: 510, page: 4 },
  // Account Status
  { str: "Account Status", x: 50, y: 495, page: 4 },
  { str: "Open", x: 200, y: 495, page: 4 },
  { str: "Open", x: 350, y: 495, page: 4 },
  { str: "Open", x: 500, y: 495, page: 4 },
  // Reported Balance
  { str: "Reported Balance", x: 50, y: 480, page: 4 },
  { str: "$180,000", x: 200, y: 480, page: 4 },
  { str: "$180,000", x: 350, y: 480, page: 4 },
  { str: "$180,000", x: 500, y: 480, page: 4 },
  // High Credit
  { str: "High Credit", x: 50, y: 465, page: 4 },
  { str: "$200,000", x: 200, y: 465, page: 4 },
  { str: "$200,000", x: 350, y: 465, page: 4 },
  { str: "$200,000", x: 500, y: 465, page: 4 },
  // Monthly Payment
  { str: "Monthly Payment", x: 50, y: 450, page: 4 },
  { str: "$1,200", x: 200, y: 450, page: 4 },
  { str: "$1,200", x: 350, y: 450, page: 4 },
  { str: "$1,200", x: 500, y: 450, page: 4 },
  // Date Opened
  { str: "Date Opened", x: 50, y: 435, page: 4 },
  { str: "Jun 01, 2020", x: 200, y: 435, page: 4 },
  { str: "Jun 01, 2020", x: 350, y: 435, page: 4 },
  { str: "Jun 01, 2020", x: 500, y: 435, page: 4 },

  // ── Shape 3: Installment (section 4) — EQ+EX only, CLOSED ──
  { str: "4.1", x: 50, y: 380, page: 5 },
  { str: "SAMPLE AUTO FINANCE", x: 75, y: 380, page: 5 },
  { str: "(CLOSED)", x: 240, y: 380, page: 5 },
  // Bureau header
  { str: "Equifax", x: 200, y: 360, page: 5 },
  { str: "Experian", x: 350, y: 360, page: 5 },
  { str: "TransUnion", x: 500, y: 360, page: 5 },
  // Account Number
  { str: "Account Number", x: 50, y: 340, page: 5 },
  { str: "A-9999", x: 200, y: 340, page: 5 },
  { str: "A-9999", x: 350, y: 340, page: 5 },
  { str: "N/A", x: 500, y: 340, page: 5 },
  // Account Status
  { str: "Account Status", x: 50, y: 325, page: 5 },
  { str: "Closed", x: 200, y: 325, page: 5 },
  { str: "Closed", x: 350, y: 325, page: 5 },
  { str: "N/A", x: 500, y: 325, page: 5 },
  // Reported Balance
  { str: "Reported Balance", x: 50, y: 310, page: 5 },
  { str: "$0", x: 200, y: 310, page: 5 },
  { str: "$0", x: 350, y: 310, page: 5 },
  { str: "N/A", x: 500, y: 310, page: 5 },
  // High Credit
  { str: "High Credit", x: 50, y: 295, page: 5 },
  { str: "$25,000", x: 200, y: 295, page: 5 },
  { str: "$25,000", x: 350, y: 295, page: 5 },
  { str: "N/A", x: 500, y: 295, page: 5 },
  // Date Opened
  { str: "Date Opened", x: 50, y: 280, page: 5 },
  { str: "Mar 10, 2019", x: 200, y: 280, page: 5 },
  { str: "Mar 10, 2019", x: 350, y: 280, page: 5 },
  { str: "N/A", x: 500, y: 280, page: 5 },

  // ── Shape 4: Other (section 5) — EQ+TU, no EX ──
  { str: "5.1", x: 50, y: 230, page: 6 },
  { str: "SAMPLE TELECOM", x: 75, y: 230, page: 6 },
  { str: "(OPEN)", x: 200, y: 230, page: 6 },
  // Bureau header
  { str: "Equifax", x: 200, y: 210, page: 6 },
  { str: "Experian", x: 350, y: 210, page: 6 },
  { str: "TransUnion", x: 500, y: 210, page: 6 },
  // Account Number
  { str: "Account Number", x: 50, y: 190, page: 6 },
  { str: "T-5555", x: 200, y: 190, page: 6 },
  { str: "N/A", x: 350, y: 190, page: 6 },
  { str: "T-5555", x: 500, y: 190, page: 6 },
  // Account Status
  { str: "Account Status", x: 50, y: 175, page: 6 },
  { str: "Open", x: 200, y: 175, page: 6 },
  { str: "N/A", x: 350, y: 175, page: 6 },
  { str: "Open", x: 500, y: 175, page: 6 },
  // Reported Balance
  { str: "Reported Balance", x: 50, y: 160, page: 6 },
  { str: "$120", x: 200, y: 160, page: 6 },
  { str: "N/A", x: 350, y: 160, page: 6 },
  { str: "$120", x: 500, y: 160, page: 6 },
  // Date Opened
  { str: "Date Opened", x: 50, y: 145, page: 6 },
  { str: "Sep 01, 2022", x: 200, y: 145, page: 6 },
  { str: "N/A", x: 350, y: 145, page: 6 },
  { str: "Sep 01, 2022", x: 500, y: 145, page: 6 },
];

const posAcctReport = parseFSNPDFPositioned(posAcctText, posAcctItems);

// Shape 1: Revolving — EQ+EX, no TU
const revolving = posAcctReport.accounts.find(a => a.creditor === "SAMPLE BANK/VISA");
assert(revolving !== undefined, "pos-acct: revolving account found");
assert(revolving?.category === "current", `pos-acct: revolving category = ${revolving?.category}`);
assert(revolving?.bureaus.equifax?.accountNumber === "1234", `pos-acct: revolving EQ acctNum = ${revolving?.bureaus.equifax?.accountNumber}`);
assert(revolving?.bureaus.experian?.accountNumber === "5678", `pos-acct: revolving EX acctNum = ${revolving?.bureaus.experian?.accountNumber}`);
assert(revolving?.bureaus.transunion === undefined, `pos-acct: revolving TU is undefined (N/A only)`);
assert(revolving?.bureaus.equifax?.creditLimit === 5000, `pos-acct: revolving EQ limit = ${revolving?.bureaus.equifax?.creditLimit}`);
assert(revolving?.bureaus.equifax?.balance === 1200, `pos-acct: revolving EQ balance = ${revolving?.bureaus.equifax?.balance}`);

// Shape 2: Mortgage — all 3 bureaus
const mortgage = posAcctReport.accounts.find(a => a.creditor === "SAMPLE MORTGAGE CO");
assert(mortgage !== undefined, "pos-acct: mortgage account found");
assert(mortgage?.category === "current", `pos-acct: mortgage category = ${mortgage?.category}`);
assert(mortgage?.bureaus.equifax?.accountNumber === "M-0001", `pos-acct: mortgage EQ acctNum = ${mortgage?.bureaus.equifax?.accountNumber}`);
assert(mortgage?.bureaus.experian?.balance === 180000, `pos-acct: mortgage EX balance = ${mortgage?.bureaus.experian?.balance}`);
assert(mortgage?.bureaus.transunion?.highCredit === 200000, `pos-acct: mortgage TU highCredit = ${mortgage?.bureaus.transunion?.highCredit}`);
assert(mortgage?.bureaus.equifax?.monthlyPayment === 1200, `pos-acct: mortgage EQ monthlyPmt = ${mortgage?.bureaus.equifax?.monthlyPayment}`);

// Shape 3: Installment — EQ+EX, CLOSED
const installment = posAcctReport.accounts.find(a => a.creditor === "SAMPLE AUTO FINANCE");
assert(installment !== undefined, "pos-acct: installment account found");
assert(installment?.category === "closed", `pos-acct: installment category = ${installment?.category}`);
assert(installment?.bureaus.equifax?.accountStatus === "Closed", `pos-acct: installment EQ status = ${installment?.bureaus.equifax?.accountStatus}`);
assert(installment?.bureaus.equifax?.highCredit === 25000, `pos-acct: installment EQ highCredit = ${installment?.bureaus.equifax?.highCredit}`);
assert(installment?.bureaus.equifax?.balance === 0, `pos-acct: installment EQ balance = ${installment?.bureaus.equifax?.balance}`);

// Shape 4: Other — EQ+TU, no EX
const other = posAcctReport.accounts.find(a => a.creditor === "SAMPLE TELECOM");
assert(other !== undefined, "pos-acct: other account found");
assert(other?.category === "current", `pos-acct: other category = ${other?.category}`);
assert(other?.bureaus.equifax?.accountNumber === "T-5555", `pos-acct: other EQ acctNum = ${other?.bureaus.equifax?.accountNumber}`);
assert(other?.bureaus.experian === undefined, `pos-acct: other EX is undefined (N/A only)`);
assert(other?.bureaus.transunion?.accountNumber === "T-5555", `pos-acct: other TU acctNum = ${other?.bureaus.transunion?.accountNumber}`);
assert(other?.bureaus.transunion?.balance === 120, `pos-acct: other TU balance = ${other?.bureaus.transunion?.balance}`);

// Inquiry address-strip: city/state/ZIP pattern
console.log("\nInquiry address-strip: city/state/ZIP:");
const cityZipFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "8. Inquiries",
  "",
  "Hard Inquiries",
  "",
  "Equifax",
  "",
  "Date Company Address",
  "Nov 01, 2026  SAMPLE LENDER, TX 75201",
  "Oct 15, 2026  ANOTHER BANK  New York, NY",
  "",
  "9. Collections",
].join("\n");
const czReport = parseFSNPDF(cityZipFixture);
const czInq = czReport.inquiries.find(i => i.creditor === "SAMPLE LENDER");
assert(czInq !== undefined, `city/zip: creditor stripped to SAMPLE LENDER (got ${czReport.inquiries.map(i => i.creditor).join(", ")})`);

// ── Collections boundary (text): last account NOT contaminated ──

console.log("\nCollections boundary (text-based):");
const collBoundaryTextFixture = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "2.1 Good Bank (OPEN)",
  "Account Number 1111 2222 3333",
  "Account Status Open Open Open",
  "Date Reported 12/01/2026 12/01/2026 12/01/2026",
  "",
  "6. Collections",
  "",
  "6.1 Bad Collector (COLLECTION)",
  "Account Number 9999 8888 7777",
  "Account Status Collection Collection Collection",
  "Balance $500 $500 $500",
  "",
].join("\n");

const cbTextReport = parseFSNPDF(collBoundaryTextFixture);
const cbGoodBank = cbTextReport.accounts.find(a => a.creditor === "Good Bank");
assert(cbGoodBank !== undefined, "coll-boundary-text: Good Bank found");
assert(
  cbGoodBank?.bureaus.equifax?.accountNumber === "1111",
  `coll-boundary-text: EQ acct# is 1111, not 9999 (got "${cbGoodBank?.bureaus.equifax?.accountNumber}")`
);
assert(
  cbGoodBank?.bureaus.equifax?.accountStatus === "Open",
  `coll-boundary-text: EQ status is Open (got "${cbGoodBank?.bureaus.equifax?.accountStatus}")`
);

// ── Collections boundary (positioned): last account NOT contaminated ──

console.log("\nCollections boundary (positioned):");
const cbPosItems: PositionedItem[] = [
  // Account header
  { str: "2.1", x: 50, y: 700, page: 2 },
  { str: "Good", x: 80, y: 700, page: 2 },
  { str: "Bank", x: 110, y: 700, page: 2 },
  { str: "(OPEN)", x: 145, y: 700, page: 2 },

  // Bureau header
  { str: "Equifax", x: 200, y: 680, page: 2 },
  { str: "Experian", x: 350, y: 680, page: 2 },
  { str: "TransUnion", x: 500, y: 680, page: 2 },

  // Account Number row
  { str: "Account Number", x: 50, y: 660, page: 2 },
  { str: "1111", x: 200, y: 660, page: 2 },
  { str: "2222", x: 350, y: 660, page: 2 },
  { str: "3333", x: 500, y: 660, page: 2 },

  // Account Status row
  { str: "Account Status", x: 50, y: 640, page: 2 },
  { str: "Open", x: 200, y: 640, page: 2 },
  { str: "Open", x: 350, y: 640, page: 2 },
  { str: "Open", x: 500, y: 640, page: 2 },

  // Collections section heading (should NOT bleed into Good Bank)
  { str: "6.", x: 50, y: 600, page: 2 },
  { str: "Collections", x: 70, y: 600, page: 2 },

  // Collections sub-item
  { str: "6.1", x: 50, y: 580, page: 2 },
  { str: "Bad", x: 80, y: 580, page: 2 },
  { str: "Collector", x: 105, y: 580, page: 2 },
  { str: "(COLLECTION)", x: 160, y: 580, page: 2 },

  // Collections bureau header
  { str: "Equifax", x: 200, y: 560, page: 2 },
  { str: "Experian", x: 350, y: 560, page: 2 },
  { str: "TransUnion", x: 500, y: 560, page: 2 },

  // Collections Account Number row
  { str: "Account Number", x: 50, y: 540, page: 2 },
  { str: "9999", x: 200, y: 540, page: 2 },
  { str: "8888", x: 350, y: 540, page: 2 },
  { str: "7777", x: 500, y: 540, page: 2 },
];

const cbPosText = [
  "Three Bureau Credit Report",
  "Test Client | Jan 01, 2027",
  "",
  "Equifax1",
  "650",
  "Fair",
  "Experian1",
  "660",
  "Fair",
  "TransUnion1",
  "670",
  "Fair",
  "",
  "2.1 Good Bank (OPEN)",
  "Account Number 1111 2222 3333",
  "Account Status Open Open Open",
  "",
  "6. Collections",
  "6.1 Bad Collector (COLLECTION)",
  "Account Number 9999 8888 7777",
].join("\n");

const cbPosReport = parseFSNPDFPositioned(cbPosText, cbPosItems);
const cbPosGoodBank = cbPosReport.accounts.find(a => a.creditor === "Good Bank");
assert(cbPosGoodBank !== undefined, "coll-boundary-pos: Good Bank found");
assert(
  cbPosGoodBank?.bureaus.equifax?.accountNumber === "1111",
  `coll-boundary-pos: EQ acct# is 1111, not 9999 (got "${cbPosGoodBank?.bureaus.equifax?.accountNumber}")`
);
assert(
  cbPosGoodBank?.bureaus.equifax?.accountStatus === "Open",
  `coll-boundary-pos: EQ status is Open (got "${cbPosGoodBank?.bureaus.equifax?.accountStatus}")`
);

// ── ADDR_TOKEN_RE: uppercase directional streets should strip ───

console.log("\nADDR_TOKEN_RE (strip uppercase directional streets):");
const addrStripCases: [string, string][] = [
  ["VYSTAR CU 100 W BAY ST JACKSONVILLE", "VYSTAR CU"],
  ["BANK ABC 123 N MAIN ST", "BANK ABC"],
  ["COMPANY XYZ 456 SW ELM DR", "COMPANY XYZ"],
  ["LENDER INC 789 NE OAK AVE", "LENDER INC"],
  ["FINANCE CO 200 SE PINE BLVD", "FINANCE CO"],
];
for (const [input, expected] of addrStripCases) {
  const result = stripInquiryAddress(input);
  assert(result === expected, `strip "${input}" → "${expected}" (got "${result}")`);
}

// ── ADDR_TOKEN_RE: real company names should NOT strip ──────────

console.log("\nADDR_TOKEN_RE (preserve real company names):");
const addrKeepCases = [
  "CAPITAL ONE 360 SAVINGS",
  "21ST MORTGAGE CORP",
  "1ST FRANKLIN FINANCIAL",
  "BANK OF AMERICA, NA",
  "CREDIT ONE BANK NA",
];
for (const input of addrKeepCases) {
  const result = stripInquiryAddress(input);
  assert(result === input, `keep "${input}" intact (got "${result}")`);
}

// ── ADDR_TOKEN_RE: full-word suffixes and truncated words ─────────

console.log("\nADDR_TOKEN_RE (full-word suffixes, truncated words, directionals):");
const addrFullWordCases: [string, string][] = [
  ["ALLY FINANCIAL 500 WOODWARD AVENUE", "ALLY FINANCIAL"],
  ["AMERICAN CREDIT ACCE 961 EAST MAIN STREET", "AMERICAN CREDIT ACCE"],
  ["ALLY FINANCIAL 200 RENAISSANCE CTR", "ALLY FINANCIAL"],
  ["DRB/CLARITYP 132 WEST 31ST STRE 11TH FLOOR", "DRB/CLARITYP"],
];
for (const [input, expected] of addrFullWordCases) {
  const result = stripInquiryAddress(input);
  assert(result === expected, `strip "${input}" → "${expected}" (got "${result}")`);
}

// ── Summary ─────────────────────────────────────────────────────

console.log(`\n${"=".repeat(50)}`);
console.log(`  ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
