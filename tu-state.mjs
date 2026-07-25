import { chromium } from "playwright-core";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const s=await page.evaluate(()=>{
  const txt=document.body.innerText;
  return {
    url: location.href,
    loggedIn: !/ciam|\/login|Log in to your account/.test(location.href+txt),
    stillThere: /Still there\?/i.test(txt),
    emailGate: /verify your email|verification link/i.test(txt),
    unableToComplete: /unable to complete this action/i.test(txt),
    chatOpen: !!document.querySelector('div[class*="LPMcontainer"]:not([style*="display: none"])'),
  };
});
console.log(JSON.stringify(s,null,2));
await b.close();
