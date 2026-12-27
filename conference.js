import {embeddedCaptions,bibHeading,referenceLists,sequenceIssues,sourceNotes,scoreConference} from './conference-checks.js';
import {arrangeFront,reconcileSections,planSpans,inlinePicture,insertSpans} from './conference-flow.js';
import {labels,keys} from './conference-rules.js';
import {verifyOriginal} from './content-guard.js';
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const all=(p,k)=>Array.from(p.getElementsByTagNameNS(W,k));
const child=(p,k)=>Array.from(p?.children||[]).find(n=>n.namespaceURI===W&&n.localName===k);
const attr=(p,k='val')=>p?.getAttributeNS(W,k);
const txt=p=>all(p,'t').map(t=>t.textContent).join('').trim();
const order={pPr:'pStyle keepNext keepLines pageBreakBefore widowControl numPr suppressLineNumbers pBdr shd tabs snapToGrid spacing ind contextualSpacing jc outlineLvl rPr sectPr',rPr:'rStyle rFonts b bCs i iCs caps smallCaps strike color spacing w kern position sz szCs highlight u vertAlign lang',sectPr:'headerReference footerReference type pgSz pgMar paperSrc pgBorders lnNumType pgNumType cols docGrid',tblPr:'tblStyle tblpPr tblOverlap bidiVisual tblStyleRowBandSize tblStyleColBandSize tblW jc tblCellSpacing tblInd tblBorders shd tblLayout tblCellMar tblLook'};
function set(p,k,props={}){
  let n=child(p,k);
  if(!n){
    n=p.ownerDocument.createElementNS(W,'w:'+k);
    const seq=order[p.localName]?.split(' ');
    p.insertBefore(n,seq?Array.from(p.children).find(c=>seq.indexOf(c.localName)>seq.indexOf(k))||null:/Pr$/.test(k)?p.firstChild:null);
  }
  for(const [a,v] of Object.entries(props))n.setAttributeNS(W,'w:'+a,v);
  return n;
}
const parse=s=>new DOMParser().parseFromString(s,'application/xml');
const save=d=>new XMLSerializer().serializeToString(d);
const cm=n=>Math.round(n*1440/2.54);
const names={title:14,author:16,unit:16,email:16,abstract:21,keywords:25,h1:29,h2:30,figure:33,table:34,thanks:37,reference:39};
const abs=/^(摘要|abstract)[:：]?$/i,kw=/^(關鍵[詞字]|key\s*words?)\s*[:：]?/i;
function classify(ps){
  const strings=ps.map(txt),first=strings.findIndex(Boolean);
  const summary=strings.findIndex(t=>abs.test(t.replace(/\s/g,''))||/^(摘要|abstract)[:：]/i.test(t));
  const heading=strings.findIndex(t=>/^(?:[1１][.、．]\s*|前言$|Introduction$)/i.test(t));
  const boundary=summary>=0?summary:heading;
  if(first<0||boundary<=first)throw Error('無法安全判定題名與正文分界，需有獨立摘要或第一節標題。');
  let refs=false,mail=false;
  return ps.map((p,i)=>{
    const t=strings[i],s=t.replace(/\s/g,'');
    if(i===first)return 'title';
    if(!t)return all(p,'drawing').length||all(p,'pict').length?'image':'blank';
    if(i<boundary){
      if(/@|e-?mail/i.test(t)){mail=true;return 'email'}
      if(mail||/大學|學院|系所|公司|研究所|研究中心|單位|university|department|institute|college/i.test(t))return 'unit';
      return 'author';
    }
    if(/^(參考文獻|參考資料|references|bibliography)$/i.test(s)){refs=true;return 'refTitle'}
    if(/^附錄/.test(s))refs=false;
    if(refs)return bibHeading(s)?'refGroup':'reference';
    if(abs.test(s))return 'abstract';
    if(/^(摘要|abstract)[:：]/i.test(s))return 'inlineAbstract';
    if(kw.test(t))return 'keywords';
    if(/^(誌謝|致謝|謝誌|acknowledg[e]?ments?)$/i.test(s))return 'thanks';
    if(/^(圖|fig(?:ure)?\.?)\s*\d+\s*[:：.、\s]/i.test(t))return 'figure';
    if(/^(表|table)\s*\d+\s*[:：.、\s]/i.test(t))return 'table';
    if(/^第.{1,3}節/.test(t))return 'h2';
    if(/^\d+(\.\d+)+\.?(?:\s|[\u3400-\u9fff])/.test(t)||/^Heading[2-9]$/i.test(attr(all(p,'pStyle')[0])))return 'h2';
    if(/^(?:\d+[.、．](?!\d)|第.{1,3}章|前言$|Introduction$)/i.test(t)||/^Heading1$/i.test(attr(all(p,'pStyle')[0])))return 'h1';
    if(p.getElementsByTagNameNS('*','oMath').length||/[=＝].*[（(]\d+[）)]$/.test(t))return 'equation';
    return 'body';
  });
}
function publicationRange(s){
  // Quoted article followed by the journal, or the book before the
  // publisher, location and year in the uploaded numeric citation style.
  let article=s.match(/[”"]\s*[,，]?\s*([^,，]+)[,，]/);
  if(!article){
    const journal=s.match(/[.?!。]\s+([A-Za-z][^.!?。,，]{2,100})[,，]\s*\d+(?:\s*\(\d+.*?\))?[,，]/);
    if(journal)article=journal;
  }
  if(article){
    const start=article.index+article[0].indexOf(article[1]);
    return [start,start+article[1].length];
  }
  const parts=s.split(/[,，]/);
  if(!/[（(]\d{4}[）)]/.test(s)&&parts.length>=5&&!/[“”"]|\b(?:vol|pp)\./i.test(s)&&/\d{4}/.test(parts.at(-1))){
    const title=parts.at(-4).trim(),start=parts.slice(0,-4).join(',').length+1+parts.at(-4).indexOf(title);
    if(title&&start>0)return [start,start+title.length];
  }
}
function style(p,role,c){
  const {v}=c,pr=set(p,'pPr'),head=['h1','h2','refTitle','thanks','abstract'].includes(role);
  const front=['author','unit','email'].includes(role),caption=['figure','table'].includes(role);
  const specified=v[names[role]];
  const size=typeof specified==='number'?specified:head?v[29]:v[28];
  const bold=head||role==='title'&&c.title==='b'||front&&c.author==='b';
  const ital=front&&c.author==='i'||role==='title'&&c.title==='i';
  const align=role==='h2'||role==='h1'&&c.left?'left':head||front||caption||role==='image'||role==='title'?'center':role==='reference'?'left':'both';
  set(pr,'jc',{val:align});
  set(pr,'pageBreakBefore',{val:0});set(pr,'snapToGrid',{val:0});
  set(pr,'keepNext',{val:+(head||role==='image'||role==='table'||front||role==='title')});
  set(pr,'keepLines',{val:+(head||caption||front||role==='title')});
  const gap=head&&v[31]?100:0;
  set(pr,'spacing',{before:0,after:0,beforeLines:gap,afterLines:gap,beforeAutospacing:0,afterAutospacing:0,...(v[9]?{line:Math.round(v[9]*240),lineRule:'auto'}:{})});
  const ind=set(pr,'ind');for(const a of Array.from(ind.attributes))ind.removeAttributeNode(a);
  set(pr,'ind',role==='reference'&&v[40]?{left:300,hanging:300}:{left:0,right:0,firstLine:0});
  // A reference title may span runs. Only split plain text runs, keeping
  // punctuation, field instructions, numbers and spaces exactly as supplied.
  const raw=all(p,'t').map(t=>t.textContent).join('');
  const label=role==='keywords'&&v[25]?raw.trimStart().match(kw)?.[0]:'';
  const labelEnd=label?raw.indexOf(label)+label.length:0;
  const publication=role==='reference'&&v[40]&&publicationRange(raw);
  const marker=v[17]&&['author','unit'].includes(role)&&raw.match(/^\d{1,2}(?=[\u3400-\u9fffA-Za-z])/)?.[0];
  for(const cut of [marker?.length,labelEnd,...(publication||[])].filter(Boolean)){
    let offset=0;
    for(const r of all(p,'r')){
      const t=child(r,'t'),length=all(r,'t').reduce((n,x)=>n+x.textContent.length,0);
      if(t&&cut>offset&&cut<offset+length&&Array.from(r.children).every(n=>['rPr','t'].includes(n.localName))&&all(r,'t').length===1){
        const suffix=r.cloneNode(true),rest=child(suffix,'t'),point=cut-offset;
        rest.textContent=t.textContent.slice(point);t.textContent=t.textContent.slice(0,point);
        for(const text of [t,rest])text.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
        r.after(suffix);break;
      }
      offset+=length;
    }
  }
  let pos=0;
  for(const r of all(p,'r')){
    if(!all(r,'t').length)continue;
    const rp=set(r,'rPr'),fonts=set(rp,'rFonts');
    if(v[26]){fonts.removeAttributeNS(W,'eastAsiaTheme');set(rp,'rFonts',{eastAsia:v[26]})}
    if(v[27]){for(const k of ['asciiTheme','hAnsiTheme'])fonts.removeAttributeNS(W,k);set(rp,'rFonts',{ascii:v[27],hAnsi:v[27]})}
    if(size)for(const k of ['sz','szCs'])set(rp,k,{val:size*2});
    if(role!=='cell'){
      set(rp,'b',{val:+(bold||pos<labelEnd)});
      if(role!=='reference')set(rp,'i',{val:+ital});
      else if(publication)set(rp,'i',{val:+(pos>=publication[0]&&pos<publication[1])});
    }
    pos+=all(r,'t').reduce((n,t)=>n+t.textContent.length,0);
    if(v[17]&&['author','unit'].includes(role)&&/^\d+(?:[,，]\d+)*$/.test(txt(r)))set(rp,'vertAlign',{val:'superscript'});
  }
}
function section(s,n,gap,page,height,m,continuous){
  if(continuous)set(s,'type',{val:'continuous'});
  set(s,'pgSz',{w:page,h:height,orient:'portrait'});
  set(s,'pgMar',{...m,gutter:0});
  const cols=set(s,'cols',{num:n,space:gap,equalWidth:1,sep:0});
  cols.replaceChildren();
  child(s,'docGrid')?.remove();
}
async function proof(blob,progress){
  const {conferencePreview}=await import('./browser-pagination.js?v=assets2');
  const pdf=await conferencePreview(blob,progress);
  const js=await import('./vendor/pdf.mjs');
  js.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',import.meta.url).href;
  const file=await js.getDocument({data:new Uint8Array(await pdf.arrayBuffer()),isEvalSupported:false}).promise;
  try{
    const pages=[];
    for(let i=1;i<=file.numPages;i++){
      const p=await file.getPage(i),mid=p.view[2]/2;
      const runs=(await p.getTextContent()).items.filter(t=>t.str.trim());
      const bottom=side=>Math.min(...runs.filter(t=>(t.transform[4]+t.width/2<mid)===side).map(t=>t.transform[5]));
      pages.push({left:bottom(true),right:bottom(false),text:runs.map(t=>t.str).join('').replace(/\s/g,'')});
    }
    return pages;
  }finally{await file.destroy()}
}
export async function formatConference(bytes,profile,selected,preview,progress){
  const c=structuredClone(profile),v=c.v;
  for(const [k,id] of Object.entries(keys))if(selected[k]!=null)v[id]=selected[k];else delete v[id];
  const zip=await JSZip.loadAsync(bytes),doc=parse(await zip.file('word/document.xml').async('string'));
  const body=all(doc,'body')[0],degree=!!selected.fromDegree;
  const original=new Map(Array.from(body.children,(p,i)=>[p,i]));
  const meta=arrangeFront(body,degree);
  const frontOrder=meta.moved?Array.from(body.children,p=>original.get(p)):null;
  const ps=Array.from(body.children).filter(n=>n.localName==='p'),roles=classify(ps);
  let appendix=false;
  for(const [i,p] of ps.entries()){
    const code=all(p,'instrText').map(n=>n.textContent).join(''),s=txt(p).replace(/\s/g,'');
    if(/\bPAGEREF\b/.test(code)){roles[i]='index';continue}
    if(/^(?:表|圖)?目錄$/.test(s)){roles[i]='indexTitle';continue}
    if(meta.titles.has(p))roles[i]='title';
    if(meta.english.has(p))roles[i]='abstractMeta';
    if(meta.small.has(p))roles[i]='unit';
    if(degree&&/^附錄.{0,5}問卷/.test(s))appendix=true;
    if(appendix)roles[i]='appendix';
    else if(all(p,'drawing').length&&!Array.from(p.children).some(r=>r.localName==='r'&&child(r,'t')?.textContent.trim()))roles[i]='image';
    else if(/^表\d+[-‐]\d+/.test(s)&&p.nextElementSibling?.localName==='tbl')roles[i]='table';
  }
  const at=k=>roles.indexOf(k),start=v[20]==='正文起雙欄'?at('h1'):at('abstract')>=0?at('abstract'):at('inlineAbstract')>=0?at('inlineAbstract'):at('h1');
  if(start<1)throw Error('找不到適合的雙欄起點，已保留原稿。');
  const sections=all(doc,'sectPr'),end=child(body,'sectPr')||set(body,'sectPr');
  const page=v[1]==='Letter'?12240:v[1]==='A4'?11906:+attr(child(end,'pgSz'),'w')||11906;
  const height=v[1]==='Letter'?15840:v[1]==='A4'?16838:+attr(child(end,'pgSz'),'h')||16838;
  const m=Object.fromEntries(['top','bottom','left','right'].map((k,i)=>[k,v[i+2]?cm(v[i+2]):+attr(child(end,'pgMar'),k)||1440]));
  const available=page-m.left-m.right;
  const length=x=>String(x).endsWith('字元')?parseFloat(x):cm(x);
  const gap=v[8]?/字元/.test(v[8])&&/字元/.test(v[7])?Math.round(available*length(v[8])/(2*length(v[7])+length(v[8]))):/字元/.test(v[8])?Math.round(length(v[8])*(v[28]||10)*20):length(v[8]):v[7]&&!/字元/.test(v[7])?available-2*length(v[7]):360;
  const width=Math.floor((available-gap)/2);
  if(width<720||gap<0||height-m.top-m.bottom<720)throw Error('規範的頁面、邊界和欄距無法容納雙欄。');
  const changes=['研討會雙欄排版，欄寬 '+(width/cm(1)).toFixed(2)+' cm，欄距 '+(gap/cm(1)).toFixed(2)+' cm','題名、作者資料通欄，第 '+(start+1)+' 段起雙欄','保留所有原稿文字、數字與圖表資料，僅調整版面。'];
  const flow=planSpans(body,ps,roles,start,width,degree);
  if(meta.moved)changes.push('學位原稿轉研討會格式。前移中英文題名、摘要和關鍵詞，保留誌謝、目錄及附錄，不沿用學位頁碼與底圖。');
  changes.push('自動跨欄：'+flow.tables.size+' 個寬表區塊、'+flow.pictures.size+' 組大圖。');
  const warnings=[],locations=ps.flatMap((p,i)=>names[roles[i]]?['第 '+(i+1)+' 段　'+txt(p).slice(0,40)]:[]);
  // Authoring templates often end the title block with a hard break.
  // Keep actual text and objects, but let the abstract flow on page one.
  const intro=roles.indexOf('h1'),key=roles.indexOf('keywords');
  const through=degree?ps.length-1:intro>=0?intro:key>=0?key:start;
  let released=0;
  for(const p of ps.slice(0,through+1)){
    for(const br of all(p,'br')){
      if(!['page','column'].includes(attr(br,'type'))||br.closest('drawing,pict,txbxContent'))continue;
      if(txt(p)&&all(p,'t').some(t=>br.compareDocumentPosition(t)&4)&&all(p,'t').some(t=>br.compareDocumentPosition(t)&2))br.removeAttributeNS(W,'type');
      else br.remove();
      released++;
    }
  }
  if(released)changes.push('已解除首頁題名至前言間的 '+released+' 個強制換頁或換欄。');
  if(preview)return {changes,warnings,locations};
  await reconcileSections(zip,sections,end,degree,v[11]);
  for(const s of sections)if(s!==end)s.remove();
  const split=(p,n,continuous)=>{
    const s=end.cloneNode(true);
    for(const k of ['headerReference','footerReference'])for(const ref of all(s,k))ref.remove();
    section(s,n,gap,page,height,m,continuous);
    set(p,'pPr').append(s);return s;
  };
  const groups=new Set(flow.groups.flat()),drawings=new Map();
  for(const [i,p] of ps.entries()){
    const role=roles[i],pr=set(p,'pPr');
    if(role==='image'||all(p,'drawing').length){
      if(!groups.has(p))inlinePicture(p);
      for(const drawing of all(p,'drawing'))drawings.set(drawing,drawing.cloneNode(true));
    }
    style(p,role,c);
    if(role==='image')set(pr,'jc',{val:'center'});
    if(role==='body'||role==='reference')set(pr,'widowControl',{val:0});
    if(role==='index'||role==='indexTitle'){
      set(pr,'keepNext',{val:+(role==='indexTitle')});set(pr,'keepLines',{val:1});
      set(pr,'jc',{val:role==='index'?'left':'center'});
      child(pr,'pStyle')?.remove();
      const tabs=set(pr,'tabs');tabs.replaceChildren();set(tabs,'tab',{val:'right',pos:width-60,leader:'dot'});
    }
    if(meta.english.has(p))set(pr,'jc',{val:'center'});
    if(role==='body'&&/^(?:資料來源|圖片來源|來源|source)\s*[:：]/i.test(txt(p)))set(pr,'jc',{val:'left'});
    if(role==='appendix')set(pr,'jc',{val:'left'});
    if(meta.small.has(p)||role==='index'||role==='indexTitle'||meta.english.has(p)){
      for(const r of all(p,'r')){
        const rp=set(r,'rPr');set(rp,'b',{val:+(role==='indexTitle'||p===Array.from(meta.english)[0])});
        set(rp,'i',{val:0});
        for(const k of ['sz','szCs'])set(rp,k,{val:2*(role==='index'?v[39]||9:v[28]||10)});
        if(meta.small.has(p))child(rp,'vertAlign')?.remove();
      }
    }
    if(degree&&i<start)for(const br of all(p,'br'))br.remove();
    if(role==='figure'){
      for(let j=i-1;j>=start&&roles[j]==='blank';j--)set(set(ps[j],'pPr'),'keepNext',{val:1});
    }
  }
  for(const p of ps.slice(0,through+1)){
    if(!txt(p)&&!p.querySelector('drawing,pict,object,br,fldChar,footnoteReference,oMath')){
      set(set(p,'pPr'),'spacing',{line:1,lineRule:'exact',before:0,after:0});
    }
  }
  const front=split(ps[start-1],1,true);
  for(const ref of Array.from(end.children).filter(n=>['headerReference','footerReference'].includes(n.localName)))front.insertBefore(ref.cloneNode(true),front.firstChild);
  let tail=body.lastElementChild.previousElementSibling;
  if(v[10]&&tail?.localName==='tbl'){
    tail=doc.createElementNS(W,'w:p');body.insertBefore(tail,end);
    set(set(tail,'pPr'),'spacing',{line:1,lineRule:'exact'});
  }
  const balanced=v[10]&&tail?.localName==='p';
  for(const [drawing,copy] of drawings)drawing.replaceWith(copy);
  const prior=new Map(ps.map((p,i)=>[p,i]));
  const span=insertSpans(flow,split,set,available);
  const positions=Array.from(body.children).filter(p=>p.localName==='p').map(p=>prior.get(p));
  if(balanced)split(tail,span.columns,true);
  section(end,balanced?1:span.columns,gap,page,height,m,true);
  for(const t of all(body,'tbl')){
    const spanWidth=flow.tables.has(t)?available:width;
    const pr=set(t,'tblPr');set(pr,'tblW',{w:spanWidth,type:'dxa'});set(pr,'tblInd',{w:0,type:'dxa'});set(pr,'tblLayout',{type:'fixed'});
    const cols=all(t,'gridCol'),sum=cols.reduce((s,n)=>s+Number(attr(n,'w')),0);
    if(sum)for(const n of cols)n.setAttributeNS(W,'w:w',Math.round(spanWidth*Number(attr(n,'w'))/sum));
    if(flow.tables.has(t)){
      set(pr,'jc',{val:'center'});
      for(const side of ['left','right'])set(set(pr,'tblCellMar'),side,{type:'dxa',w:28});
      for(const row of all(t,'tr')){
        const rp=set(row,'trPr');set(rp,'cantSplit',{val:1});
        for(const h of all(rp,'trHeight'))h.remove();
      }
    }
    for(const cell of all(t,'tc')){
      const cp=set(cell,'tcPr');set(cp,'tcW',{type:'auto',w:0});
      for(const p of all(cell,'p')){
        style(p,'cell',c);
        if(flow.tables.has(t)){
          set(set(p,'pPr'),'jc',{val:txt(p).length<20?'center':'left'});
          if(cols.length>=9)for(const sz of [...all(p,'sz'),...all(p,'szCs')])if(+attr(sz)>18)sz.setAttributeNS(W,'w:val','18');
        }
      }
    }
  }
  for(const p of all(doc,'p'))if(!child(p,'pPr')&&txt(p)&&!p.closest('drawing,pict'))style(p,'body',c);
  for(const drawing of all(doc,'drawing')){
    const host=drawing.closest('p');
    if(groups.has(host))continue;
    const extent=drawing.getElementsByTagNameNS('*','extent')[0];
    if(!extent)continue;
    const factor=Math.min(1,(flow.wide.has(host)?available:width)*635/Number(extent.getAttribute('cx')),
      (height-m.top-m.bottom-700)*635/Number(extent.getAttribute('cy')));
    if(factor<1)for(const el of [extent,...drawing.getElementsByTagNameNS('*','ext')])for(const k of ['cx','cy'])if(el.hasAttribute(k))el.setAttribute(k,Math.round(el.getAttribute(k)*factor));
  }
  for(const [p,kind] of embeddedCaptions(doc))style(p,kind,c);
  let pageFields=false,unresolved=false;
  for(const f of zip.file(/^word\/(header|footer)\d+\.xml$/)){
    const h=parse(await f.async('string'));
    for(const p of all(h,'p')){
      const code=all(p,'instrText').map(n=>n.textContent).join('')+all(p,'fldSimple').map(n=>attr(n,'instr')).join('');
      if(!/\bPAGE\b/i.test(code))continue;
      pageFields=true;
      if(!v[11])continue;
      if(!all(p,'fldSimple').length&&!all(p,'fldChar').some(n=>attr(n,'fldCharType')==='separate'))unresolved=true;
      // Hide only the field result. Never hide other header or footer text.
      for(const field of all(p,'fldSimple'))if(/^\s*PAGE\b/i.test(attr(field,'instr')))
        for(const r of all(field,'r'))set(set(r,'rPr'),'vanish',{val:1});
      let codeText='',showing=false;
      for(const r of all(p,'r')){
        const type=attr(child(r,'fldChar'),'fldCharType');
        if(type==='begin'||type==='end'){codeText='';showing=false}
        codeText+=all(r,'instrText').map(n=>n.textContent).join('');
        if(type==='separate')showing=/^\s*PAGE\b/i.test(codeText);
        if(showing&&all(r,'t').length)set(set(r,'rPr'),'vanish',{val:1});
      }
    }
    if(v[11])zip.file(f.name,save(h));
  }
  const bracketLists=v[40]?(await referenceLists(zip,ps,roles,true)).changed:[];
  if(bracketLists.length)changes.push('參考文獻自動編號改用方括號，保留各組原有序號。');
  zip.file('word/document.xml',save(doc));
  if(zip.file('word/settings.xml')){
    const settings=parse(await zip.file('word/settings.xml').async('string'));
    for(const n of [...all(settings,'updateFields'),...all(settings,'noColumnBalance')])n.remove();
    zip.file('word/settings.xml',save(settings));
  }
  const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  await verifyOriginal(bytes,blob,[],false,true,frontOrder,bracketLists);
  changes.push('下載檔已逐段比對原稿文字、數字、表格、公式與媒體。');
  const pages=v[10]||v[12]||degree?await proof(blob,progress):[];
  const downloaded=await JSZip.loadAsync(await blob.arrayBuffer());
  const checked=parse(await downloaded.file('word/document.xml').async('string'));
  const checkedPs=Array.from(all(checked,'body')[0].children).filter(n=>n.localName==='p').filter((_,i)=>positions[i]!==undefined);
  if(checked.querySelector('parsererror')||all(checked,'sz').some(n=>attr(n)==='NaN'))throw Error('輸出格式無效，已停止下載。');
  const result=await audit({degree,doc:checked,zip:downloaded,v,c,roles,ps:checkedPs,pages,width,gap,balanced,front:all(checked,"sectPr")[0],start,m,pageFields,unresolved});
  return {start,changes,locations,warnings:result.rows.filter(r=>['不符','待確認'].includes(r.status)).map(r=>r.name+'　'+r.where+'　'+r.actual),blob,...result};
}

async function audit({degree,doc,zip,v,c,roles,ps,pages,width,gap,balanced,front,start,m,pageFields,unresolved}){
  const embedded=embeddedCaptions(doc);
  const visible=new Map([...embedded].filter(([p])=>!p.closest('Fallback')||!Array.from(p.closest('AlternateContent')?.getElementsByTagNameNS('*','Choice')||[]).some(n=>txt(n).includes(txt(p)))));
  const ordered=new Map(ps.map((p,i)=>[p,roles[i]]));
  for(const [p,k] of visible)ordered.set(p,k);
  const captions=all(doc,'p').filter(p=>ordered.has(p));
  const kinds=captions.map(p=>ordered.get(p));
  const ids=k=>roles.flatMap((x,i)=>x===k?[i]:[]);
  const locate=i=>{
    const paragraph=typeof i==='number'?ps[i]:i;
    const needle=txt(paragraph).replace(/\s/g,'').slice(0,18);
    const tag=typeof i==='number'?'':needle.match(/^(?:圖|表|table|fig(?:ure)?\.?)\d+(?:[-.]\d+)*/i)?.[0];
    const hits=pages.flatMap((p,j)=>needle&&p.text.includes(needle)?[j]:[]);
    const n=(roles[i]==='index'||i<=roles.indexOf('keywords')||roles[i]==='thanks')?hits[0]:hits.at(-1);
    return (needle&&n>=0?'估第 '+(n+1)+' 頁 ':'')+(typeof i==='number'?'第 '+(i+1)+' 段':tag||needle);
  };
  const notices=[];
  const rows=labels.map((name,i)=>({id:i+1,name,expected:Array.isArray(v[i+1])?v[i+1].join('–'):String(v[i+1]??''),actual:'',where:'全文',status:v[i+1]!=null?'待確認':'未指定'}));
  const check=(id,ok,actual,where='全文')=>{
    const row=rows[id-1];if(!row.expected)return;
    Object.assign(row,{status:ok===null?'待確認':ok?'符合':'不符',actual:String(actual),where});
  };
  const allS=all(doc,'sectPr'),cols=allS.find(s=>attr(child(s,'cols'),'num')==='2');
  check(1,allS.every(s=>+attr(child(s,'pgSz'),'w')===(v[1]==='A4'?11906:12240)),v[1]);
  for(const [i,k] of ['top','bottom','left','right'].entries())check(i+2,allS.every(s=>+attr(child(s,'pgMar'),k)===cm(v[i+2])),m[k]/cm(1)+' cm');
  check(6,!!cols,cols?'雙欄':'未分欄');
  const equal=!!cols&&+attr(child(cols,'cols'),'space')===gap;
  check(7,equal&&(/字元/.test(v[7])?Math.abs(width/gap-parseFloat(v[7])/parseFloat(v[8]))<.05:Math.abs(width-cm(v[7]))<5),(width/cm(1)).toFixed(3)+' cm');
  check(8,equal,(gap/cm(1)).toFixed(3)+' cm');
  const prose=all(doc,'p').filter(p=>txt(p)&&!p.closest('txbxContent')&&
    !all(p,'drawing').length);
  check(9,prose.every(p=>+attr(child(child(p,'pPr'),'spacing'),'line')===Math.round(v[9]*240)),v[9]+' 倍');
  const last=pages.at(-1),delta=last?Math.abs(last.left-last.right):Infinity;
  check(10,balanced&&delta<=(v[28]||10)*2.5,Number.isFinite(delta)?'兩欄末行相差 '+delta.toFixed(1)+' pt':'末頁僅一欄','第 '+pages.length+' 頁');
  const linked=allS.some(s=>all(s,'footerReference').length||all(s,'headerReference').length);
  check(11,(!linked||!unresolved)&&!all(doc,'instrText').some(n=>/\bPAGE\b/i.test(n.textContent))||null,pageFields?(linked?'已隱藏動態頁碼，保留頁首頁尾文字':'未連結原稿頁碼欄位'):'無頁碼欄位');
  if(v[12])notices.push('篇幅另列：瀏覽器估計 '+pages.length+' 頁，規範 '+v[12]+' 頁，超出 '+Math.max(0,pages.length-v[12])+' 頁。');
  check(12,pages.length>0&&pages.length<=v[12],'瀏覽器估計 '+pages.length+' 頁，Word 分頁可能不同');
  const runs=p=>all(p,'r').filter(r=>txt(r));
  const fmt=(id,k,test,detail)=>{
    const indices=ids(k),bad=indices.filter(i=>!test(ps[i],i));
    check(id,indices.length>0&&!bad.length,indices.length?detail+'，'+(indices.length-bad.length)+'/'+indices.length:'未找到對應內容',(bad.length?bad.map(locate).join('、'):indices.length>1?locate(indices[0])+' 至 '+locate(indices.at(-1)):indices.map(locate).join('、'))||'全文');
  };
  const center=p=>attr(child(child(p,'pPr'),'jc'))==='center';
  const type=(p,n,b,i)=>runs(p).length&&runs(p).every(r=>{
    const pr=child(r,'rPr');
    return (!n||+attr(child(pr,'sz'))===n*2)&&(b==null||attr(child(pr,'b'))===String(+b))&&(i==null||attr(child(pr,'i'))===String(+i));
  });
  fmt(13,'title',p=>center(p)&&attr(child(front,'cols'),'num')==='1','通欄置中');
  fmt(14,'title',p=>type(p,v[14],c.title==='b',c.title==='i'),v[14]+' pt');
  for(const [id,k] of [[15,'author'],[18,'unit'],[19,'email']])fmt(id,k,center,'置中');
  fmt(16,'author',p=>type(p,v[16],c.author==='b',c.author==='i'),v[16]+' pt');
  const sup=k=>ids(k).flatMap(i=>runs(ps[i]).filter(r=>attr(all(r,'vertAlign')[0])==='superscript').map(txt));
  const a=sup('author'),u=sup('unit');
  check(17,a.length>0&&a.every(x=>u.includes(x))&&u.every(x=>a.includes(x)),a.join(',')+' ／ '+u.join(','),'作者及單位');

  for(const [id,k] of [[21,'abstract'],[29,'h1'],[30,'h2'],[37,'thanks']])fmt(id,k,p=>type(p,k==='h2'?v[30]:v[29],true)&&attr(child(child(p,'pPr'),'jc'))===(k==='h2'||k==='h1'&&c.left?'left':'center'),'標題格式');
  const ab=roles.findIndex(r=>r==='abstract'||r==='inlineAbstract'),key=roles.indexOf('keywords');
  const normalized=s=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase();
  const firstPage=normalized(pages[0]?.text||'');
  const onFirst=ab>=0&&key>ab&&ps.slice(ab,key+1).every(p=>{
    const s=normalized(txt(p));return !s||firstPage.includes(s.slice(0,8))&&firstPage.includes(s.slice(-8));
  });
  if(pages.length)notices.push(onFirst?'首頁已定位摘要與關鍵詞。':'首頁未能完整定位摘要及關鍵詞，未刪減原稿。');
  check(20,!!cols&&front.parentElement.parentElement===ps[start-1]&&(!pages.length||onFirst),v[20],locate(start));
  if(v[22]){
    const s=ab>=0?ps.slice(roles[ab]==='inlineAbstract'?ab:ab+1,key>ab?key:roles.indexOf('h1')).map(txt).join(' ').replace(/^(摘要|abstract)[:：]/i,''):'';
    const count=(s.match(/[\u3400-\u9fff]|[A-Za-z0-9]+(?:[-.][A-Za-z0-9]+)*/g)||[]).length;
    notices.push('摘要另列：'+count+' 字（不含標點），上限 '+v[22][1]+' 字，超出 '+Math.max(0,count-v[22][1])+' 字。');
    check(22,count>0&&count>=v[22][0]&&count<=v[22][1],count+' 字（不含標點）',ab>=0?locate(ab):'未找到摘要');
  }
  const words=key<0?'':txt(ps[key]).replace(kw,'').trim(),parts=words.split(/[;；,，、]/).filter(x=>x.trim());
  const where=key<0?'未找到關鍵字':locate(key);
  check(23,parts.length>0&&parts.length<=v[23],parts.length+' 個',where);
  check(24,!!words&&words.split(v[24]).length===parts.length,'原文分隔符號 '+(words.match(/[;；,，、]/g)||[]).join(''),where);
  fmt(25,'keywords',p=>attr(all(p,'b')[0])==='1','標籤粗體');
  for(const [id,k] of [[26,'eastAsia'],[27,'ascii']])check(id,prose.flatMap(runs).every(r=>attr(all(r,'rFonts')[0],k)===v[id]),v[id]);
  fmt(28,'body',p=>type(p,v[28],false,false),v[28]+' pt');
  fmt(31,'h1',p=>['beforeLines','afterLines'].every(k=>attr(child(child(p,'pPr'),'spacing'),k)==='100'),'前後一行');
  const numbered=['h1','h2','figure','table','equation'],bad=[];
  for(const k of numbered)for(const i of ids(k))if(!/^(?:第\s*|圖\s*|表\s*|fig(?:ure)?\.?\s*|table\s*)?[0-9]/i.test(txt(ps[i]))&&!(k==='equation'&&/[（(]\d+[）)]$/.test(txt(ps[i]))))bad.push(i);
  check(32,ids('h1').length>0&&!bad.length,bad.length?'原稿編號需確認':'半形數字',bad.map(locate).join('、')||'標題與圖表公式');
  fmt(33,'figure',(p,i)=>{
    let j=i-1;while(j>=0&&roles[j]==='blank')j--;
    return center(p)&&type(p,v[33],false,false)&&roles[j]==='image';
  },'圖下置中');
  fmt(34,'table',p=>center(p)&&type(p,v[34],false,false)&&p.nextElementSibling?.localName==='tbl','表上置中');
  for(const [k,id] of [['figure',33],['table',34]]){
    const extra=[...visible].filter(([,role])=>role===k).map(([p])=>p);
    if(!extra.length||!v[id])continue;
    const invalid=extra.filter(p=>!center(p)||!type(p,v[id],false,false));
    const row=rows[id-1],summary=(k==='figure'?'文字方塊':'表內首列')+'置中及字級 '+(extra.length-invalid.length)+'/'+extra.length;
    if(!ids(k).length)check(id,!invalid.length,summary,extra.map(locate).join('、'));
    else{
      row.actual+='，'+summary;
      if(invalid.length)row.status='不符';
      row.where+='、'+extra.map(locate).join('、');
    }
  }
  const {conflicts,hierarchy,unreadable}=sequenceIssues(kinds,captions);
  const wrong=[...new Set([...conflicts,...hierarchy,...unreadable])];
  check(35,ids('figure').length+ids('table').length+ids('equation').length>0&&!wrong.length,wrong.length?'分章編號 '+hierarchy.length+' 處，順序異常 '+conflicts.length+' 處，無法辨識 '+unreadable.length+' 處，保留原號':'依序編號',(conflicts.length||unreadable.length?[...conflicts,...unreadable]:[hierarchy[0],hierarchy.at(-1)].filter(i=>i!=null)).map(i=>locate(captions[i])).join(conflicts.length||unreadable.length?'、':' 至 ')||'圖表及公式');
  if(v[36]){
    const rel=parse(await zip.file('word/_rels/document.xml.rels').async('string'));
    const {missing,total,found}=sourceNotes(captions,kinds),dpi=[];
    for(const d of all(doc,'drawing')){
      if(!d.getElementsByTagNameNS('*','blip').length)continue;
      const id=d.getElementsByTagNameNS('*','blip')[0]?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','embed');
      const target=Array.from(rel.documentElement.children).find(n=>n.getAttribute('Id')===id)?.getAttribute('Target');
      const ext=d.getElementsByTagNameNS('*','extent')[0];
      try{
        const pic=await createImageBitmap(await zip.file('word/'+target).async('blob'));
        dpi.push(Math.floor(914400*Math.min(pic.width/ext.getAttribute('cx'),pic.height/ext.getAttribute('cy'))));pic.close();
      }catch{dpi.push(0)}
    }
    const sourceLines=ids('body').filter(i=>/^(?:資料來源|圖片來源|來源|source)\s*[:：]/i.test(txt(ps[i])));
    const aligned=sourceLines.every(i=>attr(child(child(ps[i],'pPr'),'jc'))==='left'&&type(ps[i],v[28],false,false));
    const detail='來源註記 '+found+'/'+total+' 組，缺 '+missing.length+' 組';
    check(36,!aligned?false:dpi.length?Math.min(...dpi)>=150:total?missing.length===0:null,(dpi.length?'最低有效解析度 '+Math.min(...dpi)+' dpi，':'')+detail,missing.map(i=>locate(captions[i])).join('、')||'圖表');
    if(total)rows[35].note=detail+'。來源真實性另列，未補寫來源。';
  }
  const thanks=roles.indexOf('thanks'),funding=thanks<0?'':ps.slice(thanks,thanks+8).map(txt).join(' ');
  check(38,/科技部|國科會|MOST|NSTC/i.test(funding)?/(?:MOST|NSTC|計畫編號|計劃編號)\s*[:：]?\s*[A-Z0-9-]*\d{3}/i.test(ps.slice(thanks>=0?thanks:ps.length).map(txt).join(' ')):null,'計畫編號檢核',thanks>=0?locate(thanks):'致謝');
  fmt(39,'reference',p=>type(p,v[39],false),v[39]+' pt');
  const italicPublication=p=>{
    const range=publicationRange(all(p,'t').map(n=>n.textContent).join(''));
    if(!range)return true;
    let pos=0;
    return all(p,'r').every(r=>{
      const start=pos;
      pos+=all(r,'t').reduce((n,t)=>n+t.textContent.length,0);
      return pos<=range[0]||start>=range[1]||!txt(r)||attr(child(child(r,'rPr'),'i'))==='1';
    });
  };
  const numberedRefs=(await referenceLists(zip,ps,roles)).formatted;
  fmt(40,'reference',(p,i)=>(numberedRefs.has(p)||txt(p).startsWith('['+(ids('reference').indexOf(i)+1)+']'))&&attr(child(child(p,'pPr'),'ind'),'hanging')==='300'&&italicPublication(p),'方括號序號、懸掛縮排與可辨識出版物斜體');
  if(numberedRefs.size)rows[39].note='保留原有分組及序號，'+numberedRefs.size+' 筆自動編號。書目欄位、順序及文字另列。';
  const separate=(id,kind,reason)=>{
    const row=rows[id-1];
    if(!row.expected||row.status==='符合')return;
    row.separate=true;row.status='另列・'+kind;
    if(reason)row.actual=reason;
  };
  for(const id of [12,22]){
    const row=rows[id-1];if(!row.expected)continue;
    row.separate=true;row.status=row.status==='符合'?'另列・符合':'另列・超出或不足';
  }
  if(!a.length||!u.length||a.some(x=>!u.includes(x))||u.some(x=>!a.includes(x)))separate(17,'缺資料','缺可配對的作者與單位編號');
  if(!ids('email').length)separate(19,'缺資料','未提供電子郵件');
  separate(24,words?'保留原文':'缺資料');
  separate(32,bad.length?'保留原號':'缺資料',bad.length?'原有章節或圖表編號非半形阿拉伯數字':'未找到章標題');
  separate(35,wrong.length?'保留原號':'缺資料');
  separate(38,'缺資料',/科技部|國科會|MOST|NSTC/i.test(funding)?'未找到計畫編號':'未見相關補助聲明，是否適用不明');
  const conferenceScore=scoreConference(rows,notices);
  for(const row of rows)if(row.note&&row.status==='符合')row.status='格式符合・資料另列';
  return {rows,conferenceScore};
}
