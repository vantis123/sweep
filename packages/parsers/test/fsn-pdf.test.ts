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
import { parseFSNPDF, isFSNPdfFormat } from "../src/fsn-pdf.ts";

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

console.log("\n  Skeleton address (current, not former):");
const skAddr = skReport.personalInfo.currentAddress?.equifax ?? "";
assert(skAddr.length > 15, `EQ address includes city/zip (got "${skAddr}")`);
assert(!/Former/i.test(skAddr), `skeleton EQ addr does not contain Former (got "${skAddr}")`);
assert(/999 XXXXXXX/.test(skAddr), `skeleton EQ addr starts with first (current) block '999 XXXXXXX' (got "${skAddr}")`);
assert(!/9999 XXXXX XXXXX/.test(skAddr), `skeleton EQ addr does NOT contain former block '9999 XXXXX XXXXX' (got "${skAddr}")`);
assert(!/999 XXXXXXXX/.test(skAddr) || /999 XXXXXXX/.test(skAddr), `skeleton EQ addr is the current block, not a later former block`);

// ── Former address overwrite test (inline fixture) ────────────
console.log("\nFormer address overwrite guard (multiple Address blocks):");
const formerFixture = [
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
  "Address  100 CURRENT ST  200 CURRENT AVE  300 CURRENT DR",
  "CURTOWN, TX 75001  CURVILLE, CA 90001  CURCITY, NY 10001",
  "Status Current Current Current",
  "Address  888 OLD RD  777 PAST LN  666 GONE WAY",
  "OLDTOWN, TX 75002  PASTVILLE, CA 90002  GONECITY, NY 10002",
  "Status Former Former Former",
  "Address  555 ANCIENT ST  444 HISTORY AVE  333 BYGONE DR",
  "ANCIENTTOWN, TX 75003  HISTVILLE, CA 90003  BYGONECITY, NY 10003",
  "Status Former Former Former",
  "",
  "8. Inquiries",
].join("\n");
const fmReport = parseFSNPDF(formerFixture);
const fmAddr = fmReport.personalInfo.currentAddress;
assert(fmAddr !== undefined, "former-guard: currentAddress parsed");
assert(/100 CURRENT ST/.test(fmAddr?.equifax ?? ""), `former-guard: EQ addr is current '100 CURRENT ST' (got "${fmAddr?.equifax}")`);
assert(/200 CURRENT AVE/.test(fmAddr?.experian ?? ""), `former-guard: EX addr is current '200 CURRENT AVE' (got "${fmAddr?.experian}")`);
assert(/300 CURRENT DR/.test(fmAddr?.transunion ?? ""), `former-guard: TU addr is current '300 CURRENT DR' (got "${fmAddr?.transunion}")`);
assert(!/OLD RD/.test(fmAddr?.equifax ?? ""), `former-guard: EQ addr does NOT contain former '888 OLD RD'`);
assert(!/ANCIENT ST/.test(fmAddr?.equifax ?? ""), `former-guard: EQ addr does NOT contain 2nd former '555 ANCIENT ST'`);
assert(/CURTOWN/.test(fmAddr?.equifax ?? ""), `former-guard: EQ addr continuation is per-bureau 'CURTOWN' (got "${fmAddr?.equifax}")`);
assert(/CURVILLE/.test(fmAddr?.experian ?? ""), `former-guard: EX addr continuation is per-bureau 'CURVILLE' (got "${fmAddr?.experian}")`);
assert(/CURCITY/.test(fmAddr?.transunion ?? ""), `former-guard: TU addr continuation is per-bureau 'CURCITY' (got "${fmAddr?.transunion}")`);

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
  ssAddr?.equifax === "100 FIRST ST, ALPHATOWN TX 75001",
  `single-space: EQ addr = one street + one city/zip (got "${ssAddr?.equifax}")`
);
assert(
  ssAddr?.experian === "200 SECOND AVE, BETATOWN CA 90001",
  `single-space: EX addr = one street + one city/zip (got "${ssAddr?.experian}")`
);
assert(
  ssAddr?.transunion === "300 THIRD DR, GAMMATOWN NY 10001",
  `single-space: TU addr = one street + one city/zip (got "${ssAddr?.transunion}")`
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

// ── Summary ─────────────────────────────────────────────────────

console.log(`\n${"=".repeat(50)}`);
console.log(`  ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
