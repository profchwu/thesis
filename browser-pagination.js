import {addMeasurementBookmarks} from './measurement-bookmarks.js';
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const url=name=>new URL('./vendor/pagination/'+name,import.meta.url).href;
const nodes=(p,k)=>Array.from(p.getElementsByTagNameNS(W,k));
const get=(p,k)=>p?.getAttributeNS(W,k);
const put=(p,k,v)=>p.setAttributeNS(W,'w:'+k,v);
const key=s=>s.normalize('NFKC').replace(/\s/g,'').toUpperCase();
const parse=s=>new DOMParser().parseFromString(s,'application/xml');
const serialize=d=>new XMLSerializer().serializeToString(d);
const zipBytes=z=>z.generateAsync({type:'uint8array',compression:'DEFLATE'});
const make=(d,k)=>d.createElementNS(W,'w:'+k);
const first=(p,k)=>Array.from(p.children).find(e=>e.namespaceURI===W&&e.localName===k);
const text=p=>nodes(p,'t').map(t=>t.textContent).join('');
function properties(p){
  let pr=first(p,'pPr');
  if(!pr){pr=make(p.ownerDocument,'pPr');p.prepend(pr);}
  return pr;
}
function pageBreak(p){
  const pr=properties(p);
  let br=first(pr,'pageBreakBefore');
  if(!br){
    br=make(p.ownerDocument,'pageBreakBefore');
    pr.insertBefore(br,Array.from(pr.children).find(n=>!['pStyle','keepNext','keepLines'].includes(n.localName))||null);
  }
  put(br,'val','1');
}
function flowReferenceGroups(doc){
  let inReferences=false,hasChinese=false;
  for(const p of nodes(doc,'body')[0].children){
    if(p.localName!=='p')continue;
    const title=key(text(p));
    if(/^(?:參考文獻|參考書目|REFERENCES|BIBLIOGRAPHY)$/.test(title))inReferences=true;
    if(!inReferences)continue;
    if(/^(?:附錄|APPENDIX)/.test(title))break;
    if(/^(?:[一1][、.])?中文部[分份]$/.test(title))hasChinese=true;
    if(!hasChinese||!/^(?:[二2][、.])?英文部[分份]$/.test(title))continue;
    const previous=p.previousElementSibling;
    if(previous?.localName!=='p'||nodes(previous,'sectPr').length)return false;
    const onlyBreak=Array.from(previous.children).every(n=>n.localName==='pPr'||
      n.localName==='r'&&Array.from(n.children).every(r=>r.localName==='rPr'||r.localName==='br'&&get(r,'type')==='page'));
    const breaks=onlyBreak?nodes(previous,'br'):[];
    const before=first(first(p,'pPr')||p,'pageBreakBefore');
    for(const br of breaks)br.remove();
    before?.remove();
    return !!(breaks.length||before);
  }
  return false;
}
function chapterBlocks(doc,bodyStart,includeReferences=false){
  const blocks=Array.from(nodes(doc,'body')[0].children);
  const start=blocks.indexOf(nodes(doc,'p')[bodyStart]);
  if(start<0)return [];
  const body=blocks.slice(start);
  const end=body.findIndex(p=>p.localName==='p'&&(/^(?:附錄|APPENDIX)/i.test(key(text(p)))||!includeReferences&&/^(?:參考文獻|參考書目|REFERENCES|BIBLIOGRAPHY)$/i.test(key(text(p)))));
  return end<0?body:body.slice(0,end);
}
// Paired 12-point, 1.5-spaced CJK lines measure 23.4 pt in desktop Word
// with DFKai-SB and 25.8 pt with the bundled Noto fallback in the renderer.
// Scale only the measurement copy. The downloaded Word retains school spacing.
async function calibrateTextMeasurement(doc,bodyStart,includeReferences,tracked,illustratedProse,manualFlow){
  const {tableChapters}=await import('./table-flow.js');
  const blocks=tableChapters(doc,new Set());
  const nodesById=tracked?.length||illustratedProse?.length?nodes(doc,'p'):[];
  const measured=new Set((tracked||[]).map(id=>nodesById[id-1]));
  const illustrated=new Set((illustratedProse||[]).map(id=>nodesById[id-1]));
  if(Number.isInteger(bodyStart)){
    for(const p of chapterBlocks(doc,bodyStart,includeReferences))if(p.localName==='p')blocks.add(p);
  }
  if(manualFlow){
    for(const table of nodes(doc,'tbl')){
      if(!table.nextElementSibling||!/^\(?續下頁\)?$/.test(key(text(table.nextElementSibling))))continue;
      for(const p of nodes(table,'p')){
        if(blocks.has(table))continue;
        const spacing=first(first(p,'pPr')||p,'spacing');
        if(get(spacing,'lineRule')==='auto'&&get(spacing,'line')==='360')put(spacing,'line','327');
      }
    }
  }
  let lastTable;
  if(manualFlow)lastTable=chapterBlocks(doc,bodyStart).findLast(p=>p.localName==='tbl');
  for(const block of blocks){
    for(const p of block.localName==='p'?[block]:nodes(block,'p')){
      if(nodes(p,'drawing').length||!/[\u3400-\u9fff]/.test(text(p)))continue;
      const families=nodes(p,'rFonts').map(f=>get(f,'eastAsia')).filter(Boolean);
      if(!families.length||!families.every(f=>/^(?:標楷體|DFKai-SB)$/i.test(f)))continue;
      // With 12-point tracked Kai text, the Noto proof fits about 1–2
      // fewer characters per full line. Correct the fallback copy only.
      if(illustrated.has(p)){
        // Compensate for the wider fallback glyphs when measuring flowing
        // Kai prose before a chapter-ending illustration.
        for(const run of nodes(p,'r')){
          const pr=first(run,'rPr');
          if(!pr||first(pr,'spacing')||!nodes(run,'t').length)continue;
          const afterTables=lastTable&&(lastTable.compareDocumentPosition(p)&4);
          const tracking=make(doc,'spacing');
          const adjustment=afterTables?'-8':'-9';
          const tail=p.nextElementSibling;
          const chapterEnd=tail?.localName==='p'&&/^第.{1,4}章/.test(key(text(tail)));
          put(tracking,'val',manualFlow?adjustment:chapterEnd?'-22':'-12');
          pr.append(tracking);
        }
      }
      if(measured.has(p)){
        for(const run of nodes(p,'r')){
          const pr=first(run,'rPr'),tracking=pr&&first(pr,'spacing');
          if(get(tracking,'val')==='-5')put(tracking,'val','-15');
        }
      }
      const spacing=first(first(p,'pPr')||p,'spacing'),line=Number(get(spacing,'line'));
      if(get(spacing,'lineRule')==='auto'&&line>=240)put(spacing,'line',Math.round(line*23.4/25.8));
    }
  }
}
async function measurementCopy(bytes,inlineTables,audit){
  const z=await JSZip.loadAsync(bytes);
  for(const part of ['word/document.xml','word/styles.xml']){
    if(!z.file(part))continue;
    const d=parse(await z.file(part).async('string'));
    if(inlineTables)for(const f of nodes(d,'tblpPr'))f.remove();
    if(audit&&part==='word/document.xml')await calibrateTextMeasurement(d,audit?.bodyStart,audit?.includeReferences,audit?.tracked,audit?.illustratedProse,audit?.manualFlow);
    for(const f of nodes(d,'rFonts')){
      for(const [k,family] of [['ascii','Tinos'],['hAnsi','Tinos'],['eastAsia','Noto Serif TC']]){
        if(f.hasAttributeNS(W,k)){put(f,k,family);f.removeAttributeNS(W,k+'Theme');}
      }
    }
    if(audit&&part==='word/document.xml')addMeasurementBookmarks(d);
    z.file(part,serialize(d));
  }
  return zipBytes(z);
}
async function render(bytes,fonts,inlineTables,audit=false,timeout=180000){
  const {WorkerBrowserConverter,createWasmPaths}=await import('./vendor/pagination/browser.js');
  const converter=new WorkerBrowserConverter({...createWasmPaths(url('')),browserWorkerJs:url('browser.worker.global.js'),
    fonts:fonts.map(f=>({filename:f.filename,data:f.data.slice(0)}))});
  let timer;
  const timed=(work,limit,message)=>Promise.race([
    work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),limit);})
  ]);
  try{
    audit?.progress?.('正在啟動分頁引擎…');
    await timed(converter.initialize(),180000,'載入分頁引擎逾時，請確認網路連線。');
    clearTimeout(timer);
    const data=await measurementCopy(bytes,inlineTables,audit);
    audit?.progress?.('正在計算 Word 實頁與圖表位置…');
    const result=await timed(converter.convert(data,{outputFormat:'pdf'},'thesis.docx'),
      timeout,'分頁引擎逾時，無法確認這份稿件的頁碼。');
    return new Blob([result.data],{type:'application/pdf'});
  }finally{
    clearTimeout(timer);
    // Discard the dedicated WASM heap, including when a conversion times out.
    converter.worker?.terminate();
  }
}
async function placePageStarts(doc,bodyStart,pdfFile){
  const pdfjs=await import('./vendor/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',import.meta.url).href;
  const pdf=await pdfjs.getDocument({data:new Uint8Array(await pdfFile.arrayBuffer()),isEvalSupported:false}).promise;
  try{
    const blocks=Array.from(nodes(doc,'body')[0].children);
    const body=nodes(doc,'p')[bodyStart],from=blocks.indexOf(body);
    if(from<0)throw Error('找不到正文起點，請核對正文起始段落。');
    const labels=blocks.map(p=>p.localName==='p'?key(text(p)).slice(0,34):'');
    const opening=labels.slice(from+1).find(s=>s.length>=20);
    let inBody=false,prior=from-1,lastPosition=null;
    for(let n=1;n<=pdf.numPages;n++){
      const page=await pdf.getPage(n),items=(await page.getTextContent()).items;
      const chunks=items.map(t=>key(t.str||'')),pageText=chunks.join('');
      if(!inBody&&(/^1(?:第[一壹1]章|CHAPTER(?:1|ONE)|緒論)/.test(pageText)||
        (opening&&labels[from]&&pageText.includes(labels[from])&&pageText.includes(opening))))inBody=true;
      if(!inBody)continue;
      const height=page.view[3]-page.view[1],offsets=[];
      let total=0;
      for(const s of chunks){offsets.push(total);total+=s.length;}
      let lastOffset=-1;
      for(let i=Math.max(from,prior+1);i<blocks.length;i++){
        if(labels[i].length<5)continue;
        const at=pageText.indexOf(labels[i],lastOffset+1);
        if(at<0)continue;
        const item=items[offsets.findLastIndex(offset=>offset<=at)];
        if(!item?.transform)continue;
        // Reserve space for different Word line metrics and caption reflow.
        const position=n+(.915*height-item.transform[5])/(.82*height);
        if(lastPosition!==null&&position-lastPosition>3&&i-prior>20)continue;
        lastOffset=at;prior=i;
        if(lastPosition===null){lastPosition=position;continue;}
        if(position-lastPosition<.61)continue;
        lastPosition=position;
        const p=blocks[i],q=p.previousElementSibling;
        pageBreak(q?.localName==='p'&&nodes(q,'drawing').length&&nodes(q,'keepNext').length?q:p);
      }
    }
    if(!inBody)throw Error('分頁引擎無法定位正文第一頁。');
  }finally{await pdf.destroy();}
}
function stabilizeObjects(doc,bodyStart){
  const body=nodes(doc,'body')[0],blocks=Array.from(body.children);
  const from=blocks.indexOf(nodes(doc,'p')[bodyStart]);
  const content=blocks.slice(from);
  for(const block of content){
    if(block.localName==='tbl')for(const floating of nodes(block,'tblpPr'))floating.remove();
  }
  for(const p of content){
    const tbl=p.previousElementSibling;
    if(p.localName!=='p'||get(first(properties(p),'pageBreakBefore'),'val')!=='1'||tbl?.localName!=='tbl'||!nodes(tbl,'drawing').length||!/^圖\s*\d/.test(text(p).trim()))continue;
    let spacer=tbl.previousElementSibling;
    if(spacer?.localName!=='p'||text(spacer).trim()){spacer=make(doc,'p');tbl.before(spacer);}
    first(properties(p),'pageBreakBefore').remove();pageBreak(spacer);
    const pr=properties(spacer),spacing=first(pr,'spacing')||make(doc,'spacing');
    put(spacing,'lineRule','exact');put(spacing,'line','20');if(!spacing.parentNode)pr.append(spacing);
  }
  let afterObject=false;
  for(const p of content){
    const pr=first(p,'pPr'),br=pr&&first(pr,'pageBreakBefore');
    if(br&&get(br,'val')!=='0')afterObject=false;
    if(p.localName==='tbl'||nodes(p,'drawing').length)afterObject=true;
    if(afterObject&&pr&&get(first(pr,'pStyle'),'val')?.startsWith('ThesisIndexM')&&/^第[一二三四五六七八九十0-9]+節/.test(text(p).trim())){
      pageBreak(p);afterObject=false;
    }
  }
  for(const p of content){
    const br=p.localName==='p'&&first(properties(p),'pageBreakBefore');
    if(!br||get(br,'val')==='0')continue;
    for(let q=p.previousElementSibling;q?.localName==='p';q=p.previousElementSibling){
      if(Array.from(q.children).some(n=>n.localName!=='pPr')||nodes(q,'sectPr').length)break;
      q.remove();
    }
  }
}
// Empirical single-spacing and tracking for the Kai -> Noto proof.
// Units are 240ths of a line and twentieths of a point. Grid fragments
// below 5 pt come from merged columns, not actual text columns.
function conferenceTableMetrics(table){
  const grid=nodes(table,'gridCol'),cols=grid.length;
  const cells=nodes(table,'tc'),short=cells.every(c=>text(c).length<=10);
  const fragments=grid.filter(c=>Number(get(c,'w'))<100).length;
  if(short&&(cols===6||cols===7))return [204,-9];
  if(cols===7&&nodes(table,'tblHeader').length)return [224,-9];
  if(fragments>=4)return [279,0];
  if(fragments===3)return [202,0];
  if(cols<9&&nodes(table,'p').length>cells.length*1.3)return [236,-9];
  if(cols>12)return [208,0];
  if(cols>10)return [230,0];
  if(cols>=9)return [220,0];
  return [cols===8?230:211,-9];
}

function calibrateConferenceProof(doc){
  const metrics=new Map(nodes(doc,'tbl').map(t=>[t,conferenceTableMetrics(t)]));
  let section='front';
  for(const p of nodes(doc,'p')){
    const pr=first(p,'pPr');if(!pr)continue;
    const sp=first(pr,'spacing'),table=p.closest('tbl');
    const t=key(text(p)),instructions=nodes(p,'instrText');
    if(!table&&!instructions.length){
      if(t==='目錄')section='contents';
      else if(t==='參考文獻')section='references';
      else if(t.startsWith('附錄'))section='appendix';
      else if(/^第.{1,3}章/.test(t))section='body';
    }
    if(instructions.some(n=>/\bPAGEREF\b/.test(n.textContent))){
      for(const tab of nodes(pr,'tab'))if(get(tab,'val')==='right')put(tab,'pos',Math.round(get(tab,'pos')*.93));
    }
    if(get(sp,'lineRule')!=='auto'||get(sp,'line')!=='240')continue;

    const sections={front:[240,0],contents:[150,-6],body:[232,-9],references:[220,-9],appendix:[212,-9]};
    const [line,tracking]=table&&section!=='appendix'?metrics.get(table):sections[section];
    put(sp,'line',line);
    for(const r of nodes(p,'r')){
      const prop=first(r,'rPr'),x=prop&&first(prop,'spacing');
      if(x)put(x,'val',tracking);
    }
  }
}

// Fetch the four public assets concurrently. The service worker reads the
// compressed engine files from this cache when the converter starts.
export async function conferencePreview(blob,progress,measure=false){
  const fonts=await loadPaginationAssets(progress);
  progress('正在量測研討會版面及末頁兩欄…');
  // Only adjust the substitute font in the browser proof. The DOCX keeps
  // its original Kai glyph metrics and character spacing.
  const z=await JSZip.loadAsync(await blob.arrayBuffer());
  const d=parse(await z.file('word/document.xml').async('string'));
  for(const r of nodes(d,'r')){
    const pr=first(r,'rPr');
    if(!pr||first(pr,'spacing')||!['標楷體','DFKai-SB'].includes(get(first(pr,'rFonts'),'eastAsia'))||!/[一-鿿]/.test(text(r)))continue;
    const track=make(d,'spacing');put(track,'val','-9');pr.append(track);
  }

  let merged=false;
  // Empty two-column sections between adjacent full-width tables create
  // phantom pages in the fallback renderer. Leave Word's sections intact.
  const body=nodes(d,'body')[0];
  let last,empty=true;
  for(const block of Array.from(body.children)){
    const sect=first(first(block,'pPr')||block,'sectPr');
    if(block.localName==='tbl'||text(block).trim()||nodes(block,'drawing').length)empty=false;
    if(!sect)continue;
    if(empty&&last&&get(first(sect,'cols'),'num')==='2'&&get(first(last,'cols'),'num')==='1'&&get(first(sect,'type'),'val')==='continuous'){
      last.remove();sect.remove();merged=true;
    }
    last=sect;empty=true;
  }
  // Word and the fallback font break very differently in narrow merged
  // cells. Only calibrate the proof, never the submitted DOCX.
  if(merged&&nodes(d,'rFonts').some(f=>['標楷體','DFKai-SB'].includes(get(f,'eastAsia')))){
    calibrateConferenceProof(d);
  }
  if(measure)addMeasurementBookmarks(d);
  z.file('word/document.xml',serialize(d));
  const bytes=await zipBytes(z);
  try{return await render(bytes,fonts,false,false,45000)}
  catch(error){
    if(!error.message.includes('逾時'))throw error;
    progress('量測逾時，正在重新啟動分頁引擎…');
    return render(bytes,fonts,false,false,120000);
  }
}
async function loadPaginationAssets(progress){
  const files=['NotoSerifTC.ttf','Tinos-Regular.ttf','soffice.wasm.gz','soffice.data.gz'];
  let cache;
  try{cache=await caches.open('thesis-pagination-assets-v1');}catch{/* Storage disabled */}
  const stored=await Promise.all(files.map(name=>cache?.match(url(name)).catch(()=>null)));
  const received=files.map(()=>0);
  const hits=stored.filter(Boolean).length;
  let lastUpdate=0;
  function update(){
    const now=performance.now();
    if(now-lastUpdate<180)return;
    lastUpdate=now;
    const mb=received.reduce((sum,n)=>sum+n,0)/1000000;
    progress('引擎與字型已讀取 '+mb.toFixed(1)+' MB，快取命中 '+hits+' / 4 個檔案');
  }
  async function prepare(name,index){
    const font=name.endsWith('.ttf');
    if(stored[index])return font?{filename:name,data:await stored[index].arrayBuffer()}:null;
    if(!cache&&!font)return null;
    const address=url(name);
    for(let attempt=0;attempt<2;attempt++){
      const controller=new AbortController();
      let timeout;
      function watchdog(){
        clearTimeout(timeout);
        timeout=setTimeout(()=>controller.abort(),30000);
      }
      try{
        watchdog();
        received[index]=0;
        const response=await fetch(address,{signal:controller.signal});
        if(!response.ok||!response.body)throw Error('HTTP '+response.status);
        const reader=response.body.getReader(),chunks=[];
        while(true){
          const {done,value}=await reader.read();
          if(done)break;
          watchdog();
          chunks.push(value);received[index]+=value.byteLength;update();
        }
        const data=new Blob(chunks,{type:response.headers.get('Content-Type')||'application/octet-stream'});
        const header=new Uint8Array(await data.slice(0,4).arrayBuffer());
        const valid=font?(header[0]===0&&header[1]===1):(header[0]===31&&header[1]===139);
        if(!valid)throw Error('檔案格式錯誤');
        if(cache){
          try{await cache.put(address,new Response(data));}catch{/* The worker can still fetch the asset. */}
        }
        return font?{filename:name,data:await data.arrayBuffer()}:null;
      }catch(error){
        if(attempt)throw Error('無法載入 '+name+'，請確認網路連線後重試。');
        progress('正在重新下載 '+name+'…');
      }finally{clearTimeout(timeout);}
    }
  }
  progress(hits===4?'已從本機快取找到引擎與字型，正在準備分頁…':'正在載入分頁資源，首次約 95 MB…');
  const assets=await Promise.all(files.map(prepare));
  return assets.filter(Boolean);
}

// Leave a line of tolerance at a forced boundary. Kai and the browser
// fallback disagree on line wrapping near the bottom of dense table pages.
async function balanceBoundaries(doc,layout,proof,illustrated){
  const ids=new Map(nodes(doc,'p').map((p,i)=>[p,i+1]));
  const pages=new Map();
  for(const p of nodes(doc,'body')[0].children){
    if(p.localName!=='p')continue;
    const n=layout.paragraphs[ids.get(p)];
    if(!Number.isInteger(n))continue;
    if(!pages.has(n))pages.set(n,[]);
    pages.get(n).push(p);
  }
  const pdfjs=await import('./vendor/pdf.mjs');
  const pdf=await pdfjs.getDocument({data:new Uint8Array(await proof.arrayBuffer()),isEvalSupported:false}).promise;
  let changed=false;
  try{
    for(const [n,group] of pages){
      const last=group.at(-1),id=ids.get(last),next=last.nextElementSibling;
      if(next?.localName!=='p'||get(first(first(next,'pPr')||next,'pageBreakBefore'),'val')!=='1'||text(last).length<40)continue;
      if(layout.ends[id]===n+1&&layout.short.has(n+1)&&/^第.{1,4}章/.test(key(text(next)))&&!pages.has(n+1)){
        const h=group.findLastIndex(p=>/^第.{1,4}節/.test(key(text(p))));
        if(h>0&&group[h].previousElementSibling?.previousElementSibling?.localName==='tbl'){
          for(const p of group.slice(h+1))if(text(p).length>=35)illustrated.add(p);
          changed=true;
        }
      }
      if(layout.ends[id]!==n||!group.some(p=>p.nextElementSibling?.localName==='tbl')||
          get(first(first(group[0],'pPr')||group[0],'pageBreakBefore'),'val')!=='1')continue;
      const page=await pdf.getPage(n+1);
      const bottom=Math.min(...(await page.getTextContent()).items.filter(t=>t.str.trim()&&t.transform[5]>58).map(t=>t.transform[5]));
      if(bottom>80)continue;
      for(const p of group){
        if(text(p).length<40||nodes(p,'drawing').length||nodes(p,'instrText').length||/^[圖表]\d|^第.{1,4}[節章]/.test(key(text(p))))continue;
        const fonts=nodes(p,'rFonts').map(f=>get(f,'eastAsia')).filter(Boolean);
        if(!fonts.length||!fonts.every(f=>/^(標楷體|DFKai-SB)$/i.test(f)))continue;
        for(const run of nodes(p,'r')){
          const pr=first(run,'rPr');
          if(!pr||first(pr,'spacing')||!nodes(run,'t').length)continue;
          const s=make(doc,'spacing');put(s,'val',text(p).length>400?'-16':'-10');
          pr.insertBefore(s,Array.from(pr.children).find(e=>/^(w|kern|position|sz|szCs|highlight|u|lang|vertAlign)$/.test(e.localName))||null);
          changed=true;
        }
      }
    }
  }finally{await pdf.destroy();}
  return changed;
}
export async function paginateWord(blob,bodyStart,progress,checkContinuation=false,profile={},settings){
  if(!globalThis.crossOriginIsolated)throw Error('瀏覽器尚未啟用分頁引擎。請重新載入本頁後重試。');
  const fonts=await loadPaginationAssets(progress);
  const bytes=new Uint8Array(await blob.arrayBuffer()),zip=await JSZip.loadAsync(bytes);
  const doc=parse(await zip.file('word/document.xml').async('string'));
  progress('正在瀏覽器量測正文與圖表…');
  // Authors may already have split their tables and placed explicit page
  // breaks. A second layer of inferred breaks pushes those fragments apart.
  const body=chapterBlocks(doc,bodyStart);
  const hasCuts=body.some(p=>p.localName==='p'&&/^表\d+[-.‐‑–—]\d+.*\(續\)/.test(key(text(p))));
  const hasNotices=body.some(p=>p.localName==='p'&&/^\(?續下頁\)?$/.test(key(text(p))));
  if(checkContinuation&&hasCuts&&hasNotices&&body.some(p=>nodes(p,'br').some(br=>get(br,'type')==='page'))){
    progress('已找到原稿的續表與換頁，正在依原有分段量測目錄、圖表與頁碼…');
    const changes=[];
    // A wide matrix in a section of its own may exceed portrait margins.
    // Rotate only when the full grid fits the landscape text area.
    let section=[];
    for(const block of body){
      section.push(block);
      const sect=first(first(block,'pPr')||block,'sectPr');
      if(!sect)continue;
      const tables=section.filter(b=>b.localName==='tbl');
      const isolated=section.every(b=>b.localName==='tbl'||!key(text(b))||/^(表\d|資料來源|[*＊]|註|\(續下頁\))/.test(key(text(b))));
      section=[];
      if(!isolated||!tables.length||tables.length>1&&!tables.every(t=>nodes(first(t,'tblGrid')||t,'gridCol').length>=14))continue;
      const size=first(sect,'pgSz'),margin=first(sect,'pgMar');
      const w=Number(get(size,'w')),h=Number(get(size,'h'));
      const width=nodes(first(tables[0],'tblGrid')||tables[0],'gridCol').reduce((sum,col)=>sum+Number(get(col,'w')),0);
      const total=width+Number(get(margin,'left'))+Number(get(margin,'right'));
      if(size&&margin&&w>0&&total>w&&total<=h){
        // Release minimum row heights without reducing text or clipping cells.
        for(const height of nodes(tables[0],'trHeight')){
          if(get(height,'hRule')!=='exact')height.remove();
        }
        for(const matrix of tables){
          const cols=nodes(first(matrix,'tblGrid')||matrix,'gridCol');
          if(cols.length<14)continue;
          const mp=first(matrix,'tblPr');
          if(!mp||first(mp,'tblCellMar'))continue;
          // Negative indents can paint the header across adjacent columns.
          // Let Word wrap the label inside its own cell at the required size.
          for(const row of nodes(matrix,'tr').slice(0,2)){
            for(const p of nodes(row,'p')){
              const ind=nodes(p,'ind')[0];
              if(!ind)continue;
              for(const k of ['left','right','leftChars','rightChars']){
                if(Number(get(ind,k))<0)put(ind,k,0);
              }
            }
          }
          const margins=make(doc,'tblCellMar');
          for(const side of ['left','right']){
            const margin=make(doc,side);put(margin,'type','dxa');put(margin,'w','12');margins.append(margin);
          }
          mp.insertBefore(margins,first(mp,'tblLook')||null);
          // Reserve sufficient width for the text labels in the first two
          // columns of a square correlation matrix without shrinking numbers.
          const w=cols.map(c=>Number(get(c,'w')));
          if(w[1]>w[2]*2&&w.slice(2).every(n=>n===w[2])&&w[2]>=790){
            const narrow=Math.floor((width-770-1980)/(cols.length-2));
            if(narrow<780)continue;
            const widths=[770,width-770-narrow*(cols.length-2),...w.slice(2).map(()=>narrow)];
            cols.forEach((c,j)=>put(c,'w',widths[j]));
            for(const row of nodes(matrix,'tr')){
              let start=0;
              for(const cell of Array.from(row.children).filter(n=>n.localName==='tc')){
                const cp=first(cell,'tcPr'),span=Number(get(first(cp,'gridSpan'),'val')||1);
                const cw=first(cp,'tcW');
                if(cw&&get(cw,'type')==='dxa')put(cw,'w',widths.slice(start,start+span).reduce((a,b)=>a+b,0));
                start+=span;
              }
            }
          }
        }
        // Keep numeric columns legible within an existing fixed line box.
        for(const run of nodes(tables[0],'r')){
          const pr=first(run,'rPr');
          if(!pr||first(pr,'sz')||!first(run,'t'))continue;
          const size=make(doc,'sz');put(size,'val','20');pr.append(size);
        }
        changes.push('獨立寬表轉橫式，保留已指定的表格字級：'+key(text(tables[0].previousElementSibling)).slice(0,42));
        put(size,'w',h);put(size,'h',w);put(size,'orient','landscape');
      }
    }
    const tableNumber=p=>p?.localName==='p'&&key(text(p)).match(/^表\d+[-.‐‑–—]\d+/)?.[0];
    for(const table of body){
      if(table.localName!=='tbl')continue;
      const caption=table.previousElementSibling,notice=table.nextElementSibling;
      const id=tableNumber(caption);
      if(id&&notice?.localName==='p'&&!notice.textContent.trim()&&!nodes(notice,'drawing').length&&
          tableNumber(notice.nextElementSibling)===id&&/\(續\)$/.test(key(text(notice.nextElementSibling)))&&
          !nodes(notice,'sectPr').length&&!nodes(notice,'br').length){
        const run=make(doc,'r'),label=make(doc,'t');
        const fonts=nodes(caption,'r').map(r=>nodes(r,'rFonts')[0]).find(f=>get(f,'eastAsia'));
        if(fonts){const pr=make(doc,'rPr');pr.append(fonts.cloneNode(true));run.append(pr);}
        changes.push(id+' 補入續下頁提示');
        label.textContent='(續下頁)';run.append(label);notice.append(run);
      }
      // Give long decimal results room within a fixed, narrow column.
      const grid=first(table,'tblGrid'),pr=first(table,'tblPr');
      if(id&&grid&&pr&&get(first(pr,'tblLayout'),'type')==='fixed'&&!first(pr,'tblCellMar')&&
        nodes(grid,'gridCol').filter(c=>Number(get(c,'w'))<1000).length>=4&&
        nodes(table,'p').some(p=>/\d+\.\d{3}/.test(text(p)))){
        const margins=make(doc,'tblCellMar');
        for(const side of ['left','right']){
          const margin=make(doc,side);put(margin,'type','dxa');put(margin,'w','40');margins.append(margin);
        }
        pr.insertBefore(margins,first(pr,'tblLook')||null);
        changes.push(id+' 縮小窄欄表格的左右內距，減少數值斷行');
      }
      if(!id||!notice||!/^\(?續下頁\)?$/.test(key(text(notice))))continue;
      let next=notice.nextElementSibling;
      while(next?.localName==='p'&&!key(text(next)))next=next.nextElementSibling;
      if(!next||tableNumber(next)!==id)continue;
      if(next===notice.nextElementSibling&&!nodes(notice,'sectPr').length&&!nodes(notice,'br').length)pageBreak(next);
      const following=next.nextElementSibling;
      if(following?.localName!=='tbl')continue;
      const prior=caption.previousElementSibling;
      if(!/\(續\)$/.test(key(text(caption)))&&prior?.localName==='p'&&key(text(prior))&&
        !nodes(prior,'sectPr').length&&!nodes(prior,'br').length&&nodes(table,'tr').length>=10)pageBreak(caption);
      if(nodes(table,'tr').length<15)continue;
      // Keep a multi-row heading with its first data row on the same page.
      const rows=nodes(table,'tr');
      if(nodes(rows[0],'gridSpan').length){
        for(const row of rows.slice(0,2))for(const p of nodes(row,'p')){
          const pr=properties(p);
          let keep=first(pr,'keepNext');
          if(!keep){keep=make(doc,'keepNext');pr.insertBefore(keep,first(pr,'pStyle')?.nextSibling||pr.firstChild);}
          put(keep,'val','1');
        }
      }
    }
    // Avoid an isolated manual break flowing onto an empty page before
    // a section heading. A break on the heading has the same intent.
    for(const p of body){
      if(p.localName!=='p'||!/^第.{1,4}節/.test(key(text(p))))continue;
      const q=p.previousElementSibling;
      if(q?.localName!=='p'||key(text(q))||nodes(q,'sectPr').length||nodes(q,'drawing').length)continue;
      const breaks=nodes(q,'br').filter(b=>get(b,'type')==='page');
      if(breaks.length===1){
        breaks[0].remove();pageBreak(p);
        if(!Array.from(q.querySelectorAll('*')).some(n=>n.namespaceURI!==W||/^(?:bookmark|comment|fld|instr|del|ins$|pict|object|sym|footnote|endnote|tab$)/.test(n.localName)))q.remove();
      }
    }
    const lastSection=body.findLast(p=>p.localName==='p'&&/^第.{1,4}節/.test(key(text(p))));
    for(const heading of body){
      if(heading.localName!=='p'||!/^第.{1,4}節/.test(key(text(heading))))continue;
      const lead=heading.nextElementSibling;
      // Keep a short opening paragraph of the closing section together
      // so the heading cannot be stranded with only a line or two.
      const closing=heading===lastSection&&profile?.[39]?.tableFonts?.cjk;
      if(lead?.localName==='p'&&key(text(lead)).length>=50&&key(text(lead)).length<=(closing?240:200)&&!nodes(lead,'drawing').length){
        const pr=properties(lead);
        if(!first(pr,'keepLines')&&lead.nextElementSibling?.localName==='p'&&(closing||/^[一壹1][、.]/.test(key(text(lead.nextElementSibling))))){
          const keep=make(doc,'keepLines');
          pr.insertBefore(keep,Array.from(pr.children).find(n=>!['pStyle','keepNext'].includes(n.localName))||null);
        }
      }
      const source=heading.previousElementSibling,caption=source?.previousElementSibling;
      if(source&&caption&&/^資料來源/.test(key(text(source)))&&/^圖\d/.test(key(text(caption))))pageBreak(heading);
    }
    zip.file('word/document.xml',serialize(doc));
    const prepared=await zipBytes(zip);
    const illustratedProse=nodes(doc,'p').flatMap((p,i)=>
      i>=bodyStart&&p.parentElement.localName==='body'&&key(text(p)).length>=25?[i+1]:[]);
    const options={bodyStart,includeReferences:true,illustratedProse,manualFlow:true,progress};
    let proof;
    try{
      proof=await render(prepared,fonts,false,options,25000);
    }catch(error){
      if(!error.message.includes('分頁引擎逾時'))throw error;
      progress('分頁引擎未回應，正在重新啟動並重試一次…');
      options.progress=message=>progress('自動重試中 · '+message);
      proof=await render(prepared,fonts,false,options,120000);
    }
    return {changes,fittedCount:0,word:new Blob([prepared],{type:blob.type}),proof:new File([proof],'瀏覽器自動分頁.pdf',{type:'application/pdf'})};
  }
  const firstPass=await render(bytes,fonts,true);
  const protectedBreaks=new Set(nodes(doc,'p').filter(p=>{
    const br=first(p.firstElementChild||p,'pageBreakBefore');
    return br&&!['0','false','off'].includes(get(br,'val'));
  }));
  await placePageStarts(doc,bodyStart,firstPass);
  stabilizeObjects(doc,bodyStart);
  zip.file('word/document.xml',serialize(doc));
  let finalBytes=await zipBytes(zip);
  progress('正在核對三份目錄，將實頁寫回 Word…');
  let proof=await render(finalBytes,fonts,false);
  const {compactPages}=await import('./compact-pages.js');
  if(await compactPages(doc,proof,protectedBreaks)){
    zip.file('word/document.xml',serialize(doc));finalBytes=await zipBytes(zip);
    progress('正在重算合併短頁後的目錄與圖表位置…');
  }
  const {tableChapters,tidyTableSpacers,pinOverflowPages,trimPageEnds,flowClosingDiscussion}=await import('./table-flow.js');
  const dense=checkContinuation?tableChapters(doc,protectedBreaks):new Set();
  const referenceFlow=!!profile[40]?.continuousGroups&&flowReferenceGroups(doc);
  if(tidyTableSpacers(doc,dense,profile)||referenceFlow){
    zip.file('word/document.xml',serialize(doc));finalBytes=await zipBytes(zip);
  }
  const initialAudit=referenceFlow&&!checkContinuation?{bodyStart,includeReferences:true}:true;
  proof=await render(finalBytes,fonts,false,initialAudit);
  let fittedCount=0;
  if(checkContinuation){
    const {measureLayout}=await import('./measurement-bookmarks.js');
    const {measuredCuts}=await import('./continuation.js');
    let layout=await measureLayout(proof);
    const paragraphs=nodes(doc,'p');
    let moved=0;
    for(const [id,end] of Object.entries(layout.ends)){
      if(!Number.isInteger(layout.paragraphs[id])||layout.paragraphs[id]>=end||!layout.short.has(end))continue;
      const p=paragraphs[Number(id)-1];
      if(!p||p.parentElement.localName!=='body'||nodes(p,'drawing').length||nodes(p,'sectPr').length)continue;
      let next=p.nextElementSibling;
      while(next?.localName==='p'&&!nodes(next,'drawing').length&&!nodes(next,'sectPr').length){
        const br=first(properties(next),'pageBreakBefore');
        if(br&&get(br,'val')==='1'){
          if(!protectedBreaks.has(next)){br.remove();pageBreak(p);moved++;}
          break;
        }
        if(key(text(next)).length>25)break;
        next=next.nextElementSibling;
      }
    }
    async function measureChanges(mode=true){
      zip.file('word/document.xml',serialize(doc));
      finalBytes=await zipBytes(zip);
      proof=await render(finalBytes,fonts,false,mode);
      layout=await measureLayout(proof);
    }
    if(moved)await measureChanges();
    if(dense.size){
      progress('正在依版心高度合併密集圖表區，核對題注與表格位置…');
      const {packTablePages}=await import('./table-page-packing.js');
      if(await packTablePages(doc,proof,layout,protectedBreaks,pageBreak,dense)){
        trimPageEnds(dense,protectedBreaks);
        await measureChanges();
        const pinned=pinOverflowPages(doc,dense,layout,pageBreak);
        const reflowed=flowClosingDiscussion(dense,protectedBreaks);
        if(pinned||reflowed){
          trimPageEnds(dense,protectedBreaks);
          await measureChanges();
        }
        if(pinned&&await packTablePages(doc,proof,layout,protectedBreaks,pageBreak,dense,true)){
          trimPageEnds(dense,protectedBreaks);
          await measureChanges();
        }
      }
    }
    // Let prose flow between chapter, figure, section and author-defined breaks.
    let released=false;
    const chapterBody=chapterBlocks(doc,bodyStart);
    const flowSections=new Set();
    const illustratedProse=new Set();
    let sections=[],prose=[],hasObject=false;
    for(const p of chapterBody){
      const title=p.localName==='p'?key(text(p)):'';
      if(/^第.{1,4}章/.test(title)){sections=[];prose=[];hasObject=false;}
      if(!hasObject&&p.localName==='p'&&title.length>=25&&!nodes(p,'drawing').length)prose.push(p);
      if(!hasObject&&/^第.{1,4}節/.test(title))sections.push(p);
      if(p.localName==='tbl'||nodes(p,'drawing').length)hasObject=true;
      if(!/^圖\d/.test(title)||!p.previousElementSibling||!nodes(p.previousElementSibling,'drawing').length)continue;
      const next=p.nextElementSibling;
      if(next?.localName!=='p'||!/^第.{1,4}章/.test(key(text(next)))||
          get(first(first(next,'pPr')||next,'pageBreakBefore'),'val')!=='1')continue;
      if(sections.some(h=>!protectedBreaks.has(h)&&get(first(properties(h),'pageBreakBefore'),'val')==='1')){
        for(const h of sections)flowSections.add(h);
        for(const paragraph of prose)illustratedProse.add(paragraph);
      }
      // The following chapter already starts a page. Avoid an additional
      // page break at the end of the caption for the same chapter boundary.
      const last=nodes(p,'br').at(-1);
      if(last&&get(last,'type')==='page'&&!nodes(p,'t').some(t=>last.compareDocumentPosition(t)&4)){
        last.remove();released=true;
      }
    }
    // A single-row drawing and its caption already form a kept block.
    // Let that block use the remaining space above a generated page boundary.
    for(const table of chapterBody){
      if(table.localName!=='tbl'||dense.has(table)||nodes(table,'tc').length!==1||
          !nodes(table,'drawing').length||!nodes(table,'keepNext').some(k=>!['0','off','false'].includes(get(k,'val'))))continue;
      const spacer=table.previousElementSibling,caption=table.nextElementSibling;
      if(spacer?.localName!=='p'||protectedBreaks.has(spacer)||text(spacer).trim()||
          nodes(spacer,'sectPr').length||nodes(spacer,'br').length||
          caption?.localName!=='p'||protectedBreaks.has(caption)||!/^圖\d/.test(key(text(caption))))continue;
      const br=first(properties(spacer),'pageBreakBefore');
      if(get(br,'val')!=='1')continue;
      br.remove();released=true;
      const lead=spacer.previousElementSibling;
      if(lead?.localName==='p'&&key(text(lead)).length>=25)illustratedProse.add(lead);
    }
    for(const p of chapterBlocks(doc,bodyStart)){
      if(p.localName!=='p'||dense.has(p)||protectedBreaks.has(p)||!text(p).trim())continue;
      const pr=first(p,'pPr'),br=pr&&first(pr,'pageBreakBefore');
      if(get(br,'val')!=='1'||nodes(p,'drawing').length||nodes(p,'sectPr').length||nodes(p,'br').length)continue;
      const title=key(text(p));
      if(!flowSections.has(p)&&/^(?:第.{1,4}[章節]|[圖表]\d|參考文獻|附錄|APPENDIX|CHAPTER|REFERENCES)/i.test(title))continue;
      br.remove();released=true;
    }
    const illustratedIds=()=>nodes(doc,'p').flatMap((p,i)=>illustratedProse.has(p)?[i+1]:[]);
    const measureMode=()=>released||referenceFlow?{bodyStart,includeReferences:referenceFlow,illustratedProse:illustratedIds()}:true;
    if(released||referenceFlow)await measureChanges(measureMode());
    const {fitProseTails}=await import('./prose-tails.js');
    const fit=await fitProseTails(doc,chapterBlocks(doc,bodyStart),layout,proof,dense);
    const finalMode=()=>fittedCount?{bodyStart,includeReferences:referenceFlow,
      illustratedProse:illustratedIds(),tracked:nodes(doc,'p').flatMap((p,i)=>fit.paragraphs.has(p)?[i+1]:[])}:measureMode();
    if(fit.paragraphs.size){
      const old={proof,layout,finalBytes};
      fittedCount=fit.paragraphs.size;
      await measureChanges(finalMode());
      if(!(layout.pageCount<old.layout.pageCount)){
        fit.undo();fittedCount=0;
        ({proof,layout,finalBytes}=old);
      }
    }
    const cuts=measuredCuts(doc,layout.tables);
    if(cuts){
      const {applyMeasuredCuts}=await import('./engine.js');
      applyMeasuredCuts(doc,cuts,settings,bodyStart);
      zip.file('word/document.xml',serialize(doc));finalBytes=await zipBytes(zip);
      progress('正在核對分表後的頁末提示、下一頁表頭與最終目錄…');
      proof=await render(finalBytes,fonts,false,finalMode());
      layout=await measureLayout(proof);
    }
    if(dense.size&&await balanceBoundaries(doc,layout,proof,illustratedProse)){
      progress('正在複核圖表密集頁的末行與章末換頁…');
      released=true;
      await measureChanges(finalMode());
    }
  }
  return {fittedCount,word:new Blob([finalBytes],{type:blob.type}),proof:new File([proof],'瀏覽器自動分頁.pdf',{type:'application/pdf'})};
}
