import { chromium } from "playwright-core";
const U=process.env.TU_USER,P=process.env.TU_PASS;
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion|ciam/.test(p.url()))||ctx.pages()[0];
// 1) login if on the realm
if(/ciam|login/.test(page.url())){
  await page.fill("#username",U).catch(()=>{});
  await page.fill("#password",P).catch(()=>{});
  try{await page.check("#rememberMe")}catch{}
  await Promise.all([page.waitForLoadState("networkidle",{timeout:30000}).catch(()=>{}),page.click("#kc-login").catch(()=>{})]);
  await page.waitForTimeout(3000);
}
// 2) SSO intersticial -> submit the form
if(/Intersticial/i.test(page.url())){
  await page.evaluate(()=>{const el=document.querySelector('#confirmSSO-button');if(el&&el.form)el.form.submit();});
  await page.waitForLoadState("networkidle",{timeout:20000}).catch(()=>{});
  await page.waitForTimeout(2500);
}
console.log("landed:",page.url());
const h=await page.evaluate(()=>[...document.querySelectorAll('h1,h2')].map(x=>x.innerText.trim()).filter(t=>!/verify your email|verification/i.test(t)).slice(0,3));
console.log("headings:",JSON.stringify(h));
await b.close();
