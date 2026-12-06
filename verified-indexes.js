const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const all=(el,tag)=>Array.from(el.getElementsByTagNameNS(W,tag));
const get=(el,key)=>el.getAttributeNS(W,key);
const norm=s=>s.normalize('NFKC').replace(/\s/g,'').replace(/[‐‑‒–—－]/g,'-').toUpperCase();
const tag=(el,name)=>el.namespaceURI===W&&el.localName===name;
function setInternalTarget(link,name){
  link.removeAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
  link.setAttributeNS(W,'w:anchor',name);
}
const label=p=>all(p,'t').map(n=>n.textContent).join('').trim();
const number=/^(\d+|[IVXLCDM]+)$/;
function entry(p){
  const nodes=Array.from(p.getElementsByTagNameNS(W,'*')).filter(n=>tag(n,'t')||(tag(n,'tab')&&tag(n.parentElement,'r')));
  const tab=nodes.findLastIndex(n=>tag(n,'tab'));
  if(tab<0)return null;
  const textNodes=nodes.slice(0,tab).filter(n=>tag(n,'t')&&n.textContent);
  const nums=nodes.slice(tab+1);
  if(!textNodes.length||!nums.length||!number.test(nums.map(n=>n.textContent).join('').trim()))return null;
  return {p,textNodes,nums,title:textNodes.map(n=>n.textContent).join('').trim()};
}
function isSameEntry(a,b,group){
  const x=norm(a),y=norm(b);
  if(x===y)return true;
  if(group!=='M'){
    const id=s=>s.match(/^[圖表]\d+[-.]\d+/)?.[0];
    return Boolean(id(x)&&id(x)===id(y));
  }
  const chapter=/^第[一二三四五六七八九十壹貳參肆伍\d]+章/;
  const section=s=>s.match(/^第[一二三四五六七八九十0-9]+節/)?.[0];
  if(section(x)&&section(x)===section(y))return true;
  if(x.replace(chapter,'')===y.replace(chapter,''))return true;
  return (['中文摘要','摘要'].includes(x)&&y==='摘要')||(['英文摘要','ABSTRACT'].includes(x)&&y==='ABSTRACT')||(/^附錄/.test(x)&&/^附錄/.test(y));
}
// Reconnect cached TOC rows to the corresponding manuscript paragraphs even
// when the browser has no independently verified page number for them.
export function linkIndexPages(doc,profile){
  const ps=all(doc,'p').filter(p=>tag(p.parentElement,'body'));
  let serial=all(doc,'bookmarkStart').reduce((n,b)=>Math.max(n,Number(get(b,'id'))||0),0)+1;
  const names=new Set(all(doc,'bookmarkStart').map(b=>get(b,'name')));
  const make=k=>doc.createElementNS(W,'w:'+k);
  let linked=0;
  for(const [id,group,heading] of [[31,'M','目錄'],[32,'T','表目錄'],[33,'F','圖目錄']]){
    if(profile&&!profile[id]?.value)continue;
    const targets=ps.filter(p=>get(all(p,'pStyle')[0]||p,'val')?.startsWith('ThesisIndex'+group));
    const at=ps.findIndex(p=>norm(label(p))===heading);
    if(at<0||!targets.length)continue;
    const entries=[];
    for(const p of ps.slice(at+1)){
      const e=entry(p);
      if(e)entries.push(e);else if(label(p)||entries.length)break;
    }
    if(entries.length!==targets.length||entries.some((e,i)=>!isSameEntry(e.title,label(targets[i]),group)))continue;
    for(const [i,e] of entries.entries()){
      const codes=all(e.p,'instrText').filter(c=>/\bPAGEREF\s+\S+/i.test(c.textContent));
      let first=e.nums[0].parentElement,last=e.nums.at(-1).parentElement;
      if(!codes.length&&tag(first,'r')&&tag(e.nums[0].previousElementSibling||first,'tab')){
        const result=first.cloneNode(false),pr=Array.from(first.children).find(el=>tag(el,'rPr'));
        if(pr)result.append(pr.cloneNode(true));
        first.after(result);
        let n=e.nums[0];
        while(n){const next=n.nextSibling;result.append(n);n=next;}
        first=result;last=e.nums.at(-1).parentElement;
      }
      const link=first.parentElement;
      if(!codes.length&&tag(link,'hyperlink')&&last.parentElement===e.p){
        const tail=[];
        for(let r=link.nextElementSibling;r&&tag(r,'r');r=r.nextElementSibling){
          if(!e.nums.some(n=>n.parentElement===r)||Array.from(r.children).some(el=>!tag(el,'rPr')&&!tag(el,'t')))break;
          tail.push(r);if(r===last)break;
        }
        if(tail.at(-1)===last)link.append(...tail);
      }
      if(!codes.length&&(!tag(first,'r')||first.parentElement!==last.parentElement||
        e.nums.some(n=>Array.from(n.parentElement.children).some(el=>!tag(el,'t')&&!tag(el,'rPr')))))continue;
      const target=targets[i];
      let name=all(target,'bookmarkStart').map(n=>get(n,'name')).find(n=>/^ThesisPage\d+x*$/.test(n));
      if(!name){
        name='ThesisPage'+serial;while(names.has(name))name+='x';names.add(name);
        const start=make('bookmarkStart'),end=make('bookmarkEnd');
        start.setAttributeNS(W,'w:name',name);start.setAttributeNS(W,'w:id',serial);end.setAttributeNS(W,'w:id',serial++);
        const pr=Array.from(target.children).find(n=>tag(n,'pPr'));
        target.insertBefore(start,pr?pr.nextSibling:target.firstChild);target.append(end);
      }
      for(const h of all(e.p,'hyperlink'))if(get(h,'anchor'))setInternalTarget(h,name);
      if(codes.length){
        for(const c of codes)c.textContent=c.textContent.replace(/(\bPAGEREF\s+)\S+/i,'$1'+name);
      }else{
        const fieldRun=(type)=>{
          const r=make('r'),f=make('fldChar');f.setAttributeNS(W,'w:fldCharType',type);r.append(f);return r;
        };
        const r=make('r'),code=make('instrText');
        code.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
        code.textContent=' PAGEREF '+name+' \\h ';r.append(code);
        first.before(fieldRun('begin'),r,fieldRun('separate'));last.after(fieldRun('end'));
      }
      linked++;
    }
  }
  return linked;
}
export async function writeVerifiedIndexes(blob,evidence,rows){
  const zip=await JSZip.loadAsync(await blob.arrayBuffer());
  const doc=new DOMParser().parseFromString(await zip.file('word/document.xml').async('string'),'application/xml');
  const ps=all(doc,'p').filter(p=>tag(p.parentElement,'body'));
  const anchors=new Set(all(doc,'bookmarkStart').map(n=>get(n,'name')));
  let nextId=all(doc,'bookmarkStart').reduce((max,n)=>Math.max(max,Number(get(n,'id'))||0),0)+1;
  const summary=[];
  for(const [id,group] of [[31,'M'],[32,'T'],[33,'F']]){
    const proof=evidence[id],row=rows[id-1];
    if(!row.selected||row.expected!=='目錄與對應頁碼'||!proof?.pass)continue;
    let targets=ps.filter(p=>(get(all(p,'pStyle')[0]||p,'val')||'').startsWith('ThesisIndex'+group));
    const heading=ps.findIndex(p=>norm(label(p))===({M:'目錄',T:'表目錄',F:'圖目錄'})[group]);
    const entries=[];
    if(heading>=0)for(const p of ps.slice(heading+1)){
      const e=entry(p);if(e)entries.push(e);else if(label(p)||entries.length)break;
    }
    if(!targets.length&&entries.length===proof.entries.length){
      const bookmarks=new Map(all(doc,'bookmarkStart').map(n=>[get(n,'name'),n.parentElement]));
      targets=entries.map((e,i)=>{
        const anchor=all(e.p,'hyperlink').map(n=>get(n,'anchor')).find(n=>bookmarks.has(n));
        const p=bookmarks.get(anchor);
        if(p&&tag(p,'p')&&norm(label(p))===norm(proof.entries[i].title))return p;
        return null;
      });
    }
    const valid=targets.length&&targets.length===proof.entries.length&&targets.every(Boolean)&&entries.length===targets.length&&entries.every((e,i)=>norm(label(targets[i]))===norm(proof.entries[i].title)&&isSameEntry(e.title,proof.entries[i].title,group));
    if(!valid)throw Error('第 '+id+' 項：目錄條目與正文標題無法逐筆對應，請確認使用同一份稿件的分頁 PDF。');
    for(const [i,e] of entries.entries()){
      const target=targets[i],ref=proof.entries[i],original=e.title;
      // Word-generated chapter numbers can live in the numbering definitions.
      const prefix=original.match(/^\s*第\s*[一二三四五六七八九十壹貳參肆伍\d]+\s*章\s*/);
      const display=prefix&&!/^第.*章/.test(norm(ref.title))?prefix[0]+ref.title:ref.title;
      e.textNodes.forEach((n,j)=>{n.textContent=j?'':display;});
      e.nums.forEach((n,j)=>{n.textContent=j?'':ref.page;});
      let name='ThesisPage'+nextId;while(anchors.has(name))name+='x';anchors.add(name);
      const make=kind=>doc.createElementNS(W,'w:'+kind),start=make('bookmarkStart'),end=make('bookmarkEnd');
      start.setAttributeNS(W,'w:id',nextId);start.setAttributeNS(W,'w:name',name);end.setAttributeNS(W,'w:id',nextId++);
      const pr=Array.from(target.children).find(n=>tag(n,'pPr'));
      target.insertBefore(start,pr?pr.nextSibling:target.firstChild);target.append(end);
      for(const link of all(e.p,'hyperlink'))if(get(link,'anchor'))setInternalTarget(link,name);
      for(const code of all(e.p,'instrText'))code.textContent=code.textContent.replace(/(\bPAGEREF\s+)\S+/i,'$1'+name);
    }
    summary.push(entries.length);
  }
  if(!summary.length)return {blob,summary};
  zip.file('word/document.xml',new XMLSerializer().serializeToString(doc));
  return {blob:await zip.generateAsync({type:'blob',mimeType:blob.type,compression:'DEFLATE'}),summary};
}
