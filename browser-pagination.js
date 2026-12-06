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
async function calibrateTextMeasurement(doc,bodyStart,includeReferences,tracked,illustratedProse){
  const {tableChapters}=await import('./table-flow.js');
  const blocks=tableChapters(doc,new Set());
  const nodesById=tracked?.length||illustratedProse?.length?nodes(doc,'p'):[];
  const measured=new Set((tracked||[]).map(id=>nodesById[id-1]));
  const illustrated=new Set((illustratedProse||[]).map(id=>nodesById[id-1]));
  if(Number.isInteger(bodyStart)){
    for(const p of chapterBlocks(doc,bodyStart,includeReferences))if(p.localName==='p')blocks.add(p);
  }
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
          const tracking=make(doc,'spacing');put(tracking,'val','-12');pr.append(tracking);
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
    if(audit&&part==='word/document.xml')await calibrateTextMeasurement(d,audit?.bodyStart,audit?.includeReferences,audit?.tracked,audit?.illustratedProse);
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
async function render(bytes,fonts,inlineTables,audit=false){
  const {WorkerBrowserConverter,createWasmPaths}=await import('./vendor/pagination/browser.js');
  const converter=new WorkerBrowserConverter({...createWasmPaths(url('')),browserWorkerJs:url('browser.worker.global.js'),
    fonts:fonts.map(f=>({filename:f.filename,data:f.data.slice(0)}))});
  let timer;
  try{
    const run=async()=>{
      await converter.initialize();
      const data=await measurementCopy(bytes,inlineTables,audit);
      const result=await converter.convert(data,{outputFormat:'pdf'},'thesis.docx');
      return new Blob([result.data],{type:'application/pdf'});
    };
    return await Promise.race([run(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('分頁引擎逾時，無法確認這份稿件的頁碼。')),180000);})]);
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
export async function paginateWord(blob,bodyStart,progress,checkContinuation=false,profile={}){
  if(!globalThis.crossOriginIsolated)throw Error('瀏覽器尚未啟用分頁引擎。請重新載入本頁後重試。');
  const loadFont=async filename=>{
    const res=await fetch(url(filename));if(!res.ok)throw Error('分頁字型載入失敗。');
    return {filename,data:await res.arrayBuffer()};
  };
  const fonts=await Promise.all(['NotoSerifTC.ttf','Tinos-Regular.ttf'].map(loadFont));
  const bytes=new Uint8Array(await blob.arrayBuffer()),zip=await JSZip.loadAsync(bytes);
  const doc=parse(await zip.file('word/document.xml').async('string'));
  progress('正在瀏覽器量測正文與圖表。首次使用需載入約 95 MB 的分頁引擎和字型…');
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
      applyMeasuredCuts(doc,cuts);
      zip.file('word/document.xml',serialize(doc));finalBytes=await zipBytes(zip);
      progress('正在核對分表後的頁末提示、下一頁表頭與最終目錄…');
      proof=await render(finalBytes,fonts,false,finalMode());
    }
  }
  return {fittedCount,word:new Blob([finalBytes],{type:blob.type}),proof:new File([proof],'瀏覽器自動分頁.pdf',{type:'application/pdf'})};
}
