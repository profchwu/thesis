const norm=s=>String(s||'').normalize('NFKC').replace(/[‐‑‒–—－]/g,'-').replace(/\s/g,'').toUpperCase();
const pageRange=(a,b)=>a===b?a:a+'–'+b;
const pageLabel=p=>/^\d+$/.test(p)?'正文第 '+p+' 頁':'前置第 '+p+' 頁';
function range(pages,from,to){
  if(from<0||to<from)return '';
  const a=pages[from]?.number,b=pages[to]?.number;
  if(a&&b)return (/^\d+$/.test(a)?'正文第 ':'前置第 ')+pageRange(a,b)+' 頁';
  return from===0&&to===0?'封面第 1 頁（無印刷頁碼）':'檔案第 '+pageRange(from+1,to+1)+' 頁';
}
export function reportPositions(pages,firstBody,heads,profile,results,destinations){
  const chapterEntries=results[31]?.entries||[],abstractPage=chapterEntries.find(e=>norm(e.title)==='摘要')?.page;
  // The last anchor does not establish where desktop Word ends the appendix.
  // Only a supplied, final PDF establishes the exact last printed page.
  const bodyRange=destinations?range(pages,firstBody,firstBody)+'起至文末':range(pages,firstBody,pages.length-1);
  const pos={};
  for(let id=1;id<=40;id++){
    if(id<=5||id>=10&&id<=13)pos[id]=bodyRange;
    if(id>=6&&id<=9||id>=14&&id<=21||id===28)pos[id]=range(pages,0,0);
  }
  pos[22]='封面第 1 頁後、'+(abstractPage?pageLabel(abstractPage)+'摘要前':'摘要前');
  const abstracts=[pages.findIndex((p,i)=>i>0&&i<heads[0]&&p.lines.some(l=>norm(l.text)==='摘要')),pages.findIndex((p,i)=>i>0&&i<heads[0]&&p.lines.some(l=>norm(l.text)==='ABSTRACT'))];
  for(const [id,lo,hi] of [[23,abstracts[0],abstracts[0]],[24,abstracts[0],abstracts[1]-1],[25,abstracts[1],abstracts[1]],[26,abstracts[1],heads[0]-1],[27,abstracts[0],firstBody-1],[29,abstracts[0],firstBody-1],[30,firstBody,firstBody],[31,heads[0],heads[1]-1],[32,heads[1],heads[2]-1],[33,heads[2],firstBody-1]]){
    const r=range(pages,lo,hi);if(r)pos[id]=r;
  }
  for(const id of [23,24,25,26]){
    const m=profile[id]?.at?.match(/第 (\d+) 段/),page=m&&pages[destinations?.paragraphs[m[1]]];
    if(page?.number)pos[id]=pageLabel(page.number);
  }
  const match=t=>chapterEntries.find(e=>norm(e.title)===norm(t));
  for(const id of [34,35,36,37,40]){
    const at=profile[id]?.at||'',where=[];
    for(const m of at.matchAll(/第 (\d+) 段「([^」]+)」/g)){
      const e=match(m[2]),t=norm(m[2]);
      const hits=e?[]:pages.slice(firstBody).filter(p=>p.lines.some(l=>norm(l.text)===t));
      const n=pages[destinations?.paragraphs[m[1]]]?.number||e?.page||(hits.length===1?hits[0].number:null);
      if(n)where.push(pageLabel(n)+'（第 '+m[1]+' 段）');
    }
    if(where.length)pos[id]=where.join('、');
  }
  return pos;
}
function floatingAbove({parts,caption,id},page,cap,layout,leaf){
  // PDF coordinates grow upwards. Word offsets are measured down from the
  // paragraph. Use the printed baseline as an independent caption check.
  if(!layout||layout.paragraphs[id]!==leaf||!parts.length)return false;
  const top=layout.tops[id]-(caption?.offset||0);
  const size=Math.max(...cap.items.map(t=>t.height));
  if(!(size>0&&top>cap.y&&top-cap.y<=(caption?.height||2*size)+2))return false;
  return parts.every(({id,offset,height,labels})=>{
    if(layout.paragraphs[id]!==leaf)return false;
    const start=layout.tops[id]-offset,end=start-height;
    if(!(start>top&&end>=0))return false;
    const band=norm(page.items.filter(t=>t.transform[5]<=start+2&&t.transform[5]>=Math.max(top-1,end-2)).map(t=>t.str).join(''));
    // Groups may have transparent padding below the last visible shape.
    // In that case require all diagram text above the caption and an
    // independently positioned caption box. Never accept partial matches.
    const fits=end>=cap.y+size*.6;
    if(!labels.length)return fits;
    if(!band){
      // Some groups have no selectable PDF text. Do not accept their
      // geometry if their labels actually appear below the caption.
      const below=norm(page.items.filter(t=>t.transform[5]<cap.y-3).map(t=>t.str).join(''));
      return fits&&!labels.every(label=>below.includes(norm(label)));
    }
    if(!fits&&!(caption&&labels.length>=2&&end>=cap.y-height*.05))return false;
    return labels.every(label=>band.includes(norm(label)));
  });
}
export function diagramBelow(flow,page,layout,leaf){
  if(flow.floating&&page){
    const hits=page.lines.filter(l=>norm(l.text)===norm(flow.title));
    return hits.length===1&&floatingAbove(flow.floating,page,hits[0],layout,leaf);
  }
  if(!flow.contained||!flow.labels?.length||!page)return false;
  const cap=page.lines.find(l=>norm(l.text)===norm(flow.title));
  if(!cap)return false;
  // PDF text objects belonging to a flowchart can share the same baseline.
  // Test each object before line sorting combines text from adjacent shapes.
  const above=norm(page.items.filter(t=>t.transform?.[5]>cap.y+3).map(t=>t.str).join(''));
  return flow.labels.length>=2&&flow.labels.every(label=>above.includes(norm(label)));

}
export function auditTables(profile,pages,firstBody,entries,destinations){
  const body=pages.slice(firstBody),printed=body.map(p=>norm(p.text));
  const tables=profile.tables.filter(t=>!t.diagram);
  const anchors=new Map((entries||[]).map(e=>[norm(e.title),body.findIndex(p=>p.number===e.page)]));
  const startOf=t=>anchors.get(norm(t.title))??-1;
  let passed=0;
  const missing=[],unknown=[],checked=[];
  const loc=(t,a,b)=> (t.title?.match(/^表\s*\d+\s*[-‐‑－.]\s*\d+/)?.[0]||'表格 '+t.number+'「'+(t.rows[0]?.[0]||'').slice(0,16)+'」')+'（'+range(body,a,b)+(t.where?'，'+t.where.split('「')[0]:'')+'）';
  for(const [i,t] of tables.entries()){
    const caption=startOf(t),next=tables.slice(i+1).map(startOf).find(n=>n>=0&&n>=caption);
    const left=caption>=0?caption:0,right=next??body.length-1;
    const rows=t.rows.filter(r=>r.some(Boolean));
    const rowPages=rows.map(row=>{
      const cells=row.map(norm).filter(Boolean),joined=cells.join('');
      const hits=[];
      for(let k=left;k<=right;k++){
        const s=printed[k];if(!s)continue;
        if(joined.length>=6&&s.includes(joined)||cells.length>=2&&cells.every(v=>v.length>=3&&s.includes(v)))hits.push(k);
      }
      return hits;
    });
    const unique=rowPages.map(v=>v.length===1?v[0]:-1);
    let a=caption>=0?caption:unique[0],b=unique.at(-1);
    if(b<0&&a>=0&&rowPages.at(-1)?.includes(a)&&rowPages.every(h=>h.includes(a)))b=a;
    const measured=destinations?.tables[t.number];
    if(measured&&Object.keys(measured.S).length===t.firstCells&&Object.keys(measured.E).length===t.lastCells){
      a=Math.min(...Object.values(measured.S))-firstBody;
      b=Math.max(...Object.values(measured.E))-firstBody;
    }
    if(!(a>=0&&b>=a)){
      const nearby=unique.filter(x=>x>=0);
      const guess=a>=0?a:nearby[0];
      unknown.push(guess>=0?loc(t,guess,Math.max(guess,...nearby)):(t.title||'表格 '+t.number)+'（頁碼待定位，'+t.where+'）');continue;
    }
    const id=(t.title||'').match(/^表\s*\d+\s*[-‐‑－.]\s*\d+/)?.[0];
    let ok=true;
    const checkBoundary=(k,title,typo=false)=>{
      const tail=body[k]?.lines.slice(-6).some(l=>norm(l.text).includes('續下頁'));
      const opening=norm(body[k+1]?.lines.slice(0,6).map(l=>l.text).join(''));
      const head=opening.includes('(續)')&&(!title||opening.includes(norm(title)));
      if(typo&&tail&&opening.includes('(績)')&&(!title||opening.includes(norm(title)))){
        ok=false;missing.push(loc(t,k,k+1)+'原稿標為「(績)」，範例為「(續)」，依原文保留');
      }else if(!tail||!head){
        ok=false;missing.push(loc(t,k,k+1)+'缺'+[!tail?'「續下頁」':'',!head?'續表標題':''].filter(Boolean).join('及'));
      }else checked.push(loc(t,k,k+1));
    };
    for(let k=a;k<b;k++)checkBoundary(k,id);
    const nextTable=tables[i+1];
    if(t.continues||nextTable?.continuation){
      const typo=/\(績\)$/.test(norm(nextTable?.title||''));
      checkBoundary(b,id,typo);
      const nextPoint=destinations?.tables[nextTable?.number];
      const headPage=nextPoint&&Object.keys(nextPoint.S).length?Math.min(...Object.values(nextPoint.S))-firstBody:-1;
      const sameHead=nextTable&&JSON.stringify(nextTable.rows.slice(0,t.headerCount))===JSON.stringify(t.rows.slice(0,t.headerCount));
      if((!nextTable?.continuation&&!typo)||headPage!==b+1||!sameHead){
        ok=false;missing.push(loc(t,b,b+1)+'續表首列或重複表頭未對上');
      }
    }
    if(ok)passed++;
  }
  return {pass:tables.length>0&&passed===tables.length,failed:missing.length>0,detail:passed+'/'+tables.length+' 個表段通過；'+(missing.length?'續表異常 '+missing.length+' 處':'續頁標題與表頭通過 '+checked.length+' 處')+'，待定位 '+unknown.length+' 表',where:[...missing,...unknown,...checked].join('；')||range(body,0,body.length-1)};
}
