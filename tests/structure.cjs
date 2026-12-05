const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
  try {
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:4186/');
    const checks = await page.evaluate(async () => {
      const {structure} = await import('./structure.js');
      const {prepareTables} = await import('./continuation.js');
      const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const p = t => '<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>';
      const tr = t => '<w:tr><w:tc>'+p(t)+'</w:tc></w:tr>';
      const parse = s => new DOMParser().parseFromString('<w:document xmlns:w="'+W+'"><w:body>'+s+'</w:body></w:document>','application/xml');
      const doc = parse(p('第一章 緒論')+p('表1-1 範例')+'<w:tbl>'+['表頭','甲','乙','丙'].map(tr).join('')+'</w:tbl>');
      const ensure = (n,k) => {
        let child = Array.from(n.children).find(c=>c.localName===k);
        if(!child){child=doc.createElementNS(W,'w:'+k);n.prepend(child);}
        return child;
      };
      const api={ensure,set:(n,k,v)=>n.setAttributeNS(W,'w:'+k,v),changes:[],locations:[],warnings:[]};
      const sample=await structure(doc,null,0,{file:()=>null});
      let invalid=false;
      try{prepareTables(doc,'表1-1：1',api);}catch{invalid=true;}
      prepareTables(doc,'表1-1：3/1',api);
      return {unknown:sample.out[19].value,blank:sample.out[22].value,invalid,
        rows:[...doc.getElementsByTagNameNS(W,'tbl')].map(t=>[...t.getElementsByTagNameNS(W,'t')].map(n=>n.textContent)),
        markers:[...doc.getElementsByTagNameNS(W,'t')].map(n=>n.textContent).filter(t=>t.includes('續'))};
    });
    assert.deepEqual(checks,{unknown:'',blank:'',invalid:true,rows:[['表頭','甲'],['表頭','乙','丙']],markers:['（續下頁）','表1-1 範例（續）']});
    console.log('Template evidence, missing items and table continuation checks passed.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
