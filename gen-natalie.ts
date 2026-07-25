import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { BUREAU_CONTACTS, ACCOUNT_DISPUTE_REASONS, renderAffidavitHtml } from "@sweep/letter-engine";
import { renderLetterPdf } from "@sweep/pdf-renderer";

const REPO = "/Users/Krownz/sweep";
const T = resolve(REPO, "packages/letter-engine/templates");
const OUT = resolve(REPO, "letters", "natalie-splaine");
const client = { fullName: "Natalie Splaine", address: "7 Long Street", cityStateZip: "Huntington Station, NY 11746", dob: "12/12/1998", ssnLast4: "2106" };
const reason = (id: string) => ACCOUNT_DISPUTE_REASONS.find(r => r.id === id)?.text ?? ACCOUNT_DISPUTE_REASONS[0].text;
// MINIMAL detail — creditor name + account number only
const common = [
  { creditor: "Bank Of America", detail: "Account #xxxxxxxxxxxx2593", reasonId: "inaccurate-payment-history" },
  { creditor: "Capital One Bank Usa", detail: "Account #xxxxxxxx8183", reasonId: "inaccurate-payment-history" },
  { creditor: "Bridgecrest Credit C", detail: "Account #xxxxxxxx6101", reasonId: "inaccurate-payment-history" },
];
const perBureau: any[] = [
  { bureau: "equifax",   items: [...common, { creditor: "The Guarantors",       detail: "Account #xxxxx33", reasonId: "collection-never-validated" }] },
  { bureau: "experian",  items: [...common, { creditor: "National Credit Syst",  detail: "Account #xxxxx33", reasonId: "collection-never-validated" }] },
  { bureau: "transunion",items: [...common, { creditor: "National Credit Syst",  detail: "Account #xxxxx33", reasonId: "collection-never-validated" }] },
];
const date = "June 18, 2026";
await mkdir(OUT, { recursive: true });
const out: any[] = [];
for (const g of perBureau) {
  const items = g.items.map((it: any) => ({ creditor: it.creditor, detail: it.detail, reasonText: reason(it.reasonId) }));
  const html = await renderAffidavitHtml({ client, bureau: BUREAU_CONTACTS[g.bureau], date, items, personalInfoItems: [] });
  const outPath = resolve(OUT, `natalie-splaine-${g.bureau}.pdf`);
  await renderLetterPdf({ html, fcra605bPath: resolve(T, "fcra-605b.pdf"), breachImagePath: existsSync(resolve(T, "breach-screenshot.png")) ? resolve(T, "breach-screenshot.png") : undefined, outputPath: outPath });
  out.push({ bureau: g.bureau, items: items.map((i:any)=>`${i.creditor} ${i.detail}`) });
}
console.log("LETTERS " + JSON.stringify(out, null, 1));
