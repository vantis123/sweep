import { parseFSNAny } from "@sweep/parsers";
import { readFileSync } from "fs";
const r: any = parseFSNAny(readFileSync("/tmp/fsn-report.txt","utf8"));
console.log("DATE", r.reportDate, "| scores TU", r.scores.transunion, "EX", r.scores.experian, "EQ", r.scores.equifax);
console.log("publicRecords:", (r.publicRecords||[]).length, "| inquiries:", (r.inquiries||[]).length);
console.log("\n=== NEGATIVE ACCOUNTS ===");
for (const a of r.accounts) {
  if (!a.isNegative) continue;
  const b = a.bureaus||{};
  const per = Object.entries(b).map(([k,v]:any)=>`${k[0].toUpperCase()}: ${v.paymentStatus||v.accountStatus||'?'} $${v.balance??'?'}${v.pastDue?(' pastdue $'+v.pastDue):''}`).join(" | ");
  console.log(`• ${a.creditor} [${a.category}] -> ${per}`);
}
console.log("\n=== POSITIVE/OTHER ACCOUNTS ===");
for (const a of r.accounts) { if (a.isNegative) continue; console.log(`• ${a.creditor} [${a.category}]`); }
