/* Run from the site root with a local server at http://127.0.0.1:4186/. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined});
  try{
    const page=await browser.newPage();
    await page.goto(process.env.THESIS_URL||'http://127.0.0.1:4186/');
    await page.waitForFunction(()=>crossOriginIsolated&&!!window.JSZip);
    const results=await page.evaluate(async()=>{
      const {formatDocx,auditDocumentFonts}=await import('./engine.js');
      const settings={cjk:'標楷體',latin:'Times New Roman',documentFonts:true};
      const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const zip=new JSZip();
      const p=t=>'<w:p><w:r><w:rPr><w:rFonts w:eastAsiaTheme="minorEastAsia"/></w:rPr><w:t>'+t+'</w:t></w:r></w:p>';
      zip.file('word/document.xml','<w:document xmlns:w="'+ns+'"><w:body>'+p('封面')+p('摘要')+p('正文')+'</w:body></w:document>');
      zip.file('word/footer1.xml','<w:ftr xmlns:w="'+ns+'">'+p('頁碼')+'</w:ftr>');
      zip.file('word/numbering.xml','<w:numbering xmlns:w="'+ns+'"><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum></w:numbering>');
      zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
      const {blob}=await formatDocx(await zip.generateAsync({type:'arraybuffer'}),settings,2);
      async function check(data){
        const rows=Array.from({length:11},(_,i)=>({selected:true,name:'正文字型',expected:i===9?settings.cjk:settings.latin}));
        await auditDocumentFonts(data,settings,rows);
        return rows.slice(9).map(r=>r.status);
      }
      const scores=[await check(blob)];
      for(const part of ['word/document.xml','word/footer1.xml','word/numbering.xml']){
        const z=await JSZip.loadAsync(await blob.arrayBuffer());
        z.file(part,(await z.file(part).async('string')).replace('w:eastAsia="標楷體"','w:eastAsia="標楷體" w:eastAsiaTheme="minorEastAsia"'));
        scores.push(await check(await z.generateAsync({type:'blob'})));
      }
      return scores;
    });
    assert.deepEqual(results,[['符合','符合'],['不符','符合'],['不符','符合'],['不符','符合']]);
    console.log('Whole document fonts and theme overrides passed');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
