/* Compare the uploaded package with the actual download. No Unicode,
 * punctuation, whitespace or number normalization is used for author text. */
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const M='http://schemas.openxmlformats.org/officeDocument/2006/math';
const A='http://schemas.openxmlformats.org/drawingml/2006/main';
const all=(el,k)=>Array.from(el.getElementsByTagNameNS(W,k));
const val=(el,k='val')=>el?.getAttributeNS(W,k);
const direct=(el,k)=>Array.from(el.children).filter(n=>n.namespaceURI===W&&n.localName===k);
const fail=where=>{throw Error('原稿內容保護：'+where+' 的文字或數字無法與原稿逐項對應，已停止下載。');};
async function read(zip,name){
  const part=zip.file(name);
  if(!part)fail(name);
  const doc=new DOMParser().parseFromString(await part.async('string'),'application/xml');
  if(doc.querySelector('parsererror'))fail(name);
  return doc;
}
function content(node){
  const out=[];
  for(const n of node.querySelectorAll('t,delText,noBreakHyphen,softHyphen,sym,footnoteReference,endnoteReference,numId,ilvl,tab')){
    if(n.namespaceURI===M&&n.localName==='t')out.push(['math',n.textContent]);
    if(n.namespaceURI===A&&n.localName==='t')out.push(['drawing',n.textContent]);
    if(n.namespaceURI!==W)continue;
    switch(n.localName){
      case 't': if(n.textContent)out.push(['text',n.textContent]);break;
      case 'numId':if(val(n)&&val(n)!=='0')out.push(['list',val(n)]);break;
      case 'ilvl':out.push(['level',val(n)]);break;
      case 'tab':if(n.parentElement.localName==='r')out.push(['tab']);break;
      case 'sym':out.push(['sym',val(n,'font'),val(n,'char')]);break;
      default:out.push([n.localName,n.textContent,val(n,'id')]);
    }
  }
  return out;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// The only permitted spelling change is the last character inside the
// parenthesized marker of a uniquely identified continuation of table 4-1.
export function table41Marker(doc){
  const body=all(doc,'body')[0];
  if(!body)return null;
  const text=p=>all(p,'t').map(t=>t.textContent).join('');
  const header=t=>direct(direct(t,'tr')[0],'tc').map(text);
  const para=p=>p?.namespaceURI===W&&p.localName==='p';
  const table=t=>t?.namespaceURI===W&&t.localName==='tbl'&&direct(t,'tr').length>1;
  const matches=[];
  for(const p of direct(body,'p')){
    const title=text(p);
    if(!/^表\s*4-1\s+\S.*\(績\)$/u.test(title)||!table(p.nextElementSibling))continue;
    if(p.querySelector('instrText,fldChar,drawing,pict,del,ins,txbxContent'))continue;
    let notice=p.previousElementSibling;
    while(para(notice)&&!content(notice).length&&!notice.querySelector('drawing,pict,object,fldChar'))notice=notice.previousElementSibling;
    if(!para(notice)||!['(續下頁)','（續下頁）'].includes(text(notice).trim()))continue;
    const prior=notice.previousElementSibling;
    if(!table(prior)||!para(prior.previousElementSibling)||text(prior.previousElementSibling)!==title.slice(0,-3))continue;
    const cells=header(prior);
    if(!cells.some(s=>s.trim())||!same(cells,header(p.nextElementSibling)))continue;
    let offset=title.length-2;
    for(const node of all(p,'t')){
      if(offset<node.textContent.length){
        if(node.childNodes.length===1&&node.firstChild.nodeType===3&&node.textContent[offset]==='績'){
          matches.push({node:node.firstChild,offset});
        }
        break;
      }
      offset-=node.textContent.length;
    }
  }
  return matches.length===1?matches[0]:null;
}
function record(p,position){
  const payload=content(p);
  const text=all(p,'t').map(t=>t.textContent).join('');
  const code=all(p,'instrText').map(t=>t.textContent).join('');
  const ref=code.match(/\bPAGEREF\s+(\S+)/i)?.[1];
  const tab=all(p,'tab').filter(n=>n.parentElement.localName==='r').at(-1);
  if(tab){
    const nums=all(p,'t').filter(t=>tab.compareDocumentPosition(t)&4);
    const page=nums.map(t=>t.textContent).join('');
    if(nums.length&&/^\s*(?:\d+|[IVXLCDM]+)\s*$/.test(page)){
      const title=text.slice(0,-page.length);
      return {payload,text,title,page,ref,position};
    }
  }
  return {payload,text,position};
}
function blocks(doc){
  const body=all(doc,'body')[0],list=[];
  let ordinal=0;
  for(const n of body.children){
    if(n.namespaceURI===W&&n.localName==='tbl'){
      const rows=direct(n,'tr').map(row=>direct(row,'tc').map(c=>all(c,'p').map(content)));
      const cell=all(n,'tc')[0];
      list.push({rows,label:cell&&all(cell,'t').map(t=>t.textContent).join('').slice(0,40)});continue;
    }
    const item=record(n,n.localName==='p'?ordinal++:-1);
    if(item.payload.length)list.push(item);
  }
  return list;
}
function verifyBody(source,target,updates,allowRunSplit){
  function adjacent(payload){
    const result=[];
    for(const token of payload){
      if(token[0]==='text'&&result.at(-1)?.[0]==='text')result.at(-1)[1]+=token[1];
      else result.push([...token]);
    }
    return result;
  }
  const from=blocks(source),to=blocks(target);
  const inserted=new Map(all(target,'bookmarkStart').filter(b=>/^ThesisPage/.test(val(b,'name')))
    .map(b=>[val(b,'name'),all(b.parentElement,'t').map(t=>t.textContent).join('').trim()]));
  const pages=new Map(updates.map(u=>[u.position,u]));
  const originals=new Map(all(source,'bookmarkStart').map(b=>[val(b,'name'),all(b.parentElement,'t').map(t=>t.textContent).join('')]));
  const compact=s=>s?.normalize('NFKC').replace(/\s/g,'');
  let i=0,j=0,notices=0,headers=0,entries=0,changed=0,merged=0;
  const notice=s=>s==='（續下頁）'||s==='(續下頁)';
  while(i<from.length||j<to.length){
    const a=from[i],b=to[j];
    const where='原稿第 '+(i+1)+' 個非空段落或表格';
    // Only deduplicate a generated PAGEREF to an actual continuation.
    // Both the original and the retained entry must point at the same table.
    if(a?.ref&&/^表\s*\d/.test(a.title)&&from[i-1]?.ref&&a.title===from[i-1].title&&
       to[j-1]?.title===a.title&&b?.title!==a.title&&
       compact(originals.get(from[i-1].ref))===compact(a.title)&&
       compact(originals.get(a.ref))===compact(a.title)+'(續)'){
      i++;merged++;continue;
    }
    if(!b)fail(where);
    if(a?.rows&&b.rows){
      let matched=0;
      const consume=(rows)=>{
        for(const row of rows){
          if(!same(a.rows[matched],row))fail(where+' 第 '+(matched+1)+' 列');
          matched++;
        }
      };
      consume(b.rows);j++;
      // The only removable duplicates are exact header rows in a newly
      // split table, preceded by a generated notice and continuation title.
      while(matched<a.rows.length){
        const prev=from[i-1]?.text;
        const title=/^表\s*\d/.test(prev?.trim())?prev:a.label;
        const part=to[j+2]?.rows;
        if(!notice(to[j]?.text)||to[j+1]?.text!==title+'（續）'||!part)fail(where);
        let h=0;
        while(h<part.length&&same(part[h],a.rows[h]))h++;
        if(!h||h>=part.length)fail(where+' 重複表頭');
        consume(part.slice(h));j+=3;headers+=h;notices++;
      }
      i++;continue;
    }
    if(a&&!a.rows&&!b.rows&&(same(a.payload,b.payload)||allowRunSplit&&same(adjacent(a.payload),adjacent(b.payload)))){i++;j++;continue;}
    const update=pages.get(b.position);
    if(a?.page&&b.ref&&update&&update.title===b.title&&update.page===b.page&&
       a.title===b.title&&a.page===update.before){
      i++;j++;changed++;continue;
    }
    if(b.ref&&inserted.get(b.ref)===b.title?.trim()&&from[i-1]?.ref&&a?.ref&&
      !from.some(x=>x.title===b.title)){
      j++;entries++;continue;
    }
    if(notice(b.text)&&from[i-1]?.rows&&a?.text&&/[（(]續[)）]$/.test(a.text)&&
       a.text===to[j+1]?.text&&from[i+1]?.rows){
      j++;notices++;continue;
    }
    fail(where);
  }
  return {changed,entries,merged,notices,headers};
}
export async function verifyOriginal(bytes,blob,updates=[],correctTable41=false,allowRunSplit=false,frontOrder=null,bracketLists=[]){
  const [original,result]=await Promise.all([JSZip.loadAsync(bytes),JSZip.loadAsync(await blob.arrayBuffer())]);
  const main='word/document.xml';
  const [a,b]=await Promise.all([read(original,main),read(result,main)]);
  // Derive the expected one-character delta again from the uploaded XML.
  // Compare every run, including the rest of that exact caption, as usual.
  if(correctTable41){
    const marker=table41Marker(a);
    if(!marker)fail('表 4-1 續表標記');
    marker.node.replaceData(marker.offset,1,'續');
  }
  if(frontOrder){
    const body=all(a,'body')[0],original=Array.from(body.children);
    if(frontOrder.length!==original.length||new Set(frontOrder).size!==original.length||
        frontOrder.some((i,j)=>!Number.isInteger(i)||!original[i]||i!==j&&original[i].localName!=='p'))fail('前置段落順序');
    for(const i of frontOrder)body.append(original[i]);
  }
  const report=verifyBody(a,b,updates,allowRunSplit);
  const names=Object.keys(original.files);
  // Rebuild the expected local chart references from the source caches.
  // Compare generated spreadsheet parts separately (ZIP timestamps vary).
  if(names.some(n=>/^word\/charts\/_rels\/.*\.rels$/.test(n))){
    const {embedLinkedCharts}=await import('./chart-data.js');
    await embedLinkedCharts(original,[],[]);
    const existing=new Set(names);
    for(const name of Object.keys(original.files)){
      if(existing.has(name)||!/^word\/embeddings\/thesisChartData\d+\.xlsx$/.test(name))continue;
      if(!result.file(name))fail(name);
      const [x,y]=await Promise.all([original,result].map(async z=>JSZip.loadAsync(await z.file(name).async('uint8array'))));
      if(!same(Object.keys(x.files).sort(),Object.keys(y.files).sort()))fail(name);
      for(const key of Object.keys(x.files)){
        if(x.files[key].dir)continue;
        if(!y.file(key)||await x.file(key).async('string')!==await y.file(key).async('string'))fail(name);
      }
    }
  }
  for(const name of names){
    if(/^word\/(?:media|embeddings)\/.+/i.test(name)&&!original.files[name].dir){
      const part=result.file(name);
      if(!part)fail(name);
      const [x,y]=await Promise.all([original.file(name),part].map(f=>f.async('uint8array')));
      if(x.length!==y.length||x.some((v,i)=>y[i]!==v))fail(name);
      continue;
    }
    if(/^word\/(?:charts|diagrams)\/[^/]+\.xml$/i.test(name)){
      const data=d=>Array.from(d.querySelectorAll('t,v,f,pt,ptCount')).map(n=>[n.localName,n.textContent,n.getAttribute('idx'),n.getAttribute('val')]);
      if(!same(data(await read(original,name)),data(await read(result,name))))fail(name);
      continue;
    }
    if(!/^word\/(?:header[^/]*|footer[^/]*|footnotes|endnotes|comments|numbering)\.xml$/i.test(name))continue;
    const [x,y]=await Promise.all([read(original,name),read(result,name)]);
    if(name==='word/numbering.xml'){
      const labels=d=>Array.from(d.querySelectorAll('lvlText,numFmt,start,startOverride,abstractNumId')).map(n=>[n.localName,val(n)]);
      // Only the brackets on verified, dedicated bibliography lists may change.
      for(const def of direct(x.documentElement,'abstractNum')){
        if(!bracketLists.includes(val(def,'abstractNumId')))continue;
        for(const level of direct(def,'lvl')){
          const mark=direct(level,'lvlText')[0];
          if(val(level,'ilvl')==='0'&&val(direct(level,'numFmt')[0])==='decimal'&&/^%1[.、)]?$/.test(val(mark)))mark.setAttributeNS(W,'w:val','[%1]');
        }
      }
      if(!same(labels(x),labels(y)))fail(name);
    }
    if(!same(content(x),content(y)))fail(name);
  }
  return report;
}
