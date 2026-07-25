import { parseFSNAny } from "@sweep/parsers";
import { readFileSync } from "fs";
const r: any = parseFSNAny(readFileSync(process.argv[2], "utf8"));
const neg=(r.accounts||[]).find((a:any)=>a.isNegative)||(r.accounts||[])[0];
console.log("ONE ACCOUNT SHAPE:", JSON.stringify(neg, null, 1).slice(0,1200));
console.log("\nINQUIRY SHAPE:", JSON.stringify((r.inquiries||[])[0]||"none"));
console.log("TOP-LEVEL KEYS:", Object.keys(r));
