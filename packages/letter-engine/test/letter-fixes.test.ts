/**
 * Tests for letter-engine fixes:
 *   - PI items matching header address/name are filtered out (issue 1)
 *   - Name order normalization (issue 2)
 *   - Missing SSN omits the SSN line (issue 3)
 *   - Account deduplication (issue 4)
 *
 * Run: npx tsx packages/letter-engine/test/letter-fixes.test.ts
 */

import {
  buildAffidavitInputs,
  renderAffidavitHtml,
  type ClientInfo,
  type ItemSelection,
  type PersonalInfoSelection,
} from "../src/index.ts";
import type { CreditReport } from "@sweep/parsers";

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

function emptyReport(): CreditReport {
  return {
    platform: "fsn",
    reportDate: null,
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

const client: ClientInfo = {
  fullName: "John Smith",
  address: "123 Main St",
  cityStateZip: "Dallas, TX 75201",
  dob: "01/15/1990",
  ssnLast4: "1234",
};

console.log("Letter engine fix tests\n");

// ── Issue 1: PI items matching header filtered out ──

console.log("── PI header-match filtering ──");

{
  const piSelections: PersonalInfoSelection[] = [
    { id: "pi-1", bureau: "experian", fieldLabel: "Address", value: "123 Main St, Dallas, TX 75201", reasonId: "pi-not-mine", },
    { id: "pi-2", bureau: "experian", fieldLabel: "Address", value: "456 Old Rd, Houston, TX 77001", reasonId: "pi-not-mine", },
    { id: "pi-3", bureau: "experian", fieldLabel: "Name", value: "John Smith", reasonId: "pi-not-mine", },
    { id: "pi-4", bureau: "experian", fieldLabel: "Name", value: "JOHNNY SMITHSON", reasonId: "pi-not-mine", },
  ];
  const items: ItemSelection[] = [
    { id: "acct-1", bureau: "experian", creditor: "TEST BANK", detail: "Collection", reasonId: "r1", },
  ];
  const letters = buildAffidavitInputs({
    report: emptyReport(),
    client,
    itemSelections: items,
    personalInfoSelections: piSelections,
  });
  assert(letters.length === 1, "one bureau letter generated");
  const ex = letters[0]!;
  assert(ex.input.personalInfoItems.length === 2, "2 PI items survive (old address + unknown name)");
  const values = ex.input.personalInfoItems.map(p => p.value);
  assert(values.includes("456 Old Rd, Houston, TX 77001"), "old address kept");
  assert(values.includes("JOHNNY SMITHSON"), "unknown name kept");
  assert(!values.includes("123 Main St, Dallas, TX 75201"), "header address filtered out");
  assert(!values.includes("John Smith"), "header name filtered out");
}

// ── Issue 1b: N/A bureau — no dispute items, header still filled ──

console.log("\n── N/A bureau — no items means no letter ──");

{
  const letters = buildAffidavitInputs({
    report: emptyReport(),
    client,
    itemSelections: [],
    personalInfoSelections: [],
  });
  assert(letters.length === 0, "no letters when no items selected");
}

// ── Issue 3: Missing SSN omits the line ──

console.log("\n── Missing SSN ──");

{
  const noSsnClient: ClientInfo = { ...client, ssnLast4: "" };
  const items: ItemSelection[] = [
    { id: "acct-1", bureau: "equifax", creditor: "TEST BANK", detail: "Collection", reasonId: "r1", },
  ];
  const letters = buildAffidavitInputs({
    report: emptyReport(),
    client: noSsnClient,
    itemSelections: items,
    personalInfoSelections: [],
  });
  assert(letters.length === 1, "one letter for equifax");
  const html = await renderAffidavitHtml(letters[0]!.input);
  assert(!html.includes("XXX-XX-"), "SSN line omitted when ssnLast4 is empty");
  assert(html.includes("DOB:"), "DOB line still present");
}

// ── Issue 3b: Present SSN renders correctly ──

console.log("\n── Present SSN ──");

{
  const items: ItemSelection[] = [
    { id: "acct-1", bureau: "equifax", creditor: "TEST BANK", detail: "Collection", reasonId: "r1", },
  ];
  const letters = buildAffidavitInputs({
    report: emptyReport(),
    client,
    itemSelections: items,
    personalInfoSelections: [],
  });
  const html = await renderAffidavitHtml(letters[0]!.input);
  assert(html.includes("XXX-XX-1234"), "SSN line present with last4");
}

// ── Issue 1c: Header fallback with empty string ──

console.log("\n── Header fallback with '' ──");

{
  const emptyAddrClient: ClientInfo = { ...client, address: "", cityStateZip: "" };
  const piSelections: PersonalInfoSelection[] = [
    { id: "pi-1", bureau: "equifax", fieldLabel: "Address", value: "789 New Ave, Austin, TX 78701", reasonId: "pi-not-mine", },
  ];
  const items: ItemSelection[] = [
    { id: "acct-1", bureau: "equifax", creditor: "TEST BANK", detail: "Collection", reasonId: "r1", },
  ];
  const letters = buildAffidavitInputs({
    report: emptyReport(),
    client: emptyAddrClient,
    itemSelections: items,
    personalInfoSelections: piSelections,
  });
  assert(letters[0]!.input.personalInfoItems.length === 1, "PI item kept when header address is empty");
}

// ── Issue 4: Header-name disputes — middle name vs initial treated as same ──

console.log("\n── Header-name middle initial matching ──");

{
  const saraClient: ClientInfo = { ...client, fullName: "First S Last" };
  const piSelections: PersonalInfoSelection[] = [
    { id: "pi-1", bureau: "experian", fieldLabel: "Name", value: "FIRST SARA LAST", reasonId: "not-my-name" },
    { id: "pi-2", bureau: "experian", fieldLabel: "Name", value: "TOTALLY DIFFERENT", reasonId: "not-my-name" },
  ];
  const items: ItemSelection[] = [
    { id: "acct-1", bureau: "experian", creditor: "TEST BANK", detail: "Collection", reasonId: "r1" },
  ];
  const letters = buildAffidavitInputs({
    report: emptyReport(),
    client: saraClient,
    itemSelections: items,
    personalInfoSelections: piSelections,
  });
  assert(letters.length === 1, "one letter generated");
  const piItems = letters[0]!.input.personalInfoItems;
  assert(!piItems.some(p => p.value === "FIRST SARA LAST"), "name with spelled-out middle matching initial is filtered");
  assert(piItems.some(p => p.value === "TOTALLY DIFFERENT"), "unrelated name kept");
}

// ── Issue 1: Per-bureau client override for PI filtering ──

console.log("\n── Per-bureau client override ──");

{
  const mainClient: ClientInfo = { ...client, fullName: "John Smith", address: "123 Main St", cityStateZip: "Dallas, TX 75201" };
  const exBureauClient: ClientInfo = { ...client, fullName: "John A Smith", address: "456 Bureau Ave", cityStateZip: "Houston, TX 77001" };
  const piSelections: PersonalInfoSelection[] = [
    { id: "pi-1", bureau: "experian", fieldLabel: "Address", value: "456 Bureau Ave, Houston, TX 77001", reasonId: "address-never-lived" },
    { id: "pi-2", bureau: "experian", fieldLabel: "Address", value: "789 Other St, Austin, TX 78701", reasonId: "address-never-lived" },
  ];
  const items: ItemSelection[] = [
    { id: "acct-1", bureau: "experian", creditor: "TEST BANK", detail: "Collection", reasonId: "r1" },
  ];
  const letters = buildAffidavitInputs({
    report: emptyReport(),
    client: mainClient,
    itemSelections: items,
    personalInfoSelections: piSelections,
    perBureauClient: { experian: exBureauClient },
  });
  assert(letters.length === 1, "one letter generated");
  const piItems = letters[0]!.input.personalInfoItems;
  assert(piItems.length === 1, "bureau header address filtered out, other kept");
  assert(piItems[0]!.value === "789 Other St, Austin, TX 78701", "non-header address kept");
  assert(letters[0]!.input.client.fullName === "John A Smith", "bureau-specific client name used in letter header");
}

// ── Reason grouping: mixed item types get separate reason paragraphs ──

{
  console.log("\n── Reason grouping: mixed types get separate reasons ──");
  const items: ItemSelection[] = [
    { id: "acct-1", bureau: "experian", creditor: "BANK A", detail: "Charge-Off", reasonId: "chargeoff-not-mine" },
    { id: "acct-2", bureau: "experian", creditor: "BANK B", detail: "Charge-Off", reasonId: "chargeoff-not-mine" },
    { id: "inq-1", bureau: "experian", creditor: "LENDER X", detail: "Hard inquiry", reasonId: "unauthorized-inquiry" },
    { id: "acct-3", bureau: "experian", creditor: "BANK C", detail: "30 Days Late", reasonId: "inaccurate-payment-history" },
  ];
  const letters = buildAffidavitInputs({
    report: emptyReport(),
    client: { fullName: "Test User", address: "123 Main", cityStateZip: "Dallas TX 75201", dob: "01/01/1990", ssnLast4: "1234" },
    itemSelections: items,
    personalInfoSelections: [],
  });
  assert(letters.length === 1, "one letter for experian");
  const html = await renderAffidavitHtml(letters[0]!.input);
  assert(html.includes("class=\"reason-group\""), "multiple reason groups rendered");
  assert(html.includes("charge-offs are not my accounts"), "chargeoff reason present");
  assert(html.includes("did not authorize these inquiries"), "inquiry reason present");
  assert(html.includes("payment history reported on these accounts is inaccurate"), "late payment reason present");
  assert(!html.includes("shared-reason\">These charge-offs"), "no single shared-reason with wrong type");
}

// ── Reason grouping: single type keeps flat layout ──

{
  console.log("\n── Reason grouping: single type keeps flat layout ──");
  const items: ItemSelection[] = [
    { id: "acct-1", bureau: "equifax", creditor: "BANK A", detail: "Collection", reasonId: "collection-never-validated" },
    { id: "acct-2", bureau: "equifax", creditor: "BANK B", detail: "Collection", reasonId: "collection-never-validated" },
  ];
  const letters = buildAffidavitInputs({
    report: emptyReport(),
    client: { fullName: "Test User", address: "123 Main", cityStateZip: "Dallas TX 75201", dob: "01/01/1990", ssnLast4: "1234" },
    itemSelections: items,
    personalInfoSelections: [],
  });
  assert(letters.length === 1, "one letter for equifax");
  const html = await renderAffidavitHtml(letters[0]!.input);
  assert(!html.includes("class=\"reason-group\""), "single reason type uses flat layout");
  assert(html.includes("shared-reason"), "shared-reason used for single type");
  assert(html.includes("collection accounts have never been validated"), "collection reason in shared-reason");
}

// ── Summary ──

console.log(`\n${"═".repeat(50)}`);
console.log(`  ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
