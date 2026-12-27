// This module is loaded only by the conference formatter.
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const WP='http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const nodes=(p,k)=>Array.from(p.getElementsByTagNameNS(W,k));
const wp=(p,k)=>Array.from(p.getElementsByTagNameNS(WP,k));
const text=p=>nodes(p,'t').map(n=>n.textContent).join('').replace(/\s/g,'');
const isAbstract=/^(?:中文)?摘要$|^abstract$/i;
const keyword=/^(?:關鍵[詞字]|keywords?)[：:]/i;
const index=/^(?:目錄|表目錄|圖目錄|contents)$/i;
const fields=p=>nodes(p,'instrText').map(n=>n.textContent).join('');
export function arrangeFront(body,degree){
  const list=Array.from(body.children),ps=list.filter(n=>n.localName==='p');
  const s=ps.map(text),ab=s.findIndex(t=>isAbstract.test(t));
  const meta={titles:new Set(),small:new Set(),english:new Set(),moved:false};
  if(!degree||ab<1)return meta;
  const key=s.findIndex((t,i)=>i>ab&&keyword.test(t));
  const student=s.findIndex(t=>/^(研究生|學生|撰寫者|作者|student)[:：]/i.test(t));
  const degreeLine=s.findIndex(t=>/^[博碩]士(?:學位)?論文/.test(t));
  const stop=s.findIndex((t,i)=>i>ab&&(index.test(t)||/^第.{1,3}章/.test(t)));
  if(student<1||student>=ab||key<0||stop<key)throw Error('無法安全判斷學位原稿的題名、摘要及關鍵詞範圍，未重排原稿。');
  const titles=ps.slice(Math.max(0,degreeLine+1),student).filter(p=>text(p).length>=5&&!/大學$|學系$|研究所$/.test(text(p)));
  if(!titles.length)throw Error('無法確認封面題名，已停止轉換。');
  const date=s.findIndex((t,i)=>i>student&&i<ab&&/^(中華民國|民國|[12]\d{3}年)/.test(t));
  const end=date>=0?date+1:s.findIndex((t,i)=>i>student&&(isAbstract.test(t)||/^(誌謝|謝誌|致謝)$/.test(t)||nodes(ps[i],'drawing').length));
  const second=s.findIndex((t,i)=>i>key&&i<stop&&isAbstract.test(t));
  const key2=s.findIndex((t,i)=>i>second&&i<stop&&keyword.test(t));
  let en=second;
  if(second>key&&key2>second){
    // Blank lines between the English title, author and affiliation are
    // part of the same block. Stop at the previous language's keywords.
    const englishTitle=s.findIndex((t,i)=>i>key&&i<second&&/^[A-Za-z]/.test(t)&&t.length>15);
    if(englishTitle>key)en=englishTitle;
    else while(en>key+1&&!nodes(ps[en-1],'drawing').length&&s[en-1])en--;
    for(const p of ps.slice(en,second))meta.english.add(p);
  }
  const front=ps.slice(0,stop);
  if(front.some((p,i)=>p!==list[i]||fields(p).match(/\bTOC\b/)))throw Error('原稿前置區包含表格或複合目錄，無法安全移動摘要。');
  for(const p of titles)meta.titles.add(p);
  for(const p of ps.slice(0,degreeLine+1))meta.small.add(p);
  if(date>=0)meta.small.add(ps[date]);
  const cover=ps.slice(0,end);
  const ordered=Array.from(new Set([...titles,ps[student],...cover.filter(text),...cover,...ps.slice(ab,key+1),
    ...(second>key&&key2>second?ps.slice(en,key2+1):[]),...front]));
  if(ordered.length!==front.length||ordered.some(p=>!front.includes(p)))throw Error('前置段落比對失敗。');
  for(const p of ordered)body.insertBefore(p,ps[stop]);
  meta.moved=true;
  return meta;
}

// Preserve non-page header content; merging unrelated running headers
// would silently discard author text.
export async function reconcileSections(zip,sections,end,degree,noPages){
  if(sections.length<2)return;
  const rel=new DOMParser().parseFromString(await zip.file('word/_rels/document.xml.rels').async('string'),'application/xml');
  const seen=new Map();
  for(const section of sections)for(const kind of ['headerReference','footerReference']){
    for(const ref of nodes(section,kind)){
      const id=ref.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
      const target=Array.from(rel.documentElement.children).find(n=>n.getAttribute('Id')===id)?.getAttribute('Target');
      const file=target&&zip.file(target.startsWith('/')?target.slice(1):'word/'+target);
      if(!file)throw Error('頁首頁尾關聯不完整，已停止排版。');
      const part=new DOMParser().parseFromString(await file.async('string'),'application/xml');
      const key=kind+ref.getAttributeNS(W,'type'),value=text(part);
      const pageOnly=/\bPAGE\b/i.test(fields(part))&&/^[IVXLCDM\d]*$/i.test(value);
      if(!value&&!nodes(part,'drawing').length&&!nodes(part,'pict').length||noPages&&pageOnly)continue;
      if(degree&&kind==='headerReference'&&!value)continue;
      if(seen.has(key)&&seen.get(key).target!==target)throw Error('有多組不同的文字頁首頁尾，為避免遺失內容，已停止合併。');
      seen.set(key,{ref,target});
    }
  }
  for(const k of ['headerReference','footerReference'])for(const ref of nodes(end,k))ref.remove();
  for(const {ref} of seen.values())end.prepend(ref.cloneNode(true));
  if(degree)for(const k of ['titlePg','pgNumType'])for(const n of nodes(end,k))n.remove();
}
export function planSpans(body,ps,roles,start,width,degree){
  const list=Array.from(body.children),first=list.indexOf(ps[start]),wide=new Set(),groups=[],tables=new Set(),pictures=new Set();
  const appendix=list.findIndex((p,i)=>degree&&i>=first&&p.localName==='p'&&/^附錄.{0,5}問卷/.test(text(p))&&!fields(p));
  const empty=p=>p?.localName==='p'&&!text(p)&&!nodes(p,'drawing').length&&!nodes(p,'pict').length;
  const mark=(i,j)=>{for(;i<=j;i++)wide.add(list[i])};
  for(let i=first;i<list.length;i++){
    const p=list[i];
    if(p.localName==='tbl'){
      const grid=nodes(p,'tblGrid')[0],columns=grid?nodes(grid,'gridCol'):[];
      const natural=columns.reduce((n,c)=>n+Number(c.getAttributeNS(W,'w')),0);
      if((columns.length>=4&&natural>width)||columns.length>=6||appendix>=0&&i>=appendix){
        tables.add(p);
        let a=i,b=i;
        if(a>first&&/^(表|table)\d/i.test(text(list[a-1])))a--;
        if(list[b+1]&&/^(資料來源|[（(]續下頁|備註|註[:：]|source:)/i.test(text(list[b+1])))b++;
        mark(a,b);
      }
      continue;
    }
    if(p.localName!=='p'||!nodes(p,'drawing').length)continue;
    const multi=wp(p,'anchor').length>1;
    if(multi){
      let j=i;
      while(j+1<list.length&&list[j+1].localName==='p'&&(empty(list[j+1])||nodes(list[j+1],'drawing').length))j++;
      groups.push(list.slice(i,j+1));mark(i,j);pictures.add(p);i=j;continue;
    }
    let j=i+1;while(empty(list[j]))j++;
    const caption=list[j]?.localName==='p'&&/^(圖|fig(?:ure)?\.?)\d/i.test(text(list[j]));
    const dimension=wp(p,'extent')[0];
    const full=dimension&&Number(dimension.getAttribute('cx'))>width*635;
    if(caption){
      roles[ps.indexOf(list[j])]='figure';
      if(full){mark(i,j);pictures.add(p)}
    }else if(full&&!wp(p,'anchor').some(n=>n.getAttribute('behindDoc')==='1')&&!degree){
      mark(i,i);pictures.add(p);
    }
  }
  if(appendix>=0)mark(appendix,list.length-2);
  return {list,wide,tables,pictures,groups,appendix,first};
}
export function inlinePicture(p){
  for(const a of wp(p,'anchor')){
    const n=p.ownerDocument.createElementNS(WP,'wp:inline');
    for(const c of Array.from(a.children))if(['extent','effectExtent','docPr','cNvGraphicFramePr','graphic'].includes(c.localName))n.append(c);
    a.replaceWith(n);
  }
}
export function insertSpans(plan,split,set,available){
  const {list,wide,groups,first}=plan;
  const prop=p=>set(p,'pPr');
  const tiny=p=>set(prop(p),'spacing',{line:1,lineRule:'exact',before:0,after:0});
  // The anchor origin of a floating group is relative to its own paragraph.
  // Preserve that origin when collapsing the intervening empty lines.
  for(const group of groups){
    let offset=0;
    const bounds=group.flatMap(p=>wp(p,'anchor')).flatMap(anchor=>{
      const x=wp(anchor,'positionH')[0],pos=x&&wp(x,'posOffset')[0],extent=wp(anchor,'extent')[0];
      return x?.getAttribute('relativeFrom')==='column'&&pos&&extent?[{pos,x:Number(pos.textContent),w:Number(extent.getAttribute('cx'))}]:[];
    });
    if(bounds.length){
      const left=Math.min(...bounds.map(b=>b.x)),right=Math.max(...bounds.map(b=>b.x+b.w));
      const shift=Math.round((available*635-right-left)/2);
      for(const b of bounds)b.pos.textContent=String(b.x+shift);
    }
    for(const p of group){
      for(const n of wp(p,'positionV')){
        const y=wp(n,'posOffset')[0];
        if(y&&n.getAttribute('relativeFrom')==='paragraph')y.textContent=String(Number(y.textContent)+offset);
      }
      offset+=Math.round(12*1.5*1.53*12700);
      tiny(p);set(prop(p),'keepNext',{val:0});
    }
    set(prop(group[0]),'pageBreakBefore',{val:1});
    const next=group.at(-1).nextElementSibling;
    if(next?.localName==='p')set(prop(next),'pageBreakBefore',{val:1});
  }

  let columns=2;
  for(const p of list.slice(first)){
    if(p.localName==='sectPr')break;
    const n=wide.has(p)?1:2;
    if(n===columns)continue;
    if(p!==list[first]){
      const spacer=p.ownerDocument.createElementNS(W,'w:p');
      tiny(spacer);p.before(spacer);split(spacer,columns,true);
    }
    columns=n;
  }
  return {columns};
}
