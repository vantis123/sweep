import { chromium } from "playwright-core";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1500,force:true});}catch{}
try{const c=await ctx.newCDPSession(page);await c.send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",windowsVirtualKeyCode:27});await c.send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",windowsVirtualKeyCode:27});}catch{}
const out=await page.evaluate(()=>{
  const clickable=[...document.querySelectorAll('*')].filter(el=>{
    if(el.offsetParent===null) return false;
    const s=getComputedStyle(el);
    const t=(el.innerText||'').trim();
    if(!t||t.length>60) return false;
    return (s.cursor==='pointer'||el.onclick||el.getAttribute('role')==='button'||el.getAttribute('role')==='link'||el.tagName==='BUTTON'||el.tagName==='A'||el.getAttribute('tabindex')!=null) && el.querySelectorAll('*').length<6;
  }).map(el=>({t:el.innerText.trim().slice(0,50),tag:el.tagName.toLowerCase(),id:el.id||undefined,cls:(typeof el.className==='string'?el.className.slice(0,40):undefined),role:el.getAttribute('role')||undefined}));
  // dedupe by text
  const seen=new Set(); const uniq=clickable.filter(c=>{if(seen.has(c.t))return false;seen.add(c.t);return true;});
  return {url:location.href, count:uniq.length, items:uniq.slice(0,40)};
});
console.log(JSON.stringify(out,null,2));
await b.close();
