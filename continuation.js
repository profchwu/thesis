const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const children=(n,k)=>Array.from(n.children).filter(c=>c.namespaceURI===W&&c.localName===k);
const contents=n=>Array.from(n.getElementsByTagNameNS(W,'t')).map(t=>t.textContent).join('');
const tableId=s=>s.normalize('NFKC').replace(/\s+/g,'').match(/^表(\d+)[.‐‑‒–—－-]+(\d+)/)?.slice(1).join('-');
function newText(doc,text,source,breakPage=false){
  const el=n=>doc.createElementNS(W,'w:'+n),p=el('p'),pp=el('pPr'),r=el('r'),t=el('t');
  const prop=el(breakPage?'pageBreakBefore':'jc');prop.setAttributeNS(W,'w:val',breakPage?'1':'right');pp.append(prop);
  if(breakPage)pp.prepend(el('keepNext'));
  const font=Array.from(source.getElementsByTagNameNS(W,'rFonts')).find(f=>f.hasAttributeNS(W,'eastAsia')||f.hasAttributeNS(W,'ascii'));
  if(font){const pr=el('rPr');pr.append(font.cloneNode(true));r.append(pr);}
  t.textContent=text;r.append(t);p.append(pp,r);return p;
}
export function prepareTables(doc,request,api){
  const {ensure,set,changes,warnings,locations}=api;
  const breaks=new Map();
  for(const line of (request||'').split(/[\n;；]/).map(s=>s.trim()).filter(Boolean)){
    const match=line.match(/^(?:表?\s*(\d+)[-－](\d+)|#(\d+))\s*[:：=]\s*(\d+(?:\s*[,，]\s*\d+)*)(?:\s*\/\s*(\d+))?$/);
    if(!match)throw Error('續表設定格式為「表2-1：15」，多個表請分行填寫。');
    const key=match[3]?'#'+match[3]:match[1]+'-'+match[2];if(breaks.has(key))throw Error('續表設定重複：表'+key);
    breaks.set(key,{cuts:match[4].split(/[,，]/).map(Number),header:Number(match[5]||0)});
  }
  const tables=Array.from(doc.getElementsByTagNameNS(W,'tbl')).filter(t=>t.parentElement.localName==='body');
  let packed=0;
  for(const table of tables){
    let caption=table.previousElementSibling;
    while(caption?.localName==='p'&&!contents(caption)&&!caption.getElementsByTagNameNS(W,'sectPr').length)caption=caption.previousElementSibling;
    const named=caption?.localName==='p'&&tableId(contents(caption));
    const key=named||'#'+(tables.indexOf(table)+1);
    if(api.onlyPlanned&&!breaks.has(key))continue;
    const title=named?contents(caption):contents(table.getElementsByTagNameNS(W,'tc')[0]).slice(0,40);
    if(/[（(]續[)）]/.test(title)||!title)continue;
    const rows=children(table,'tr');if(!rows.length)continue;
    if(named)set(ensure(ensure(caption,'pPr'),'keepNext'),'val','1');
    if(rows.length<=9 && contents(table).length<=1150){
      for(const row of rows.slice(0,-1))for(const p of row.getElementsByTagNameNS(W,'p'))set(ensure(ensure(p,'pPr'),'keepNext'),'val','1');
      packed++;
    }
    const plan=breaks.get(key),cuts=plan?.cuts;
    if(!cuts)continue;
    let heads=0;
    while(heads<rows.length&&rows[heads].getElementsByTagNameNS(W,'tblHeader').length)heads++;
    heads=Math.max(heads,plan.header,1);
    // A vertically merged header can span multiple physical rows.
    while(heads<rows.length&&children(rows[heads],'tc').some(c=>{const merge=c.getElementsByTagNameNS(W,'vMerge')[0];return merge&&merge.getAttributeNS(W,'val')!=='restart';}))heads++;
    if(cuts.some((n,i)=>n<=heads||n>rows.length||(i&&n<=cuts[i-1])))throw Error('表'+key+' 的續表起始列無效；共有 '+rows.length+' 列，表頭 '+heads+' 列。');
    if(rows.slice(0,heads).some(r=>['drawing','pict','fldChar','ins','del'].some(k=>r.getElementsByTagNameNS(W,k).length)))throw Error('表'+key+' 表頭含物件或欄位，請在 Word 分表。');
    if(caption?.localName==='p'&&(named||!api.onlyPlanned)){
      set(ensure(ensure(caption,'pPr'),'pageBreakBefore'),'val','1');
      set(ensure(ensure(caption,'pPr'),'keepNext'),'val','1');
    }
    const parts=[table];
    for(const cut of cuts.slice().reverse()){
      const tail=rows[cut-1];
      if(children(tail,'tc').some(c=>{const merge=c.getElementsByTagNameNS(W,'vMerge')[0];return merge&&merge.getAttributeNS(W,'val')!=='restart';}))throw Error('表'+key+' 第 '+cut+' 列在合併儲存格中，請選群組起始列。');
      const next=table.cloneNode(false);
      for(const child of Array.from(table.children).filter(c=>['tblPr','tblGrid'].includes(c.localName)))next.append(child.cloneNode(true));
      for(const row of rows.slice(0,heads)){const copy=row.cloneNode(true);for(const tag of ['bookmarkStart','bookmarkEnd'])Array.from(copy.getElementsByTagNameNS(W,tag)).forEach(n=>n.remove());
        for(const para of copy.getElementsByTagNameNS(W,'p')){
          const w14='http://schemas.microsoft.com/office/word/2010/wordml';
          para.removeAttributeNS(w14,'paraId');para.removeAttributeNS(w14,'textId');
        }
        next.append(copy);}
      let move=tail;while(move){const sibling=move.nextElementSibling;next.append(move);move=sibling;}
      table.after(newText(doc,'（續下頁）',table),newText(doc,title+'（續）',table,true),next);parts.push(next);
    }
    for(const part of parts){
      const segment=children(part,'tr');
      for(const row of segment.slice(0,-1))for(const p of row.getElementsByTagNameNS(W,'p'))set(ensure(ensure(p,'pPr'),'keepNext'),'val','1');
    }
    changes.push('表'+key+' 依確認列 '+cuts.join('、')+' 分表，保留表頭與續頁標題。');breaks.delete(key);
  }
  if(breaks.size)throw Error('找不到可分表的標題：'+[...breaks.keys()].join('、'));
  if(packed)locations.push('設定 '+packed+' 個短表的列盡量同頁；實際分頁仍由 Word 計算。');
}

export function measuredCuts(doc,locations){
  const tables=Array.from(doc.getElementsByTagNameNS(W,'tbl')).filter(t=>t.parentElement.localName==='body');
  const plans=[];
  for(const [index,table] of tables.entries()){
    const points=locations[index+1];
    if(!points)continue;
    const rows=children(table,'tr');
    if(rows.length<3||Object.keys(points.S).length!==children(rows[0],'tc').length||
      Object.keys(points.E).length!==children(rows.at(-1),'tc').length)continue;
    const first=Math.min(...Object.values(points.S)),last=Math.max(...Object.values(points.E));
    if(first>=last)continue;
    let caption=table.previousElementSibling;
    while(caption?.localName==='p'&&!contents(caption)&&!caption.getElementsByTagNameNS(W,'sectPr').length)caption=caption.previousElementSibling;
    const id=caption?.localName==='p'&&tableId(contents(caption));
    if(caption&&/[（(]續[)）]/.test(contents(caption)))continue;
    const merged=row=>children(row,'tc').some(c=>{
      const m=c.getElementsByTagNameNS(W,'vMerge')[0];return m&&m.getAttributeNS(W,'val')!=='restart';
    });
    let heads=0;
    while(heads<rows.length&&rows[heads].getElementsByTagNameNS(W,'tblHeader').length)heads++;
    heads=Math.max(heads,children(rows[0],'tc').length<children(rows[1],'tc').length&&rows[0].getElementsByTagNameNS(W,'gridSpan').length?2:1);
    while(heads<rows.length&&merged(rows[heads]))heads++;
    if(heads>=rows.length||rows.slice(0,heads).some(r=>['drawing','pict','fldChar','ins','del','sdt'].some(k=>r.getElementsByTagNameNS(W,k).length)))continue;
    const cuts=[];
    for(let page=first+1;page<=last;page++){
      let j=rows.findIndex((r,i)=>points.R[i]>=page);
      if(j<0)break;
      // Leave room for the continuation line; never cut through a merged group.
      if(j>heads+1)j--;
      while(j>heads&&merged(rows[j]))j--;
      if(j<=heads||merged(rows[j])||cuts.length&&j+1<=cuts.at(-1))break;
      cuts.push(j+1);
    }
    if(cuts.length===last-first)plans.push((id||'#'+(index+1))+':'+cuts.join(',')+'/'+heads);
  }
  return plans.join(';');
}
