/**
 * Tests for SmartCredit account deduplication (issue 4), name/SSN normalization (issues 2, 6),
 * and name reorder for MFSN (LAST MIDDLE FIRST format).
 *
 * Run: npx tsx packages/parsers/test/dedupe-and-normalize.test.ts
 */

import { parseSmartCredit } from "../src/smartcredit.ts";
import { normalizeReportName, namesMatchLoosely, titleCaseClientName } from "../src/shared.ts";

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

console.log("Dedupe & normalization tests\n");

// ── Issue 4: Account dedupe ──

console.log("── SmartCredit account deduplication ──");

{
  const fixture = `TransUnion®
Experian®
Equifax®
650
640
630
Credit Report Date 01/15/2027
Account History
CAPITAL ONE BANK
Account Number
****1234
****1234
****1234
Account Status
Open
Open
Open
Date Opened
03/15/2020
03/15/2020
03/15/2020
Balance
$500
$500
$500
CAPITAL ONE BANK
Account Number
****1234
****1234
****1234
Account Status
Open
Open
Open
Date Opened
03/15/2020
03/15/2020
03/15/2020
Balance
$500
$500
$500
Inquiries
Creditor Contacts`;

  const report = parseSmartCredit(fixture);
  // Identical-looking tradelines from separate blocks are real accounts — no collapse
  assert(report.accounts.length === 2, `identical blocks kept as 2 accounts (got ${report.accounts.length})`);
  assert(report.accounts[0]?.creditor === "CAPITAL ONE BANK", "creditor preserved");
}

// ── Issue 4b: Different accounts not deduped ──

console.log("\n── Different accounts NOT deduped ──");

{
  const fixture = `TransUnion®
Experian®
Equifax®
650
640
630
Credit Report Date 01/15/2027
Account History
CAPITAL ONE BANK
Account Number
****1234
****1234
****1234
Account Status
Open
Open
Open
Date Opened
03/15/2020
03/15/2020
03/15/2020
Balance
$500
$500
$500
CHASE BANK
Account Number
****5678
****5678
****5678
Account Status
Open
Open
Open
Date Opened
06/01/2021
06/01/2021
06/01/2021
Balance
$1000
$1000
$1000
Inquiries
Creditor Contacts`;

  const report = parseSmartCredit(fixture);
  assert(report.accounts.length === 2, `2 different accounts kept (got ${report.accounts.length})`);
}

// ── MFSN name reorder ──

console.log("\n── MFSN name reorder (LAST MIDDLE FIRST → First Middle Last) ──");

{
  assert(normalizeReportName("HARVEY D GERALD", "fsn") === "Gerald D Harvey", `HARVEY D GERALD → Gerald D Harvey (got ${normalizeReportName("HARVEY D GERALD", "fsn")})`);
  assert(normalizeReportName("DE LA CRUZ MARIA", "fsn") === "Maria De La Cruz", `DE LA CRUZ MARIA → Maria De La Cruz (got ${normalizeReportName("DE LA CRUZ MARIA", "fsn")})`);
  assert(normalizeReportName("SMITH JOHN JR", "fsn") === "John Smith Jr", `SMITH JOHN JR → John Smith Jr (got ${normalizeReportName("SMITH JOHN JR", "fsn")})`);
  assert(normalizeReportName("THAKUR AISHWARYA", "fsn") === "Aishwarya Thakur", `THAKUR AISHWARYA → Aishwarya Thakur (got ${normalizeReportName("THAKUR AISHWARYA", "fsn")})`);
  assert(normalizeReportName("JOHNSON A MICHAEL SR", "fsn") === "Michael A Johnson Sr", `JOHNSON A MICHAEL SR → Michael A Johnson Sr (got ${normalizeReportName("JOHNSON A MICHAEL SR", "fsn")})`);
  assert(normalizeReportName("VAN DER BERG ANNA", "fsn") === "Anna Van Der Berg", `VAN DER BERG ANNA → Anna Van Der Berg (got ${normalizeReportName("VAN DER BERG ANNA", "fsn")})`);
}

// ── SmartCredit names (already first-last, just title-case) ──

console.log("\n── SmartCredit names (first-last, title-case) ──");

{
  assert(normalizeReportName("JOHN SMITH", "smartcredit") === "John Smith", `JOHN SMITH → John Smith`);
  assert(normalizeReportName("Maria De La Cruz", "smartcredit") === "Maria De La Cruz", `SmartCredit leaves order alone`);
}

// ── namesMatchLoosely ──

console.log("\n── namesMatchLoosely (middle initial vs full middle) ──");

{
  assert(namesMatchLoosely("First S Last", "FIRST SARA LAST"), "First S Last ≈ FIRST SARA LAST");
  assert(namesMatchLoosely("John Smith", "JOHN SMITH"), "exact match (case insensitive)");
  assert(namesMatchLoosely("John A Smith", "John Smith"), "with middle vs without");
  assert(!namesMatchLoosely("John Smith", "Jane Smith"), "different first names don't match");
  assert(!namesMatchLoosely("John Smith", "John Doe"), "different last names don't match");
}

// ── SmartCredit same-creditor different-balance NOT deduped ──

console.log("\n── Same creditor/# but different balance NOT deduped ──");

{
  const fixture = `TransUnion®
Experian®
Equifax®
650
640
630
Credit Report Date 01/15/2027
Account History
CAPITAL ONE BANK
Account Number
****1234
****1234
****1234
Account Status
Open
Open
Open
Date Opened
03/15/2020
03/15/2020
03/15/2020
Balance
$500
$500
$500
CAPITAL ONE BANK
Account Number
****1234
****1234
****1234
Account Status
Open
Open
Open
Date Opened
03/15/2020
03/15/2020
03/15/2020
Balance
$750
$750
$750
Inquiries
Creditor Contacts`;

  const report = parseSmartCredit(fixture);
  assert(report.accounts.length === 2, `same creditor/# but different balance = 2 accounts (got ${report.accounts.length})`);
}

// ── Header count mismatch warning ──

console.log("\n── Account History header count warning ──");

{
  const fixture = `TransUnion®
Experian®
Equifax®
650
640
630
Credit Report Date 01/15/2027
Account History 3
CAPITAL ONE BANK
Account Number
****1234
****1234
****1234
Account Status
Open
Open
Open
Date Opened
03/15/2020
03/15/2020
03/15/2020
Balance
$500
$500
$500
Inquiries
Creditor Contacts`;

  const report = parseSmartCredit(fixture);
  assert(report.accounts.length === 1, `parsed 1 account from header-count fixture (got ${report.accounts.length})`);
  const countWarning = report.warnings.find(w => /Account History header says 3 but parsed 1/.test(w));
  assert(countWarning !== undefined, `warning when header says 3 but parsed 1 (got: ${report.warnings.join("; ")})`);
}

{
  const fixture = `TransUnion®
Experian®
Equifax®
650
640
630
Credit Report Date 01/15/2027
Account History 1
CAPITAL ONE BANK
Account Number
****1234
****1234
****1234
Account Status
Open
Open
Open
Date Opened
03/15/2020
03/15/2020
03/15/2020
Balance
$500
$500
$500
Inquiries
Creditor Contacts`;

  const report = parseSmartCredit(fixture);
  assert(report.accounts.length === 1, `parsed 1 account from matching-count fixture (got ${report.accounts.length})`);
  const countWarning = report.warnings.find(w => /Account History header/.test(w));
  assert(countWarning === undefined, `no warning when header matches parsed count (got: ${report.warnings.join("; ")})`);
}

// ── titleCaseClientName ──

console.log("\n── titleCaseClientName (preserves hyphens + apostrophes) ──");

{
  assert(titleCaseClientName("GARCIA-LOPEZ") === "Garcia-Lopez", `GARCIA-LOPEZ → Garcia-Lopez (got ${titleCaseClientName("GARCIA-LOPEZ")})`);
  assert(titleCaseClientName("O'BRIEN MARY") === "O'Brien Mary", `O'BRIEN MARY → O'Brien Mary (got ${titleCaseClientName("O'BRIEN MARY")})`);
  assert(titleCaseClientName("john smith") === "John Smith", `john smith → John Smith`);
  assert(titleCaseClientName("AISHWARYA THAKUR") === "Aishwarya Thakur", `AISHWARYA THAKUR → Aishwarya Thakur (got ${titleCaseClientName("AISHWARYA THAKUR")})`);
  assert(titleCaseClientName("SMITH JR JOHN") === "Smith Jr John", `SMITH JR JOHN stays as-is (got ${titleCaseClientName("SMITH JR JOHN")})`);
  assert(titleCaseClientName("GARCIA LOPEZ MARIA") === "Garcia Lopez Maria", `GARCIA LOPEZ MARIA stays as-is (got ${titleCaseClientName("GARCIA LOPEZ MARIA")})`);
  assert(titleCaseClientName("  EXTRA   SPACES  ") === "Extra Spaces", `extra spaces collapsed`);
}

// ── Summary ──

console.log(`\n${"═".repeat(50)}`);
console.log(`  ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
