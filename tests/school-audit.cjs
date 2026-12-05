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
    const cover=await page.evaluate(async()=>{
      const {structure}=await import('./structure.js');
      const {assess}=await import('./layout-audit.js');
      const parse=s=>new DOMParser().parseFromString(s,'application/xml');
      const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const lines=['國立金門大學','碩士班','碩士論文','遊客研究','XXXX','研究生：王同學','指導教授：李教授'];
      const doc=parse('<w:document xmlns:w="'+w+'"><w:body>'+lines.map(t=>'<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>').join('')+'<w:sectPr/></w:body></w:document>');
      const {out}=await structure(doc,parse('<w:styles xmlns:w="'+w+'"/>'),lines.length,{file:()=>null});
      const expected={structureProfile:{19:{value:'中英文'}}};
      return assess(expected,{structureProfile:out},{},new Set([19]))[18];
    });
    assert.equal(cover.status,'不符');assert.equal(cover.actual,'缺英文題名');
    await pick('kinmen');assert((await page.locator('#structure-source').innerText()).includes('X 為題名占位符')||await page.locator('#enable-structure-19').isChecked());
    await page.locator('#requirements').setInputFiles({name:'其他學校規範.txt',mimeType:'text/plain',buffer:Buffer.from('其他大學學位論文排版說明。封面題名範例 XXXXX。本文採用十二點字，使用 A4 紙張。')});
    await page.waitForFunction(()=>document.querySelector('#requirements-name').textContent==='其他學校規範.txt');
    assert.equal(await page.locator('#enable-structure-19').count(),0);
    console.log('School switching, editable controls and audit denominators passed.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
