import {ledgerStart,collectDestinations} from './measurement-bookmarks.js';
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const text=p=>Array.from(p.getElementsByTagNameNS(W,'t'),n=>n.textContent).join('').normalize('NFKC').replace(/\s/g,'');
const number=p=>text(p).match(/^(?:圖|表|table|fig(?:ure)?\.?)\d+(?:[-.‐‑]\d+)*/i)?.[0];
const valid=n=>Number.isInteger(n)&&n>=0;

// All destinations come from the disposable measurement copy. In particular,
// never scan for a prefix shared by the contents, a citation and a caption.
export async function readConferencePages(pdf){
  const items={},pages=[];
  let start=-1;
  for(let i=0;i<pdf.numPages;i++){
    const page=await pdf.getPage(i+1);
    const runs=(await page.getTextContent()).items.filter(t=>t.str?.trim());
    if(start<0&&runs.some(t=>t.str.trim()===ledgerStart))start=i;
    if(start>=0){items[i]=runs;continue}
    const mid=page.view[2]/2;
    const bottom=left=>Math.min(...runs.filter(t=>(t.transform[4]+t.width/2<mid)===left).map(t=>t.transform[5]));
    pages.push({left:bottom(true),right:bottom(false),text:runs.map(t=>t.str).join('').replace(/\s/g,'')});
  }
  if(start<1)throw Error('無法分離量測索引，已停止產生不可靠的頁碼。');
  const layout=await collectDestinations(pdf,start,items);
  return {pages,layout};
}

export function conferenceLocations(doc,ps,roles,embedded,layout){
  const body=doc.getElementsByTagNameNS(W,'body')[0];
  const all=Array.from(body.getElementsByTagNameNS(W,'p'));
  const ids=new Map(all.map((p,i)=>[p,i+1]));
  const blocks=Array.from(body.children);
  const tables=new Map();
  const page=p=>layout?.paragraphs[ids.get(p)];
  let index=0;
  for(const block of blocks){
    if(block.localName!=='tbl')continue;
    const t=layout?.tables[++index];
    if(!t)continue;
    // A repeated header bookmark can point at its last occurrence.
    const found=[...Object.values(t.S),...Object.values(t.R),...Object.values(t.E)].filter(valid);
    if(found.length)tables.set(block,[Math.min(...found),Math.max(...found)]);
  }
  function host(p){
    while(p&&p.parentElement!==body)p=p.parentElement;
    return p;
  }
  const position=p=>tables.get(host(p))?.[0]??page(host(p));
  const locate=i=>{
    const p=typeof i==='number'?ps[i]:i,n=position(p);
    const label=number(p)||(ids.has(p)?'第 '+ids.get(p)+' 段':'');
    return (valid(n)?'估第 '+(n+1)+' 頁 ':'未定位 ')+label;
  };
  if(!layout)return {locate:p=>typeof p==='number'?'第 '+ids.get(ps[p])+' 段':number(p)||'圖表',lines:[],issues:[]};
  const byPage=new Map(),issues=[],seen=new Map();
  const add=(n,label)=>{
    if(!valid(n)){issues.push(label+' 缺少頁面定位');return}
    if(!byPage.has(n))byPage.set(n,[]);
    byPage.get(n).push(label);
  };
  const captions=new Map(ps.map((p,i)=>[p,roles[i]]).filter(([,k])=>k==='figure'||k==='table'));
  for(const [p,k] of embedded)captions.set(p,k);
  let lastTable='';
  for(const p of all){
    if(p.parentElement===body&&/^\(?續下頁\)?$/.test(text(p))){
      add(position(p),lastTable+'「續下頁」');
      continue;
    }
    const k=captions.get(p);
    if(!k)continue;
    const n=position(p),tag=number(p)||'第 '+ids.get(p)+' 段';
    if(k==='figure'){
      const i=ps.indexOf(p);
      let j=i-1;while(j>=0&&roles[j]==='blank')j--;
      if(i>=0&&roles[j]==='image'&&page(ps[j])!==n)issues.push(tag+' 圖與圖說頁面不一致');
      add(n,tag);
    }else{
      const t=host(p).localName==='tbl'?host(p):p.nextElementSibling;
      const bounds=tables.get(t),count=seen.get(tag)||0;
      seen.set(tag,count+1);
      const title=tag+(count?'（續'+count+'）':'');
      lastTable=title;
      if(!bounds||bounds[0]!==n)issues.push(title+' 表說與表格起頁未能核對');
      add(n,title);
      if(bounds)for(let i=bounds[0]+1;i<=bounds[1];i++)add(i,title+' 跨頁');
    }
  }
  let unnamed=0;
  for(const [t,[begin,end]] of tables){
    if(captions.has(t.previousElementSibling)||Array.from(embedded.keys()).some(p=>host(p)===t))continue;
    unnamed++;
    for(let n=begin;n<=end;n++)add(n,'未編號表格 '+unnamed+(n>begin?' 跨頁':''));
  }
  const lines=Array.from(byPage).sort(([a],[b])=>a-b).map(([n,list])=>'第 '+(n+1)+' 頁　'+list.join('、'));
  return {locate,lines,issues};
}
