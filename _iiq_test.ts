import * as P from "@sweep/parsers";
import { readFileSync } from "fs";
const html=readFileSync(process.argv[2],"utf8");
const fn = (P as any).parseIIQHtml || (P as any).parseIIQ || (P as any).parseIIQAny;
console.log("IIQ parser found:", !!fn, "| exports:", Object.keys(P).filter(k=>/iiq/i.test(k)));
if(fn){ const r:any=fn(html); console.log("accounts:",(r.accounts||[]).length,"negs:",(r.accounts||[]).filter((a:any)=>a.isNegative).length,"inq:",(r.inquiries||[]).length,"scores:",JSON.stringify(r.scores));
  for(const a of (r.accounts||[]).filter((a:any)=>a.isNegative).slice(0,5)) console.log("  •",a.creditor,"["+a.category+"]"); }
