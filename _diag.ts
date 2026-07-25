import { parseFSNAny } from "@sweep/parsers";
import { readFileSync } from "fs";
const f=process.argv[2];
const html=readFileSync(f,"utf8");
const r:any=parseFSNAny(html);
console.log("FILE", f.split("/").pop());
console.log("  platform:",r.platform,"| accounts:",(r.accounts||[]).length,"| negs:",(r.accounts||[]).filter((a:any)=>a.isNegative).length,"| inquiries:",(r.inquiries||[]).length,"| collections:",(r.collections||[]).length);
console.log("  html has 'Inquir':",(html.match(/inquir/gi)||[]).length,"| 'grid-cell':",(html.match(/grid-cell/gi)||[]).length,"| 'Classic':",/classic/i.test(html),"| 'Account Status':",(html.match(/account status/gi)||[]).length);
