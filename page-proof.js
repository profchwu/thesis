import {collectDestinations,ledgerStart} from './measurement-bookmarks.js';
import {auditTables,diagramBelow,reportPositions} from './printed-locations.js';
const norm=s=>s.normalize('NFKC').replace(/[‐‑‒–—－]/g,'-').replace(/\s/g,'').toUpperCase();
const clean=s=>norm(s).replace(/[.…．·]{2,}/g,'');
function readPage(items,height){
  const lines=[];
  for(const t of items.filter(t=>t.str?.trim()).sort((a,b)=>b.transform[5]-a.transform[5]||a.transform[4]-b.transform[4])){
    const y=t.transform[5];let line=lines.at(-1);
    if(!line||Math.abs(line.y-y)>3){line={y,items:[]};lines.push(line);}
    line.items.push(t);
  }
  for(const l of lines)l.text=norm(l.items.sort((a,b)=>a.transform[4]-b.transform[4]).map(t=>t.str).join(''));
  const folios=lines.filter(l=>(l.y<height*.13||l.y>height*.87)&&/^(?:\d+|[IVXLCDM]+)$/.test(l.text));
  const number=folios.length===1?folios[0].text:'';
  const body=lines.filter(l=>l!==folios[0]||!number);
  return {number,folios,items,lines:body,text:body.map(l=>l.text).join('')};
}
export async function verifyPages(file,profile,{measurement=false}={}){
  const pdfjs=await import('./vendor/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',import.meta.url).href;
  const pdf=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
  const pages=[];
  let destinations=null;
  try{
    const auditItems={};let ledger=-1;
    for(let n=1;n<=pdf.numPages;n++){
      const p=await pdf.getPage(n),items=(await p.getTextContent()).items;
      if(measurement&&ledger<0&&items.some(t=>t.str.trim()===ledgerStart))ledger=n-1;
      if(ledger>=0)auditItems[n-1]=items;
      else pages.push(readPage(items,p.view[3]-p.view[1]));
    }
    if(measurement&&ledger>=0)destinations=await collectDestinations(pdf,ledger,auditItems);
  }
  finally{await pdf.destroy();}
  // Automatic proofs come directly from this run. The measurement ledger
  // links Word paragraphs to PDF pages even when glyph extraction differs.
  const internalProof=measurement&&destinations&&Object.keys(destinations.paragraphs).length>0;
  const manuscript=profile[31]?.identity||[];
  const full=pages.map(p=>p.text).join('');
  if(!internalProof&&(manuscript.length<3||!manuscript.every(t=>full.includes(norm(t)))))throw Error('PDF 的正文抽樣與排版檔無法對應，請選取這次輸出的論文 PDF。');
  const firstBody=pages.findIndex(p=>p.number==='1'&&p.lines.some(l=>/^(第[壹一1]章|緒論|CHAPTER1)/.test(l.text)));
  if(firstBody<0)throw Error('無法定位正文第一頁，請人工確認分節及頁碼。');
  const heads=['目錄','表目錄','圖目錄'].map(t=>pages.findIndex((p,i)=>i<firstBody&&p.lines.some(l=>l.text===t)));
  const result={};
  if(profile[28]?.value==='無 PAGE 欄位'&&pages[0].lines.some(l=>l.text.includes('大學'))){
    result[28]={pass:!pages[0].folios.length,detail:pages[0].folios.length?'封面頁邊出現獨立頁碼':'封面頁首頁尾未見頁碼，Word 封面無 PAGE 欄位',where:'PDF 第 1 頁上下頁邊、Word 封面節'};
  }
  for(const [i,id] of [31,32,33].entries()){
    if(profile[id]?.value!=='目錄與對應頁碼')continue;
    const begin=heads[i],end=Math.min(firstBody,...heads.filter(n=>n>begin));
    const directory=begin<0?'':clean(pages.slice(begin,end).map(p=>p.text).join(''));
    const targets=profile[id].targets||[],bad=[],chapters=[],entries=[],verifiedFigures=new Set();
    for(const [targetIndex,target] of targets.entries()){
      const title=clean(target);
      const index=directory.indexOf(title);
      const m=index<0?null:directory.slice(index+title.length).match(/^(\d+|[IVXLCDM]+)/);
      let pageNo=m?.[1], matches=pages.filter((p,n)=>p.number===pageNo&&(n<begin||n>=firstBody)&&clean(p.text).includes(title));
      // A continued table repeats its title. Prefer the measured bookmark
      // on the original heading to a cached directory number on the continuation.
      const paragraph=profile[id].targetParagraphs?.[targetIndex];
      const leaf=destinations?.paragraphs[paragraph];
      const anchored=(leaf<begin||leaf>=firstBody)?pages[leaf]:null;
      // Word may suppress the first folio of the abstract section.
      if(id===31&&title==='摘要'&&anchored&&!anchored.number&&leaf<begin&&
          anchored.lines.some(line=>line.text===title)&&pages[leaf+1]?.number==='II'){
        pageNo='I';matches=[anchored];
      }
      if(title&&anchored?.number&&clean(anchored.text).includes(title)){
        pageNo=anchored.number;matches=[anchored];
      }
      if(title&&matches.length!==1){
        // The uploaded PDF can also have an old TOC. Look for a unique
        // printed heading in the actual thesis, excluding directory pages.
        const abstract=id===31&&['摘要','ABSTRACT'].includes(title);
        const candidates=pages.filter((p,n)=>{
          if(!p.number||(abstract?n>=begin:n<firstBody))return false;
          return p.lines.some((line,i)=>{
            let start=clean(line.text);
            if(id===31)start=start.replace(/^第[壹貳參肆伍一二三四五六七八九十0-9]+章/,'');
            if(!start)return false;
            if(start===title||clean(line.text)===title)return true;
            return title.startsWith(start)&&clean(p.lines.slice(i,i+5).map(l=>l.text).join('')).startsWith(title);
          });
        });
        if(candidates.length===1){matches=candidates;pageNo=candidates[0].number;}
      }
      if(!title||!pageNo||matches.length!==1)bad.push(target);else entries.push({title:target,page:pageNo,bookmark:profile[id].bookmarks?.[targetIndex]});
      if(id===33&&matches.length===1)verifiedFigures.add(title);
      if(id===31&&(/^(?:第[一二三四五六七八九十壹貳參肆伍\d]+章|緒論$|CHAPTER\d+)/.test(title)))chapters.push({target,ok:matches.length===1&&clean(matches[0].lines[0]?.text||'').includes(title),pageNo});
    }
    const where=begin>=0?'目錄 PDF 第 '+(begin+1)+'–'+end+' 頁':'前置目錄區';
    result[id]={entries,pass:targets.length>0&&!bad.length,detail:(targets.length-bad.length)+'/'+targets.length+' 筆目錄頁碼與實頁標題相符',where:where+(bad.length?'；待核對：'+bad.join('、'):'')};
    if(id===33&&profile[38]?.value==='圖在前，圖說在後'){
      const flow=profile[38].flow||[];
      const where=[],pending=[];
      for(const f of flow){
        const entry=entries.find(e=>clean(e.title)===clean(f.title));
        const page=entry&&pages.slice(firstBody).find(p=>p.number===entry.page);
        const loc=(entry?'正文第 '+entry.page+' 頁，':'')+f.where;
        const label=clean(f.title).match(/^圖\d+[-.]\d+/)?.[0]||f.title;
        if(entry)where.push(label+'（'+entry.page+'）');
        const leaf=pages.indexOf(page);
        const inline=f.inline&&(!destinations||destinations.paragraphs[f.inlineId]===leaf);
        if(!entry||!(inline||diagramBelow(f,page,destinations,leaf)))pending.push(loc);
      }
      const found=new Set(flow.map(f=>clean(f.title)));
      const missing=targets.filter(t=>!found.has(clean(t)));
      pending.push(...missing);
      const total=flow.length+missing.length;
      result[38]={pass:total>0&&!pending.length,detail:(total-pending.length)+'/'+total+' 個圖說通過圖下位置檢核',where:pending.length?pending.join('；'):'正文頁碼 '+where.join('、')};

    }
    if(id===31&&profile[34]?.value==='章首另頁'&&chapters.length){
      result[34]={pass:chapters.every(c=>c.ok),detail:chapters.filter(c=>c.ok).length+'/'+chapters.length+' 章標題位於頁首',where:chapters.map(c=>c.target+'（正文 '+(c.pageNo||'?')+'）').join('、')};
    }
  }
  if(profile[39]?.tables?.length){
    result[39]=auditTables(profile[39],pages,firstBody,result[32]?.entries,destinations);
  }
  Object.defineProperty(result,'positions',{value:reportPositions(pages,firstBody,heads,profile,result,destinations)});
  return result;
}
