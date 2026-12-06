const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const values=new Map();
    async function open(){
      const page=await browser.newPage();
      await page.route('https://countapi.mileshilliard.com/**',route=>{
        const url=new URL(route.request().url()),[,op,key]=url.pathname.match(/(get|set|hit)\/([^/]+)$/);
        let value=values.get(key)||0n;
        if(op==='set')value=BigInt(url.searchParams.get('value'));
        if(op==='hit')value++;
        if(op!=='get')values.set(key,value);
        return route.fulfill({contentType:'application/json',body:'{"key":'+JSON.stringify(key)+',"value":'+value+'}'});
      });
      await page.goto('http://127.0.0.1:4186/');
      return page;
    }
    const writer=await open();
    await writer.evaluate(async()=>{
      const {recordCompletion}=await import('./dashboard.js');
      for(const [i,text] of ['東海大學','國立金門大學','東海大學'].entries()){
        recordCompletion({info:{paragraphs:[{text}]},bytes:new Uint8Array([i]).buffer});
      }
    });
    await writer.locator('#open-dashboard').click();
    await writer.waitForFunction(()=>document.querySelector('#dash-schools').children.length===2);
    await writer.close();
    const reader=await open();await reader.locator('#open-dashboard').click();
    await reader.waitForFunction(()=>document.querySelector('#dash-schools').children.length===2);
    assert.deepEqual(await reader.locator('#dash-schools li').allTextContents(),['東海大學2 篇','國立金門大學1 篇']);
    assert.equal(await reader.locator('#dash-total').textContent(),'3');
    assert.equal(await reader.locator('#service-dashboard input').count(),0);
    console.log('Fresh browser lists both served schools in descending order.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
