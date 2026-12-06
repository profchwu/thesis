const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  const page=await browser.newPage();await page.goto('http://127.0.0.1:4186/');
  const result=await page.evaluate(async()=>{
   const {writeVerifiedIndexes}=await import('./verified-indexes.js');
   const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main',p=s=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>';
   const xml='<w:document xmlns:w="'+w+'"><w:body>'+p('表目錄')+'<w:p><w:hyperlink w:anchor="missing"><w:r><w:t>表1-1 舊標題</w:t><w:tab/><w:t>91</w:t></w:r></w:hyperlink></w:p><w:p/><w:p><w:pPr><w:pStyle w:val="ThesisIndexT1"/></w:pPr><w:r><w:t>表1-1 新標題</w:t></w:r></w:p></w:body></w:document>';
   const z=new JSZip();z.file('word/document.xml',xml);const blob=await z.generateAsync({type:'blob'});
   const rows=Array.from({length:40},(_,i)=>({selected:i===31,expected:'目錄與對應頁碼'}));
   const evidence={32:{pass:true,entries:[{title:'表1-1 新標題',page:'12'}]}};
   const out=await writeVerifiedIndexes(blob,evidence,rows);
   const doc=new DOMParser().parseFromString(await(await JSZip.loadAsync(await out.blob.arrayBuffer())).file('word/document.xml').async('string'),'application/xml');
   const el=t=>doc.getElementsByTagNameNS(w,t)[0];
   evidence[32].entries[0].title='表9-9 不相符';let rejected=false;
   try{await writeVerifiedIndexes(blob,evidence,rows);}catch{rejected=true;}
   return [out.summary,String(el('hyperlink').textContent),el('hyperlink').getAttributeNS(w,'anchor')===el('bookmarkStart').getAttributeNS(w,'name'),rejected];
  });assert.deepEqual(result,[[1],'表1-1 新標題12',true,true]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
