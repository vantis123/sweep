import { extractIIQAccounts, listIIQDisputes } from "@sweep/parsers";
import { readFileSync } from "fs";
const h=readFileSync(process.argv[2],"utf8");
const r:any=extractIIQAccounts(h);
console.log("accounts extracted:", (r.accounts||[]).length, "| reportDate:", r.reportDate);
console.log("disputes:", (listIIQDisputes(r)||[]).length);
// is it IIQ at all? + does it have real data?
console.log("isIIQ title:", /identityiq/i.test(h.slice(0,4000)), "| has $amounts:", (h.match(/\$[\d,]+\.\d{2}/g)||[]).length, "| has late/charge/collection text:", (h.match(/late \d+|charge.?off|collection/gi)||[]).length);
// sample a couple account creditors it DID find
for(const a of (r.accounts||[]).slice(0,5)) console.log("  acct:", (a.creditor||a.name||"?"), "| negative?", a.isNegative, "| bureaus:", Object.keys(a.bureaus||{}));
