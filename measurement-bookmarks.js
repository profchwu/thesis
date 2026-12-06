const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const all=(p,k)=>Array.from(p.getElementsByTagNameNS(W,k));
const direct=(p,k)=>Array.from(p.children).filter(c=>c.namespaceURI===W&&c.localName===k);
const make=(doc,k)=>doc.createElementNS(W,'w:'+k);
const put=(n,k,v)=>n.setAttributeNS(W,'w:'+k,v);
export const ledgerStart='THESISLAYOUTAUDITSTART';
export function addMeasurementBookmarks(doc){
  const body=all(doc,'body')[0],tables=direct(body,'tbl'),paras=all(body,'p');
  const links=[];
  let id=all(doc,'bookmarkStart').reduce((m,n)=>Math.max(m,Number(n.getAttributeNS(W,'id'))||0),0)+1;
  const names=new Set(all(doc,'bookmarkStart').map(n=>n.getAttributeNS(W,'name')));
  function point(p,end,token){
    if(!p)return;
    let name='LayoutAudit'+id;
    while(names.has(name))name+='x';names.add(name);
    const a=make(doc,'bookmarkStart'),b=make(doc,'bookmarkEnd');put(a,'name',name);put(a,'id',id);put(b,'id',id++);
    const pr=direct(p,'pPr')[0],ref=end?null:pr?pr.nextSibling:p.firstChild;
    p.insertBefore(a,ref);p.insertBefore(b,ref);links.push({name,token});
  }
  for(const [i,t] of tables.entries()){
    const rows=direct(t,'tr');if(!rows.length)continue;
    for(const [edge,row] of [['S',rows[0]],['E',rows.at(-1)]]){
      for(const [j,c] of direct(row,'tc').entries()){
        const ps=direct(c,'p');point(edge==='S'?ps[0]:ps.at(-1),edge==='E','T'+(i+1)+edge+j);
      }
    }
    if(rows.length>2){
      for(const [j,row] of rows.entries()){
        const tc=direct(row,'tc').find(c=>all(c,'t').some(n=>n.textContent.trim()));
        if(tc)point(direct(tc,'p')[0],false,'T'+(i+1)+'R'+j);
      }
    }
  }
  for(const [i,p] of paras.entries()){
    // Paragraph numbers are shared with the website's formatting report.
    if(p.parentElement===body&&(all(p,'t').length||all(p,'drawing').length)){
      point(p,false,'P'+(i+1));
      if(all(p,'t').map(n=>n.textContent).join('').length>=25)point(p,true,'Q'+(i+1));
    }
  }
  const insert=direct(body,'sectPr')[0]||null;
  const run=value=>{
    const r=make(doc,'r'),t=make(doc,'t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
    t.textContent=value;r.append(t);return r;
  };
  function paragraph(newPage=false){
    const p=make(doc,'p'),pr=make(doc,'pPr');
    if(newPage)pr.append(make(doc,'pageBreakBefore'));
    const spacing=make(doc,'spacing');put(spacing,'line','250');put(spacing,'lineRule','exact');pr.append(spacing);p.append(pr);
    body.insertBefore(p,insert);return p;
  }
  paragraph(true).append(run(ledgerStart));
  let line;
  for(const [i,{name,token}] of links.entries()){
    if(i%6===0)line=paragraph();
    const link=make(doc,'hyperlink');put(link,'anchor',name);link.append(run(token));line.append(link,run('   '));
  }
}
export async function collectDestinations(pdf,first,itemsByPage){
  const result={tables:{},paragraphs:{},tops:{},ends:{}},refCache=new Map();
  for(let i=first;i<pdf.numPages;i++){
    const p=await pdf.getPage(i+1),links=await p.getAnnotations();
    const tokens=itemsByPage[i].filter(t=>/^(T\d+[SER]\d+|[PQ]\d+)$/.test(t.str.trim()));
    for(const a of links){
      const dst=typeof a.dest==='string'?await pdf.getDestination(a.dest):a.dest;
      if(!dst?.length||!a.rect)continue;
      const [x0,y0,x1,y1]=a.rect;
      const hits=tokens.filter(t=>{const x=t.transform[4]+t.width/2,y=t.transform[5]+t.height/3;return x>=x0-1&&x<=x1+1&&y>=y0-2&&y<=y1+2;});
      if(hits.length!==1)continue;
      const id=hits[0].str.trim(),ref=dst[0],key=typeof ref==='number'?'p'+ref:ref.num+'/'+ref.gen;
      if(!refCache.has(key))refCache.set(key,typeof ref==='number'?ref:await pdf.getPageIndex(ref));
      const n=refCache.get(key);if(n<0||n>=first)continue;
      if(id.startsWith('P')){
        result.paragraphs[id.slice(1)]=n;
        if(dst[1]?.name==='XYZ'&&Number.isFinite(dst[3]))result.tops[id.slice(1)]=dst[3];
      }
      else if(id.startsWith('Q'))result.ends[id.slice(1)]=n;
      else{
        const [,t,edge,cell]=id.match(/^T(\d+)([SER])(\d+)$/);
        const table=result.tables[t]??={S:{},E:{},R:{}};table[edge][cell]=n;
      }
    }
  }
  return result;
}
export async function measureLayout(file){
  const pdfjs=await import('./vendor/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',import.meta.url).href;
  const pdf=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
  try{
    const items={};let start=-1;
    // The measurement index is always the final, contiguous part of the PDF.
    for(let n=pdf.numPages;n>=1;n--){
      const page=await pdf.getPage(n),list=(await page.getTextContent()).items;
      items[n-1]=list;
      if(list.some(t=>t.str.trim()===ledgerStart)){start=n-1;break;}
    }
    if(start<0)return {tables:{},paragraphs:{},ends:{},short:new Set()};
    const layout=await collectDestinations(pdf,start,items);
    layout.pageCount=start;
    layout.short=new Set();
    for(const [id,last] of Object.entries(layout.ends)){
      if(!Number.isInteger(layout.paragraphs[id])||layout.paragraphs[id]>=last||layout.short.has(last))continue;
      const page=await pdf.getPage(last+1),text=await page.getTextContent();
      const runs=text.items.filter(t=>t.str?.trim()&&t.transform[5]>page.view[3]*.085&&t.transform[5]<page.view[3]*.92);
      if(runs.length&&runs.every(t=>t.transform[5]>page.view[3]*.72))layout.short.add(last);
    }
    return layout;
  }finally{await pdf.destroy();}
}
