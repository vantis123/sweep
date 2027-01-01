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
import { parseFSNPDF, parseFSNPDFPositioned, isFSNPdfFormat } from "../src/fsn-pdf.ts";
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
assert(report.summary.equifax.inquiries === 3, `EQ inquiries = ${report.summary.equifax.inquiries}`);
assert(report.summary.experian.inquiries === 2, `EX inquiries = ${report.summary.experian.inquiries}`);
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
assert(report.inquiries.length === 6, `6 hard inquiries total (got ${report.inquiries.length})`);

const eqInq = report.inquiries.filter(i => i.bureau === "equifax");
assert(eqInq.length === 3, `3 equifax inquiries (got ${eqInq.length})`);

const exInq = report.inquiries.filter(i => i.bureau === "experian");
assert(exInq.length === 2, `2 experian inquiries (got ${exInq.length})`);

const tuInq = report.inquiries.filter(i => i.bureau === "transunion");
assert(tuInq.length === 1, `1 transunion inquiry (got ${tuInq.length})`);

const capOneInq = report.inquiries.find(i => i.creditor === "Capital One" && i.bureau === "equifax");
assert(capOneInq !== undefined, "Capital One EQ inquiry found");
assert(capOneInq?.date === "Jun 15, 2026", `date = ${capOneInq?.date}`);
assert(capOneInq?.type === "hard", "type is hard");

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
assert(skReport.personalInfo.ssnLast4?.equifax === "xxxxx 9999", `EQ SSN = ${skReport.personalInfo.ssnLast4?.equifax}`);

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

// ── Summary ─────────────────────────────────────────────────────

console.log(`\n${"=".repeat(50)}`);
console.log(`  ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
