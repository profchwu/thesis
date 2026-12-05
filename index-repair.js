const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const nodes=(p,k)=>Array.from(p.getElementsByTagNameNS(W,k));
const attr=(p,k)=>p.getAttributeNS(W,k);
const txt=p=>nodes(p,'t').map(n=>n.textContent).join('').trim();
const normalize=t=>t.normalize('NFKC').replace(/\s+/g,'');
const caption=t=>normalize(t).match(/^([表圖])(\d+)[‐‑‒–—－.-]+(\d+)/);
export function repairIndexes(doc,paragraphs,start,profile,styles) {
  if(!styles)return [];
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
  // Native paragraph styles supply the TOC entries. Word needs no field in the caption.
  const groups=new Map();
  function mark(p,group,level=1) {
    const el=(d,name)=>d.createElementNS(W,'w:'+name);
    const put=(n,k,v)=>n.setAttributeNS(W,'w:'+k,v);
    let pr=nodes(p,'pPr')[0];if(!pr){pr=el(doc,'pPr');p.prepend(pr);}
    let ps=nodes(pr,'pStyle')[0];if(!ps){ps=el(doc,'pStyle');pr.prepend(ps);}
    const base=attr(ps,'val')||attr(nodes(styles,'style').find(n=>attr(n,'type')==='paragraph'&&attr(n,'default')==='1')||ps,'styleId')||'Normal';
    let list=groups.get(group);if(!list){list=new Map();groups.set(group,list);}
    const key=base+'/'+level;
    if(!list.has(key)){
      const ids=new Set(nodes(styles,'style').map(n=>attr(n,'styleId')));
      let id='ThesisIndex'+group+(list.size+1);while(ids.has(id))id+='x';
      const st=el(styles,'style');put(st,'type','paragraph');put(st,'styleId',id);
      for(const [tag,val] of [['name',id],['basedOn',base]]){const n=el(styles,tag);put(n,'val',val);st.append(n);}
      styles.documentElement.append(st);list.set(key,{id,level});
    }
    put(ps,'val',list.get(key).id);
  }
  function toc(group){return 'TOC '+String.fromCharCode(92)+'t "'+Array.from(groups.get(group).values(),x=>x.id+','+x.level).join(',')+'" '+String.fromCharCode(92)+'h '+String.fromCharCode(92)+'z';}
  function removeOldMarks(group){
    // Migrate fields emitted by previous releases only after the replacement index exists.
    for(const p of paragraphs){
      const stack=[];
      for(const n of Array.from(p.querySelectorAll('*')).filter(n=>n.namespaceURI===W)){
        const type=n.localName==='fldChar'?attr(n,'fldCharType'):'';
        if(type==='begin'){stack.push({nodes:[n],code:'',nested:false});if(stack.length>1)stack.at(-2).nested=true;continue;}
        const field=stack.at(-1);if(!field)continue;
        if(n.localName==='instrText'){field.code+=n.textContent;field.nodes.push(n);}
        if(type==='end'){
          stack.pop();
          const m=field.code.trim().match(/^TC\s+"(?:\\.|[^"])*"\s+\\f\s+([MTF])\s+\\l\s+\d+$/i);
          if(!field.nested&&m?.[1]===group)for(const node of [...field.nodes,n])node.remove();
        }
      }
    }
  }
  for(const [label,group] of [['表','T'],['圖','F']]){
    if(profile&&!profile[label==='表'?32:33])continue;
    const targets=fields.filter(p=>new RegExp('\\\\c\\s*"'+label+'"').test(instruction(p))||instruction(p).includes('TOC '+String.fromCharCode(92)+'f '+group));
    if(!targets.length||new RegExp('\\bSEQ\\s+"?'+label,'i').test(existing))continue;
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

    for(const p of targets.slice(1))if(!txt(p))setCode(p,'QUOTE ""');
    for(const p of found.values())mark(p,group);
    setCode(targets[0],toc(group));removeOldMarks(group);
    changes.push(label+'目錄已連結 '+found.size+' 個手動編號標題，Word 更新時可重新計算頁碼。');
  }
  const legacyMain=fields.find(p=>instruction(p).includes('TOC '+String.fromCharCode(92)+'f M'));
  const main=legacyMain||fields.find(p=>/\\o\s+"/.test(instruction(p)));
  if((!profile||profile[31])&&main&&(brokenLinks||legacyMain)){
    const entries=[];
    const chapter=/^第[壹貳參肆伍一二三四五六七八九十\d]+章/;
    const section=/^第[一二三四五六七八九十\d]+節/;
    for(const p of body){
      const t=txt(p),n=normalize(t);
      if(!t||t.length>75)continue;
      if(p===body[0]||chapter.test(n)||section.test(n)||n==='參考文獻'||/^附錄[一二三四五六七八九十\d]/.test(n)){

        entries.push([p,section.test(n)?2:1]);
      }
    }
    if(entries.length>1){
      for(const key of ['摘要','ABSTRACT']){
        const p=front.find(p=>normalize(txt(p)).toUpperCase()===key);if(p)mark(p,'M');
      }
      for(const [p,level] of entries)mark(p,'M',level);
      setCode(main,toc('M'));removeOldMarks('M');
      changes.push('章節目錄重新連結正文標題及摘要，可在 Word 更新頁碼。');
    }
  }
  return changes;
}
