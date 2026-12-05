/* Repair cached Word indexes whose targets are missing. TC fields let Word
   paginate manual chapter and caption labels without renumbering the text. */
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const nodes=(p,k)=>Array.from(p.getElementsByTagNameNS(W,k));
const attr=(p,k)=>p.getAttributeNS(W,k);
const txt=p=>nodes(p,'t').map(n=>n.textContent).join('').trim();
const normalize=t=>t.normalize('NFKC').replace(/\s+/g,'');
const caption=t=>normalize(t).match(/^([表圖])(\d+)[‐‑‒–—－.-]+(\d+)/);
export function repairIndexes(doc,paragraphs,start,profile) {
  const changes=[];
  const front=paragraphs.slice(0,start);
  const body=paragraphs.slice(start).filter(p=>p.parentElement.localName==='body');
  const instruction=p=>nodes(p,'instrText').map(n=>n.textContent).join('');
  const existing=paragraphs.map(instruction).join('\n');
  const bookmarkNames=new Set(nodes(doc,'bookmarkStart').map(n=>attr(n,'name')));
  const brokenLinks=front.flatMap(p=>nodes(p,'hyperlink')).some(h=>attr(h,'anchor')?.startsWith('_Toc')&&!bookmarkNames.has(attr(h,'anchor')));
  const fields=front.filter(p=>/\bTOC\s+\\/i.test(instruction(p)));
  function setCode(p,code) {
    const codes=nodes(p,'instrText');
    const offset=codes.findIndex(n=>/\bTOC\b/.test(n.textContent));
    let end=offset+1;
    while(end<codes.length&&!/\b(?:PAGEREF|TOC)\b/i.test(codes[end].textContent))end++;
    codes[offset].textContent=' '+code+' ';
    for(const n of codes.slice(offset+1,end))n.textContent='';
  }
  function mark(p,label,group,level=1) {
    const el=name=>doc.createElementNS(W,'w:'+name);
    for(const type of ['begin','code','end']){
      const r=el('r'), node=el(type==='code'?'instrText':'fldChar');
      if(type==='code'){node.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');node.textContent=' TC "'+label.replace(/["\\]/g,'\\$&')+'" \\f '+group+' \\l '+level+' ';}
      else node.setAttributeNS(W,'w:fldCharType',type);
      r.append(node);p.append(r);
    }
  }
  for(const [label,group] of [['表','T'],['圖','F']]){
    if(profile&&!profile[label==='表'?32:33])continue;
    const targets=fields.filter(p=>new RegExp('\\\\c\\s*"'+label+'"').test(instruction(p)));
    if(!targets.length||new RegExp('\\bSEQ\\s+"?'+label).test(existing)||new RegExp('\\\\f\\s+'+group+'\\b','i').test(existing))continue;
    const keys=new Set(front.map(p=>caption(txt(p))).filter(m=>m?.[1]===label).map(m=>m.slice(1).join(':')));
    if(!keys.size)continue;
    const found=new Map();
    for(const p of body){
      const t=txt(p),m=caption(t);
      if(!m||m[1]!==label||t.length>190)continue;
      const key=m.slice(1).join(':');
      if(keys.has(key)&&!found.has(key))found.set(key,p);
    }
    if(found.size!==keys.size)continue;
    setCode(targets[0],'TOC \\f '+group+' \\h \\z');
    for(const p of targets.slice(1))if(!txt(p))setCode(p,'QUOTE ""');
    for(const p of found.values())mark(p,txt(p),group);
    changes.push(label+'目錄已連結 '+found.size+' 個手動編號標題，Word 更新時可重新計算頁碼。');
  }
  const main=fields.find(p=>/\\o\s+"/.test(instruction(p)));
  if((!profile||profile[31])&&main&&brokenLinks&&!/\\f\s+M\b/i.test(existing)){
    const entries=[];
    const chapter=/^第[壹貳參肆伍一二三四五六七八九十\d]+章/;
    const section=/^第[一二三四五六七八九十\d]+節/;
    for(const p of body){
      const t=txt(p),n=normalize(t);
      if(!t||t.length>75)continue;
      if(p===body[0]||chapter.test(n)||section.test(n)||n==='參考文獻'||/^附錄[一二三四五六七八九十\d]/.test(n)){
        const original=front.map(txt).find(t=>chapter.test(normalize(t))&&normalize(t).replace(chapter,'').replace(/\d+$/,'')===n);
        entries.push([p,p===body[0]&&original?original.replace(/\d+$/,''):t,section.test(n)?2:1]);
      }
    }
    if(entries.length>1){
      for(const [key,label] of [['摘要','中文摘要'],['ABSTRACT','英文摘要']]){
        const p=front.find(p=>normalize(txt(p)).toUpperCase()===key);if(p)mark(p,label,'M');
      }
      for(const [p,label,level] of entries)mark(p,label,'M',level);
      setCode(main,'TOC \\f M \\h \\z');
      changes.push('章節目錄重新連結正文標題及摘要，可在 Word 更新頁碼。');
    }
  }
  return changes;
}
