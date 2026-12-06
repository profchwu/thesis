const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const all=(p,k)=>Array.from(p.getElementsByTagNameNS(W,k));
const val=p=>p?.getAttributeNS(W,'val');
const prop=(p,k)=>Array.from(p.firstElementChild?.children||[]).find(n=>n.localName===k&&n.namespaceURI===W);
const text=p=>all(p,'t').map(t=>t.textContent).join('').replace(/\s/g,'');
function spacer(p){
  if(p.localName!=='p'||prop(p,'sectPr')||prop(p,'pageBreakBefore')||prop(p,'numPr')||
    prop(p,'pBdr')||prop(p,'framePr')||all(p,'u').length||all(p,'tab').some(t=>t.hasAttributeNS(W,'leader')))return false;
  return Array.from(p.children).every(n=>n.namespaceURI===W&&(n.localName==='pPr'||
    n.localName==='r'&&Array.from(n.children).every(r=>r.namespaceURI===W&&(
      ['rPr','tab','lastRenderedPageBreak'].includes(r.localName)||r.localName==='t'&&!r.textContent.trim()))));
}
export function tableChapters(doc,protectedBreaks){
  const blocks=Array.from(all(doc,'body')[0].children);
  const heading=/^(?:第[一二三四五六七八九十壹貳參肆伍陸柒捌玖拾\d]+章|CHAPTER(?:\d+|[IVX]+))/i;
  const chapters=blocks.map((p,i)=>p.localName==='p'&&heading.test(text(p))&&!all(p,'tab').length?i:-1).filter(i=>i>=0);
  const dense=new Set();
  chapters.push(blocks.length);
  for(let i=0;i+1<chapters.length;i++){
    const span=blocks.slice(chapters[i]+1,chapters[i+1]);
    const back=span.findIndex(p=>p.localName==='p'&&/^(?:參考文獻|參考書目|REFERENCES|BIBLIOGRAPHY|附錄|APPENDIX)/i.test(text(p)));
    if(back>=0)span.length=back;
    const tables=span.filter(p=>p.localName==='tbl').length;
    const breaks=span.filter(p=>p.localName==='p'&&val(prop(p,'pageBreakBefore'))==='1'&&!protectedBreaks.has(p));
    if(breaks.length<6||tables<breaks.length)continue;
    dense.add(blocks[chapters[i]]);
    for(const p of span)dense.add(p);
  }
  return dense;
}
export function tidyTableSpacers(doc,span,profile){
  let changed=false;
  for(const p of span){
    const kind=p.localName==='p'&&/^([表圖])\d+[-.‑‐–—－]\d+/.exec(text(p))?.[1];
    const style=val(prop(p,'pStyle'))||'';
    const caption=kind&&(style.startsWith('ThesisIndex'+(kind==='表'?'T':'F'))||/caption|題注|圖說/i.test(style));
    const line=caption&&profile?.[kind==='表'?39:38]?.captionLine;
    if(Number.isInteger(line)&&line>=240&&line<=720){
      const pr=p.firstElementChild;
      if(pr?.localName==='pPr'){
        const spacing=prop(p,'spacing')||pr.insertBefore(doc.createElementNS(W,'w:spacing'),Array.from(pr.children).find(n=>['ind','jc','rPr'].includes(n.localName))||null);
        spacing.setAttributeNS(W,'w:line',line);spacing.setAttributeNS(W,'w:lineRule','auto');
        changed=true;
      }
    }
    if(!spacer(p))continue;
    const pr=p.firstElementChild||p.appendChild(doc.createElementNS(W,'w:pPr'));
    const spacing=prop(p,'spacing')||pr.insertBefore(doc.createElementNS(W,'w:spacing'),Array.from(pr.children).find(n=>['ind','jc','rPr'].includes(n.localName))||null);
    for(const name of ['beforeLines','afterLines','beforeAutospacing','afterAutospacing'])spacing.removeAttributeNS(W,name);
    for(const [name,v] of Object.entries({before:0,after:0,line:40,lineRule:'exact'}))spacing.setAttributeNS(W,'w:'+name,v);
    changed=true;
  }
  return changed;
}

// Keep the start of each measured page reproducible in Word when a proposed
// group overflowed the browser page. Anchor the complete object or paragraph.
export function pinOverflowPages(doc,dense,layout,setBreak){
  const ps=all(doc,'p'),ids=new Map(ps.map((p,i)=>[p,i+1]));
  const body=all(doc,'body')[0],numberedTables=new Map(Array.from(body.children).filter(p=>p.localName==='tbl').map((p,i)=>[p,i+1]));
  let page=null,changed=false;
  for(const block of dense){
    if(!dense.has(block.previousElementSibling))page=null;
    const table=block.localName==='tbl',id=ids.get(block),pts=table&&layout.tables[numberedTables.get(block)];
    const from=table?Math.min(...Object.values(pts?.S||{})):layout.paragraphs[id];
    const to=table?Math.max(...Object.values(pts?.E||{})):layout.ends[id]??from;
    if(!Number.isInteger(from)||!Number.isInteger(to))continue;
    if(page===null||(!table&&val(prop(block,'pageBreakBefore'))==='1'))page=from;
    if(to<=page)continue;
    let start=block;
    if(table){
      start=block.previousElementSibling;
      while(start?.localName==='p'&&!text(start)&&!all(start,'drawing').length)start=start.previousElementSibling;
      if(start?.localName!=='p'||!/^表\d/.test(text(start))){page=to;continue;}
    }else if(/^圖\d/.test(text(start))&&all(start.previousElementSibling||start,'drawing').length){
      start=start.previousElementSibling;
    }
    if(dense.has(start)&&start.localName==='p'&&val(prop(start,'pageBreakBefore'))!=='1'){
      setBreak(start);changed=true;
    }
    page=to;
  }
  return changed;
}

export function trimPageEnds(dense,protectedBreaks){
  for(const p of dense){
    if(val(prop(p,'pageBreakBefore'))!=='1')continue;
    for(let q=p.previousElementSibling;q&&dense.has(q)&&q.localName==='p';q=p.previousElementSibling){
      if(protectedBreaks.has(q)||!spacer(q))break;
      q.remove();
    }
  }
}

export function flowClosingDiscussion(dense,protectedBreaks){
  let changed=false;
  // Once a chapter's last illustration and table are behind a section heading,
  // the uninterrupted discussion can reflow to the following chapter boundary.
  for(const p of dense){
    if(p.localName!=='p'||!/^第[一二三四五六七八九十\d]+節/.test(text(p)))continue;
    const tail=[];
    for(let q=p.nextElementSibling;q&&dense.has(q);q=q.nextElementSibling){
      if(q.localName!=='p'||all(q,'drawing').length||prop(q,'sectPr')||/^第.+[節章]/.test(text(q))){tail.length=0;break;}
      if(val(prop(q,'pageBreakBefore'))==='1'&&!protectedBreaks.has(q))tail.push(q);
    }
    for(const q of tail){prop(q,'pageBreakBefore').remove();changed=true;}
  }
  return changed;
}
