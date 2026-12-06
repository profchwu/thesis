const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  const page=await browser.newPage();await page.goto('http://127.0.0.1:4186/');
  const states=await page.evaluate(async()=>{
   const {embedLinkedCharts}=await import('./chart-data.js');
   const states=[];
   for(const complete of [true,false]){
    const z=new JSZip(),warnings=[],changes=[];
    const c='http://schemas.openxmlformats.org/drawingml/2006/chart';
    const r='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    z.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
    z.file('word/charts/chart1.xml','<c:chartSpace xmlns:c="'+c+'" xmlns:r="'+r+'"><c:numRef><c:f>Original!B1</c:f>'+(complete?'<c:numCache><c:ptCount val="1"/><c:pt idx="0"><c:v>12</c:v></c:pt></c:numCache>':'')+'</c:numRef><c:externalData r:id="rId1"/></c:chartSpace>');
    const rp='word/charts/_rels/chart1.xml.rels';
    z.file(rp,'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" TargetMode="External" Type="'+r+'/oleObject" Target="file:///missing.xlsx"/></Relationships>');
    await embedLinkedCharts(z,changes,warnings);
    await embedLinkedCharts(z,changes,warnings);
    states.push([z.file(/^word\/embeddings\/.*\.xlsx$/).length,(await z.file(rp).async('string')).includes('TargetMode="External"'),warnings.length>0]);
   }
   return states;
  });
  assert.deepEqual(states,[[1,false,false],[0,true,true]]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
