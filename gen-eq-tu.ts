import { renderAffidavitHtml, BUREAU_CONTACTS } from "@sweep/letter-engine";
import { renderLetterPdf } from "@sweep/pdf-renderer";
import { resolve } from "node:path";
import { existsSync, statSync } from "node:fs";

const T = "/Users/Krownz/sweep/packages/letter-engine/templates";
const FCRA = resolve(T, "fcra-605b.pdf");
const BREACH = resolve(T, "breach-screenshot.png");
const OUT = "/Users/Krownz/sweep/letters/ash-shfi-sabur";
const client = { fullName: "ASH'SHFI SABUR", address: "705 NORTH BRINK AVE", cityStateZip: "SARASOTA, FL 34237", dob: "06/27/2001", ssnLast4: "3501" };
const reason = "These collection accounts have never been validated and are the result of identity theft. The original debts are not mine. Block these accounts under FCRA §605B.";
const date = "June 13, 2026";
const lvnv = { creditor: "LVNV FUNDING LLC", detail: "Collection account", reasonText: reason };
const tab = { creditor: "TAB/SUNBIT", detail: "Collection account", reasonText: reason };
const jobs = [
  { bureau: "experian", items: [lvnv, tab] },
  { bureau: "equifax", items: [lvnv] },
  { bureau: "transunion", items: [tab] },
];
for (const j of jobs) {
  const html = await renderAffidavitHtml({ client, bureau: (BUREAU_CONTACTS as any)[j.bureau], date, items: j.items, personalInfoItems: [], sharedReason: reason });
  const out = resolve(OUT, `sweep-ash-shfi-sabur-${j.bureau}-SIGNED.pdf`);
  await renderLetterPdf({ html, fcra605bPath: FCRA, breachImagePath: existsSync(BREACH) ? BREACH : undefined, outputPath: out });
  console.log(`${j.bureau} -> ${out} (${Math.round(statSync(out).size / 1024)}KB)`);
}
