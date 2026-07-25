import { chromium } from "playwright-core";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
await page.bringToFront();
// URGENT: keep session before the idle countdown logs us out
let kept="no";
try{ await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:4000,force:true}); kept="yes"; }catch(e){ kept="fail:"+e.message.split("\n")[0]; }
// kill the native Chrome breach bubble: Escape via CDP at browser level
try{ const cdp=await ctx.newCDPSession(page); await cdp.send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27}); await cdp.send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27}); }catch{}
await page.keyboard.press("Escape").catch(()=>{});
await page.waitForTimeout(1200);
const s=await page.evaluate(()=>({url:location.href,stillThere:/Still there\?/i.test(document.body.innerText),gate:/verify your email|unable to complete this action/i.test(document.body.innerText)}));
console.log("kept:",kept,"| state:",JSON.stringify(s));
await b.close();
