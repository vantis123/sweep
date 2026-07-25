import { chromium } from "playwright-core";
const b = await chromium.connectOverCDP("http://127.0.0.1:9223");
let page=null;
for (const c of b.contexts()) for (const p of c.pages()) if (/bbb\.org/.test(p.url())) { page=p; break; }
if(!page) page=b.contexts()[0].pages()[0];
await page.bringToFront();
// expand "Filter and sort by"
try { await page.getByText(/Filter and sort by/i).first().click({timeout:3000}); } catch(e){ console.log("filter-click:",e.message); }
await page.waitForTimeout(1500);
// dump what's in the filter area + any complaint count / pagination
const info = await page.evaluate(()=>{
  const buttons=[...document.querySelectorAll('button,a,[role="button"],summary')].map(b=>(b.innerText||'').trim()).filter(t=>t&&t.length<40&&/filter|sort|clear|reset|all|type|date|complaint|view|show|remove|product|billing|advertis/i.test(t)).slice(0,30);
  const selects=[...document.querySelectorAll('select')].map(s=>({label:s.getAttribute('aria-label')||s.name||'',opts:[...s.options].map(o=>o.text).slice(0,8)}));
  const radios=[...document.querySelectorAll('input[type=radio],input[type=checkbox]')].map(r=>({name:r.name,val:r.value,checked:r.checked,label:(r.closest('label')?.innerText||r.getAttribute('aria-label')||'').trim().slice(0,40)})).slice(0,20);
  return {buttons:[...new Set(buttons)], selects, radios};
});
console.log(JSON.stringify(info,null,2));
await page.screenshot({path:"/tmp/bbb-shot.png"}).catch(()=>{});
await b.close();
