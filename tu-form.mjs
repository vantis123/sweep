import { chromium } from "playwright-core";
const b = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = b.contexts()[0].pages().find(p => /transunion|ciam/.test(p.url()));
const info = await page.evaluate(() => ({
  forms: [...document.forms].map(f => ({ id:f.id, name:f.name, action:f.action, method:f.method })),
  iframes: [...document.querySelectorAll('iframe')].map(i=>i.src||i.id).slice(0,5),
  btn: (()=>{const el=document.querySelector('#confirmSSO-button'); if(!el) return null; return {tag:el.tagName, type:el.type, onclick: !!el.onclick, form: el.form?.id||el.form?.action, disabled: el.disabled, href: el.getAttribute('href')};})(),
}));
console.log(JSON.stringify(info,null,2));
// try submitting the SSO form if present
const submitted = await page.evaluate(() => { const el=document.querySelector('#confirmSSO-button'); if(el && el.form){ el.form.submit(); return 'form.submit()'; } return null; });
console.log("submit attempt:", submitted);
await page.waitForLoadState("networkidle",{timeout:20000}).catch(()=>{});
await page.waitForTimeout(2500);
console.log("now:", page.url());
await b.close();
