import { parseFSNAny } from "@sweep/parsers";
import { readFileSync } from "fs";
const r: any = parseFSNAny(readFileSync("/tmp/wilvens.html","utf8"));
console.log("DATE", r.reportDate, "| scores EQ", r.scores?.equifax, "EX", r.scores?.experian, "TU", r.scores?.transunion);
console.log("accounts:", (r.accounts||[]).length, "| collections:", (r.collections||[]).length, "| publicRecords:", (r.publicRecords||[]).length, "| inquiries:", (r.inquiries||[]).length);
console.log("=== NEGATIVES ===");
for (const a of (r.accounts||[])) if (a.isNegative) console.log("  •", a.creditor, "["+a.category+"]");
