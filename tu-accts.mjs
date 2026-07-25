import { chromium } from "playwright-core";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1200,force:true});}catch{}
const out=await page.evaluate(()=>{
  // find the Accounts section + its per-item dispute triggers
  const all=[...document.querySelectorAll('a,button,[role=button]')].filter(el=>el.offsetParent!==null);
  const disputeTriggers=all.filter(el=>/dispute|not mine|i want to dispute|select/i.test(el.innerText||'')||/disputable/.test(el.className||'')).map(el=>({t:(el.innerText||'').trim().slice(0,40),tag:el.tagName.toLowerCase(),id:el.id||undefined,cls:(typeof el.className==='string'?el.className.slice(0,45):undefined)}));
  // dedupe by cls+text
  const seen=new Set();const uniq=disputeTriggers.filter(x=>{const k=x.cls+'|'+x.t;if(seen.has(k))return false;seen.add(k);return true;});
  return {url:location.href,triggers:uniq.slice(0,25)};
});
console.log(JSON.stringify(out,null,2));
await b.close();
