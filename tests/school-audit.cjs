const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined});
  try{
    const page=await browser.newPage();await page.goto('http://127.0.0.1:4186/');
    const select=page.locator('#saved-requirements');
    async function pick(id){await select.selectOption(id);await page.waitForFunction(()=>!document.querySelector('#saved-requirements').disabled);}
    await pick('kinmen');
    const paper=page.locator('#enable-paper');await paper.uncheck();
    await page.locator('#structure-source summary').click();
    await page.locator('#enable-structure-18').uncheck();
    await pick('nthu');assert.equal(await page.locator('#rule-top').inputValue(),'3');
    await pick('kinmen');assert.equal(await page.locator('#rule-top').inputValue(),'2.5');
    assert(await paper.isChecked());assert(await page.locator('#enable-structure-18').isChecked());
    const audit=await page.evaluate(async()=>{
      const {assess,rates}=await import('./layout-audit.js');
      const rules={paper:{value:'Letter',enabled:true}};
      const rows=assess(rules,{paper:{value:'A4'}},rules,new Set());
      return {length:rows.length,state:rows[0].status,rates:rates(rows)};
    });
    assert.equal(audit.length,40);assert.equal(audit.state,'不符');assert.equal(audit.rates.recognition,'1/40（2.5%）');
    assert.equal(audit.rates.achievement,'0/39（0.0%）');
    const parsed=await page.evaluate(async()=>{
      const {writtenProfile}=await import('./written-profile.js');
      return [writtenProfile('圖說應位於圖上方。表目錄須標示頁碼。'),writtenProfile('圖說應位於圖下方。')];
    });
    assert.equal(parsed[0][38].value,'圖說在前，圖在後');
    assert.equal(parsed[1][38].value,'圖在前，圖說在後');
    assert.equal(parsed[0][32].value,'目錄與對應頁碼');
    assert.equal(parsed[1][32],undefined);
    console.log('School switching, editable controls and audit denominators passed.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
