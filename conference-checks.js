// Inspect content separately from what can be changed by formatting.
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const all=(n,k)=>Array.from(n.getElementsByTagNameNS(W,k));
const attr=(n,k='val')=>n?.getAttributeNS(W,k);
const label=p=>all(p,'t').map(n=>n.textContent).join('').trim();
const direct=(p,k)=>Array.from(p.children).find(n=>n.localName===k&&n.namespaceURI===W);
export const bibHeading=s=>/^(?:[一二三四][、.])?(?:中文|英文|外文|網路)(?:部[份分]|文獻|資料)$/.test(s.replace(/\s/g,''));
const listId=p=>attr(all(p,'numId')[0]);
const nesting=p=>attr(all(p,'ilvl')[0])||'0';
export async function referenceLists(zip,ps,roles,apply=false){
  const file=zip.file('word/numbering.xml'),formatted=new Set(),changed=[];
  if(!file)return {formatted,changed};
  const numbering=new DOMParser().parseFromString(await file.async('string'),'application/xml');
  const nums=all(numbering,'num'),abstracts=all(numbering,'abstractNum');
  const document=ps[0].ownerDocument;
  const references=new Set(ps.filter((p,i)=>roles[i]==='reference'));
  const users=all(document,'p').filter(p=>listId(p));
  for(const num of nums){
    const id=attr(num,'numId'),items=users.filter(p=>listId(p)===id);
    if(!items.length||items.some(p=>!references.has(p)||nesting(p)!=='0'))continue;
    const linked=attr(direct(num,'abstractNumId'));
    const template=abstracts.find(a=>attr(a,'abstractNumId')===linked);
    const level=template&&all(template,'lvl').find(n=>attr(n,'ilvl')==='0');
    if(!level||attr(direct(level,'numFmt'))!=='decimal'||all(num,'lvl').length)continue;
    const mark=direct(level,'lvlText');
    if(apply&&/^%1[.、)]?$/.test(attr(mark))&&nums.filter(n=>attr(direct(n,'abstractNumId'))===linked).length===1){
      mark.setAttributeNS(W,'w:val','[%1]');changed.push(linked);
    }
    if(attr(mark)==='[%1]')items.forEach(p=>formatted.add(p));
  }
  if(changed.length)zip.file('word/numbering.xml',new XMLSerializer().serializeToString(numbering));
  return {formatted,changed};
}
export function captionNumber(s){
  return s.trim().match(/^(?:圖|表|fig(?:ure)?\.?|table)\s*([0-9０-９]+(?:[-‐‑.．][0-9０-９]+)*)/i)?.[1]?.normalize('NFKC').replace(/[‐‑]/g,'-');
}
// Table title rows and drawing text boxes aren't direct paragraphs of w:body.
export function embeddedCaptions(doc){
  const found=new Map();
  for(const table of all(doc,'tbl')){
    const row=direct(table,'tr');
    if(!row||all(row,'tc').length!==1)continue;
    const p=all(row,'p')[0];
    if(p&&/^(表|table)/i.test(label(p))&&captionNumber(label(p)))found.set(p,'table');
  }
  for(const box of all(doc,'txbxContent')){
    for(const p of all(box,'p')){
      if(/^(圖|fig)/i.test(label(p))&&captionNumber(label(p)))found.set(p,'figure');
    }
  }
  return found;
}
export function sequenceIssues(roles,ps){
  const conflicts=[],hierarchy=[],unreadable=[];
  for(const kind of ['figure','table','equation']){
    let last='',prefix='',next=1;
    roles.forEach((role,i)=>{
      if(role!==kind)return;
      const s=label(ps[i]),id=kind==='equation'?s.match(/[（(](\d+)[）)]$/)?.[1]:captionNumber(s);
      if(!id){unreadable.push(i);return}
      const parts=id.split(/[-.]/),n=Number(parts.pop()),chapter=parts.join('.');
      if(id===last&&/[（(]\s*(續|績|continued)\s*[）)]/i.test(s))return;
      if(chapter!==prefix){next=1;prefix=chapter}
      if(chapter)hierarchy.push(i);
      if(n!==next)conflicts.push(i);
      last=id;next=n+1;
    });
  }
  return {conflicts,hierarchy,unreadable};
}
const source=/(?:資料來源|圖片來源|來源|source)\s*[:：]\s*\S/i;
export function sourceNotes(ps,roles){
  const groups=new Map(),located=new Set();
  for(const [i,k] of roles.entries()){
    if(!['table','figure'].includes(k))continue;
    const s=label(ps[i]),id=captionNumber(s);
    const name=k+':'+(id||i);
    if(!groups.has(name))groups.set(name,[]);
    groups.get(name).push(i);
    if(source.test(s))located.add(name);
    const table=ps[i].closest('tbl');
    if(table&&source.test(label(table)))located.add(name);
    let n=(table||ps[i]).nextElementSibling;
    if(k==='table'&&n?.localName==='tbl'){
      if(source.test(label(n)))located.add(name);
      n=n.nextElementSibling;
    }
    let hasNote=false;
    for(let j=0;n?.localName==='p'&&j<8;j++,n=n.nextElementSibling){
      const t=label(n);
      if(source.test(t)){located.add(name);break}
      if(!t)continue;
      if(/^(?:[＊*†‡※]|註|說明|備註|Note\b)/i.test(t)){hasNote=true;continue}
      if(!hasNote||/^(?:第|表|圖|[一二三四五六七八九十]、)|[。！？].+/.test(t))break;
      hasNote=false;
    }
  }
  return {total:groups.size,found:located.size,missing:[...groups].filter(([k])=>!located.has(k)).map(([,indices])=>indices[0])};
}
export function scoreConference(rows,notices){
  const recognized=rows.filter(r=>r.expected);
  const rated=recognized.filter(r=>!r.separate);
  const passed=rated.filter(r=>r.status==='符合').length;
  const total=rated.length;
  const automatic=total?passed+'/'+total+'（'+(100*passed/total).toFixed(1)+'%）':'無可自動排版項目';
  const manual=recognized.filter(r=>r.note||r.separate&&![12,22].includes(r.id)).map(r=>r.id+' '+r.name+'　'+(r.note||r.actual));
  return {notices,manual,automatic,recognition:recognized.length+'/40（'+(recognized.length*2.5)+'%）'};
}
