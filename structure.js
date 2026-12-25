/* Template evidence and manuscript locations use the same paragraph numbering as the preview. */
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const all=(n,k)=>n?Array.from(n.getElementsByTagNameNS(W,k)):[];
const one=(n,k)=>n&&Array.from(n.children).find(x=>x.namespaceURI===W&&x.localName===k);
const attr=(n,k)=>n?.getAttributeNS(W,k);
const word=p=>p?Array.from(p.querySelectorAll('*')).filter(n=>n.namespaceURI===W&&['t','noBreakHyphen'].includes(n.localName)).map(n=>n.localName==='t'?n.textContent:'-').join('').trim():'';
const compact=s=>s.normalize('NFKC').replace(/\s+/g,'');
const chapter=/^第[一二三四五六七八九十壹貳參肆伍陸\d]+章/;
const section=/^第[一二三四五六七八九十\d]+節/;
const pic=p=>all(p,'drawing').length||all(p,'pict').length;
const wpNS='http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const drawings=(p,key)=>Array.from(p.getElementsByTagNameNS(wpNS,key));
// Only read DrawingML. AlternateContent's VML fallback repeats the same caption.
function floatingFigure(p,number){
  const parts=[];
  let caption;
  for(let q=p;q?.localName==='p';q=q.previousElementSibling){
    if(q!==p&&(all(q,'sectPr').length||all(q,'br').some(b=>attr(b,'type')==='page')||
      all(q,'t').some(t=>t.textContent.trim()&&!t.closest('txbxContent'))||drawings(q,'inline').length))break;
    for(const a of drawings(q,'anchor')){
      const v=drawings(a,'positionV')[0],offset=drawings(a,'posOffset').find(o=>o.parentElement===v);
      const extent=drawings(a,'extent')[0];
      const labels=all(a,'txbxContent').map(word).filter(Boolean);
      const part={id:number.get(q),offset:Number(offset?.textContent)/12700,height:Number(extent?.getAttribute('cy'))/12700,labels};
      if(v?.getAttribute('relativeFrom')!=='paragraph'||!Number.isFinite(part.offset)||!(part.height>0)||
        ['1','true'].includes(a.getAttribute('hidden')))return null;
      if(labels.length===1&&/^圖\d+[‑‐–—.－-]+\d+/.test(compact(labels[0]))){
        if(q!==p||caption)return null;
        caption=part;
      }else parts.push(part);
    }
    if(parts.some(t=>t.labels.length!==1)||one(one(q,'pPr'),'pageBreakBefore'))break;
  }
  return parts.length?{parts,caption,id:number.get(p)}:null;
}
const cap=/^[圖表]\d+[‑‐–—.－-]+\d+/;
export const names=['校名字級','班別字級','學位名稱字級','封面前三行對齊','正式稿封面名稱','中英文題名','研究生與指導教授','年月','簽署的考試審定書','中文摘要','中文關鍵詞','英文摘要','英文關鍵詞','摘要與三目錄順序','封面不顯示頁碼','前置頁大寫羅馬頁碼','正文從 1 起算','章節目錄頁碼','表目錄頁碼','圖目錄頁碼','各章另頁起','參考文獻與附錄順序','附錄標題','章、節標題階層','圖說在圖下方','跨頁表續表提示','中英文書目分組'];
export async function structure(doc,styles,start,zip){
  const ps=all(doc,'p'), direct=ps.filter(p=>p.parentElement?.localName==='body');
  const number=new Map(ps.map((p,i)=>[p,i+1])), front=direct.filter(p=>number.get(p)<=start);
  const body=direct.filter(p=>number.get(p)>start),text=p=>compact(word(p));
  const find=(list,re)=>list.find(p=>re.test(text(p)));
  const findAll=(list,re)=>list.filter(p=>re.test(text(p)));
  const pr=p=>one(p,'pPr'),styleId=p=>attr(one(pr(p),'pStyle'),'val');
  const styleMap=new Map(all(styles,'style').map(s=>[attr(s,'styleId'),s]));
  const styleName=p=>{let st=styleMap.get(styleId(p));if(/^ThesisIndex/.test(styleId(p)))st=styleMap.get(attr(one(st,'basedOn'),'val'));return attr(one(st,'name'),'val')||'';};
  const secs=all(doc,'sectPr').filter(s=>s.parentElement.localName!=='sectPrChange');
  const sec=p=>secs.find(s=>s.parentElement.localName==='body'||number.get(s.parentElement.parentElement)>=number.get(p));
  const cover=front.filter(p=>sec(p)===secs[0]), school=find(cover,/大學$/),degree=find(cover,/^[碩博]士論文/);
  const program=school&&degree?cover.slice(cover.indexOf(school)+1,cover.indexOf(degree)).find(p=>text(p)):null;
  const author=find(cover,/研究生[:：]/),advisor=find(cover,/指導教授[:：]/);
  const titles=degree&&author?cover.slice(cover.indexOf(degree)+1,cover.indexOf(author)).filter(p=>text(p)):[];
  const zh=find(front,/^摘要$/),en=find(front,/^abstract$/i);
  const dirs=[/^目錄$/,/^表目錄$/,/^圖目錄$/].map(re=>find(front,re));
  const zkey=find(front,/^關鍵[詞字][:：]/),ekey=find(front,/^keywords?[:：]/i);
  const ref=find(body,/^參考文獻$/),appendix=find(body,/^附錄(?:[一二三四五\d]|$)/);
  const ch=body.filter((p,i)=>(!i||chapter.test(text(p))||(/^heading 1$/i.test(styleName(p))&&section.test(text(body[i+1]))))&&text(p).length<65&&!cap.test(text(p)));
  const sub=body.filter(p=>section.test(text(p))&&text(p).length<65);
  const figs=findAll(body,/^圖\d+[‑‐–—.－-]+\d+/),tabs=findAll(body,/^表\d+[‑‐–—.－-]+\d+/);
  const loc=p=>p?'第 '+number.get(p)+' 段「'+word(p).slice(0,42)+'」':'';
  const out={};
  function add(id,v,nodes,fallback=''){
    const hits=(Array.isArray(nodes)?nodes:[nodes]).filter(Boolean);
    out[id]={value:v||'',at:hits.map(loc).join('、')||fallback};
  }
  const coverRows=[school,program,degree];
  coverRows.forEach((p,i)=>{const sizes=all(p,'r').filter(r=>word(r)).map(r=>Number(attr(one(one(r,'rPr'),'sz'),'val'))/2);add(i+14,sizes.length&&sizes.every(v=>v&&v===sizes[0])?String(sizes[0]):'',p,'封面前三行');});
  const align=coverRows.map(p=>attr(one(pr(p),'jc'),'val'));
  add(17,align[0]&&align.every(x=>x===align[0])?align[0]:'',coverRows,'封面前三行');
  add(18,degree?text(degree):'',degree,'封面學位名稱');
  const titleTexts=titles.map(word).map(t=>t.normalize('NFKC').trim()).filter(t=>!/^[-\sXx＿_]+$/.test(t));
  const chinese=titleTexts.some(t=>/[\u3400-\u9fff]/.test(t));
  const english=titleTexts.some(t=>!/[\u3400-\u9fff]/.test(t)&&/[a-wyz]/i.test(t)&&/[a-z]{2}/i.test(t));
  add(19,chinese&&english?'中英文':'',titles,'封面學位名稱與研究生之間');
  out[19].verified=chinese&&english;
  if(degree&&author&&!english&&chinese)out[19].absent='缺英文題名';
  if(degree&&author&&!chinese&&english)out[19].absent='缺中文題名';
  add(20,author&&advisor?'研究生、指導教授':'',[author,advisor],'封面作者欄');
  const date=find(cover,/中華民國\d+年\d+月/);add(21,date?'民國年月':'',date,'封面下方');
  const authors=[author,advisor].filter(Boolean);
  if(advisor&&date)for(const p of cover.slice(cover.indexOf(advisor)+1,cover.indexOf(date))){
    if(/(?:博士|教授|Ph\.?D\.?)$/i.test(text(p)))authors.push(p);
  }
  const coverDetails=[[19,titles],[20,authors],[21,date?[date]:[]]];
  for(const [id,group] of coverDetails){
    const sizes=new Set(group.flatMap(p=>all(p,'r').filter(r=>word(r)).map(r=>Number(attr(one(one(r,'rPr'),'sz'),'val'))/2)));
    if(sizes.size===1&&[...sizes][0]>0)out[id].points=[...sizes][0];
  }
  const approval=find(front,/審定書|考試審核表/);
  add(22,approval?'考試審定書':'',approval,'封面後、摘要前；影像頁須核對簽署');
  for(const [id,p,val] of [[23,zh,'摘要'],[24,zkey,'關鍵詞'],[25,en,'ABSTRACT'],[26,ekey,'Keywords']])add(id,p?val:'',p,id<25?'中文摘要區':'英文摘要區');
  if(zh&&degree&&!approval){
    const frontPages=front.slice(front.indexOf(degree)+1,front.indexOf(zh));
    out[22].missing=!frontPages.some(pic)&&!frontPages.some(p=>/口試委員|考試委員|學位考試/.test(text(p)));
  }
  const sequence=[zh,en,...dirs];
  add(27,sequence.every(Boolean)?sequence.slice().sort((a,b)=>number.get(a)-number.get(b)).map(p=>text(p).toUpperCase()).join(' → '):'',sequence,'摘要至正文之間');
  const coverSec=secs[0],rels=zip.file('word/_rels/document.xml.rels');
  if(coverSec&&rels){
    const xml=new DOMParser().parseFromString(await rels.async('string'),'application/xml');
    const targets=new Map(Array.from(xml.documentElement.children).map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
    const type=one(coverSec,'titlePg')?'first':'default';
    let fields='',known=true;
    for(const ref of Array.from(coverSec.children).filter(r=>['footerReference','headerReference'].includes(r.localName)&&attr(r,'type')===type)){
      const target=targets.get(ref.getAttributeNS(R,'id'));const part=target&&zip.file(target.startsWith('/')?target.slice(1):'word/'+target);
      if(!part){known=false;continue;}fields+=await part.async('string');
    }
    add(28,known&&!/\bPAGE\b/i.test(fields)?'無 PAGE 欄位':'',school,'封面頁首與頁尾');
  }
  if(out[28]?.value){
    // A blank effective header/footer also excludes literal, manually typed page numbers.
    const refs=Array.from(coverSec.children).filter(r=>['footerReference','headerReference'].includes(r.localName)&&attr(r,'type')===(one(coverSec,'titlePg')?'first':'default'));
    const relDoc=new DOMParser().parseFromString(await rels.async('string'),'application/xml');
    out[28].verified=true;
    for(const ref of refs){
      const target=Array.from(relDoc.documentElement.children).find(r=>r.getAttribute('Id')===ref.getAttributeNS(R,'id'))?.getAttribute('Target');
      const part=target&&zip.file(target.startsWith('/')?target.slice(1):'word/'+target);
      if(!part){out[28].verified=false;break;}
      const tree=new DOMParser().parseFromString(await part.async('string'),'application/xml');
      if(word(tree)||pic(tree)||all(tree,'fldSimple').length||all(tree,'instrText').length)out[28].verified=false;
    }
  }
  const pageType=p=>one(sec(p),'pgNumType');
  add(29,zh?attr(pageType(zh),'fmt'):'',zh,'中文摘要起始節');
  const bp=pageType(body[0]);add(30,bp?(attr(bp,'fmt')||'decimal')+'/'+(attr(bp,'start')||'續編'):'',body[0],'正文第一節');
  dirs.forEach((p,i)=>{const end=dirs[i+1]||body[0];const entries=p?front.filter(q=>number.get(q)>number.get(p)&&number.get(q)<number.get(end)):[];const has=entries.some(q=>all(q,'instrText').some(t=>/\bTOC\b/i.test(t.textContent))||all(q,'tab').length&&/\d+$/.test(text(q)));add(31+i,has?'目錄與對應頁碼':'',p,'摘要後、第一章前');});
  // Keep the independent manuscript targets for checking the actual PDF page numbers.
  const anchors=[...body.filter(p=>word(p).length>50)].filter((p,i,a)=>i===0||i===Math.floor(a.length/2)||i===a.length-1).map(p=>compact(word(p)).slice(0,32));
  out[31].identity=anchors;
  const bookmarks=new Map(all(doc,'bookmarkStart').map(b=>[attr(b,'name'),b.parentElement]));
  function nativeIndex(i){
    const from=dirs[i-31],to=dirs[i-30]||body[0];
    if(!from||!to)return [];
    const rows=front.filter(p=>number.get(p)>number.get(from)&&number.get(p)<number.get(to));
    const targets=[];
    for(const p of rows){
      const code=all(p,'instrText').map(n=>n.textContent).join('');
      const ref=code.match(/\bPAGEREF\s+(\S+)/i);
      if(!ref)continue;
      const target=bookmarks.get(ref[1]);
      if(target?.localName!=='p'||!word(target))return [];
      // A caption inside a text box or table is measured at its body anchor.
      let outer=target;
      while(outer&&outer.parentElement?.localName!=='body')outer=outer.parentElement;
      targets.push({title:word(target),paragraph:number.get(outer),bookmark:ref[1]});
    }
    return targets;
  }
  for(const [i,set] of [[31,[zh,en,...ch,...sub,ref,...findAll(body,/^附錄[一二三四五六七八九十0-9]/)]],[32,tabs],[33,figs]]){
    const group={31:'M',32:'T',33:'F'}[i];
    const tagged=direct.filter(p=>(styleId(p)||'').startsWith('ThesisIndex'+group));
    const native=tagged.length?[]:nativeIndex(i);
    if(native.length){
      out[i].targets=native.map(t=>t.title);
      out[i].targetParagraphs=native.map(t=>t.paragraph);
      out[i].bookmarks=native.map(t=>t.bookmark);
      continue;
    }
    const targets=tagged.length?tagged:set.filter(Boolean);
    out[i].targets=targets.map(word);
    out[i].targetParagraphs=targets.map(p=>number.get(p));
  }
  function breaks(p){const i=direct.indexOf(p);return all(p,'lastRenderedPageBreak').length||one(pr(p),'pageBreakBefore')||direct.slice(Math.max(0,i-3),i).some(q=>!text(q)&&(all(q,'sectPr').length||all(q,'br').some(b=>attr(b,'type')==='page')));}
  add(34,ch.length>1&&ch.filter(breaks).length>=2?'章首另頁':'',ch,'正文各章標題');
  add(35,ref&&appendix&&number.get(ref)<number.get(appendix)?'參考文獻 → 附錄':'',[ref,appendix],'正文末章之後');
  add(36,appendix?'附錄':'',appendix,'文獻之後');
  const level=p=>attr(one(pr(p),'outlineLvl'),'val')??attr(one(one(styleMap.get(styleId(p)),'pPr'),'outlineLvl'),'val');
  add(37,ch.length&&sub.length&&level(ch[0])==='0'&&level(sub[0])==='1'?'1 / 2':'',[ch[0],sub[0]],'正文各章與各節');
  out[37].verified=ch.length>0&&sub.length>0&&ch.every(p=>level(p)==='0')&&sub.every(p=>level(p)==='1');
  const explicitBreak=p=>{
    const val=one(pr(p),'pageBreakBefore');
    if(val&&!['0','off','false'].includes(attr(val,'val')))return true;
    for(let q=p.previousElementSibling;q&&q.localName==='p';q=q.previousElementSibling){
      const sect=one(pr(q),'sectPr');
      if(sect)return !['continuous','nextColumn'].includes(attr(one(sect,'type'),'val'));
      if(text(q)||pic(q))break;
      if(all(q,'br').some(b=>attr(b,'type')==='page'))return true;
    }
    return false;
  };
  out[34].verified=ch.length>0&&ch.every(explicitBreak);
  const nearFig=figs.find(p=>direct.slice(Math.max(0,direct.indexOf(p)-3),direct.indexOf(p)).some(pic));
  add(38,nearFig?'圖在前，圖說在後':'',figs,'正文各圖說');
  out[38].flow=figs.map(p=>{
    const q=p.previousElementSibling;
    const inline=q?.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing','inline').length;
    const diagram=q?.localName==='tbl'&&pic(q)?all(q,'txbxContent'):[];
    const labels=[...new Set(diagram.flatMap(box=>all(box,'p').map(word)).filter(t=>compact(t).length>=3))];
    let contained=false;
    if(labels.length){
      const wp='http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
      const anchors=Array.from(q.getElementsByTagNameNS(wp,'anchor'));
      const rows=Array.from(q.children).filter(n=>n.localName==='tr');
      const rowHeight=Number(attr(one(one(rows[0],'trPr'),'trHeight'),'val'))*635;
      contained=rows.length===1&&rowHeight>0&&anchors.length>0&&anchors.every(a=>{
        const v=a.getElementsByTagNameNS(wp,'positionV')[0],offset=v?.getElementsByTagNameNS(wp,'posOffset')[0];
        const extent=a.getElementsByTagNameNS(wp,'extent')[0],y=Number(offset?.textContent),height=Number(extent?.getAttribute('cy'));
        return v?.getAttribute('relativeFrom')==='paragraph'&&offset&&extent&&y>=0&&height>0&&y+height<=rowHeight;
      });
    }
    const floating=!inline&&!diagram.length?floatingFigure(p,number):null;
    const title=floating?.caption?.labels[0]||word(p);
    return {title,where:'第 '+number.get(p)+' 段「'+title.slice(0,42)+'」',floating,labels,contained,inlineId:inline?number.get(q):undefined,inline:!!inline&&q.localName==='p'&&!!one(pr(q),'keepNext')&&!['0','false','off'].includes(attr(one(pr(q),'keepNext'),'val'))};
  });
  if(!nearFig&&out[38].flow.some(f=>f.floating))out[38].value='圖在前，圖說在後';
  if(figs.length&&figs.every(p=>p.nextElementSibling?.localName==='p'&&p.nextElementSibling.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing','inline').length&&one(pr(p),'keepNext')&&!['0','false','off'].includes(attr(one(pr(p),'keepNext'),'val')))){
    out[38].value='圖說在前，圖在後';out[38].verified=true;
  }
  const cont=ps.slice(start).filter(p=>/續下頁|[（(]續[)）]/.test(text(p)));
  add(39,cont.length?'續下頁／（續）':'',cont.length?cont:tabs,'逐表檢查跨頁列');
  // Read the effective line spacing of actual caption examples, including
  // the paragraph style chain and Word's single-spacing document default.
  if(styles)for(const [id,captions] of [[38,figs],[39,tabs]]){
    const lines=new Set(captions.map(p=>{
      const chain=[pr(p)],seen=new Set();
      let st=styleMap.get(styleId(p))||all(styles,'style').find(s=>attr(s,'type')==='paragraph'&&attr(s,'default')==='1');
      while(st&&!seen.has(st)){seen.add(st);chain.push(one(st,'pPr'));st=styleMap.get(attr(one(st,'basedOn'),'val'));}
      chain.push(one(all(styles,'pPrDefault')[0],'pPr'));
      const spacing=chain.map(c=>one(c,'spacing'));
      const effective=k=>spacing.map(s=>attr(s,k)).find(v=>v!=null);
      if((effective('lineRule')||'auto')!=='auto')return null;
      return Number(effective('line')||240);
    }));
    if(lines.size===1&&[...lines][0]>=240&&[...lines][0]<=720)out[id].captionLine=[...lines][0];
  }
  const tableFonts=all(doc,'tbl').filter(t=>t.parentElement.localName==='body').flatMap(t=>all(t,'rFonts'));
  out[39].tableFonts={};
  for(const [key,slot] of [['cjk','eastAsia'],['latin','ascii']]){
    const families=new Set(tableFonts.map(f=>attr(f,slot+'Theme')?null:attr(f,slot)).filter(Boolean));
    if(families.size===1)out[39].tableFonts[key]=[...families][0];
  }
  // Check visible runs, including continued tables and captions. Theme
  // references can override an otherwise correct explicit font in Word.
  const check={count:0,cjk:new Set(),latin:new Set()};
  for(const p of ps.slice(start)){
    const table=p.parentElement?.localName==='tc';
    if(!table&&!/^(?:[圖表]\d+[-.‐‑–—－]\d+|\(續下頁\))/.test(text(p)))continue;
    for(const r of all(p,'r')){
      if(!one(r,'t')?.textContent.trim())continue;
      const f=one(one(r,'rPr'),'rFonts');
      check.count++;
      for(const slot of ['eastAsia','ascii','hAnsi']){
        check[slot==='eastAsia'?'cjk':'latin'].add(attr(f,slot+'Theme')?'佈景字型':attr(f,slot)||'繼承樣式');
      }
    }
  }
  out[39].fontCheck={count:check.count,cjk:[...check.cjk],latin:[...check.latin]};
  out[39].tables=all(doc,'tbl').filter(t=>t.parentElement.localName==='body').map((t,i)=>{
    const rows=Array.from(t.children).filter(e=>e.localName==='tr');
    let prev=t.previousElementSibling;
    while(prev?.localName==='p'&&!word(prev)&&!pic(prev))prev=prev.previousElementSibling;
    const title=prev?.localName==='p'&&/^表\s*\d/.test(word(prev))?word(prev):'';
    let after=t.nextElementSibling;
    while(after?.localName==='p'&&!word(after)&&!pic(after))after=after.nextElementSibling;
    const continues=after?.localName==='p'&&compact(word(after)).includes('續下頁');
    const continuation=prev?.localName==='p'&&/[（(]續[)）]/.test(word(prev));
    const cells=r=>r?Array.from(r.children).filter(n=>n.localName==='tc'):[];
    let headerCount=rows.findIndex(r=>!all(r,'tblHeader').length);
    if(headerCount<0)headerCount=rows.length;
    headerCount=Math.max(headerCount,cells(rows[0]).length<cells(rows[1]).length&&all(rows[0],'gridSpan').length?2:1);
    while(headerCount<rows.length&&cells(rows[headerCount]).some(c=>{const m=all(c,'vMerge')[0];return m&&attr(m,'val')!=='restart';}))headerCount++;
    // A horizontal span alone does not establish a second header row.
    // A numeric observation or a hypothesis code starts the data area.
    if(!all(rows[1],'tblHeader').length&&!all(rows[0],'vMerge').length&&
        cells(rows[1]).some(c=>/^(?:[+-]?\d+\.\d+|H\d+$)|R2=/.test(compact(word(c)))))headerCount=1;
    return {number:i+1,title,continues,continuation,headerCount,firstCells:cells(rows[0]).length,lastCells:cells(rows.at(-1)).length,
      where:title?loc(prev):loc(all(t,'p')[0]),diagram:!title&&pic(t)&&/^圖\s*\d/.test(word(t.nextElementSibling)),
      rows:rows.map(r=>cells(r).map(c=>compact(word(c))).filter(Boolean))};
  });
  const groups=[find(body,/^(?:[一1][、.])?中文部[份分]/),find(body,/^(?:[二2][、.])?英文部[份分]/)];
  add(40,groups.every(Boolean)?'中文、英文':'',groups,'參考文獻區');
  if(ref&&groups.every(Boolean)&&number.get(ref)<number.get(groups[0])&&number.get(groups[0])<number.get(groups[1])){
    const english=groups[1],prev=english.previousElementSibling;
    let style=styleMap.get(styleId(english));
    const seen=new Set();
    while(style&&!seen.has(style)&&!one(one(style,'pPr'),'pageBreakBefore')){
      seen.add(style);style=styleMap.get(attr(one(style,'basedOn'),'val'));
    }
    if(prev?.localName==='p'&&text(prev)&&!one(pr(prev),'sectPr')&&!all(prev,'br').length&&
        !explicitBreak(english)&&!one(one(style,'pPr'),'pageBreakBefore'))out[40].continuousGroups=true;
  }
  return {out,ps,number,coverRows,coverDetails,body,ch,sub,sec,zh,styleMap,styleName,loc,figs,tabs,dirs};
}
export async function applyStructure(doc,styles,start,zip,profile,api) {
  const {changes,warnings,locations,ensure,set}=api;
  const s=await structure(doc,styles,start,zip);
  const selected=id=>profile[id]?.value;
  const observed=s.out;
  function change(p,message){locations.push(s.loc(p)+'：'+message);changes.push(message+'（'+s.loc(p)+'）');}
  s.coverRows.forEach((p,i)=>{
    if(!p)return;
    const size=Number(selected(i+14));
    if(size>=6&&size<=100&&observed[i+14]?.value!==String(size)){
      for(const r of all(p,'r').filter(r=>word(r)))set(ensure(ensure(r,'rPr'),'sz'),'val',size*2);
      change(p,'封面字級 '+size+' pt');
    }
    const justification=selected(17);
    if(justification&&attr(one(one(p,'pPr'),'jc'),'val')!==justification){
      set(ensure(ensure(p,'pPr'),'jc'),'val',justification);change(p,'封面對齊 '+justification);
    }
  });
  for(const [id,group] of s.coverDetails){
    const rule=profile[id],size=rule?.points;
    if(!selected(id)||!(size>=6&&size<=72))continue;
    for(const p of group){
      let changed=false;
      for(const run of all(p,'r')){
        if(pic(run))continue;
        const pr=ensure(run,'rPr');
        for(const key of ['sz','szCs'])changed=set(ensure(pr,key),'val',size*2)||changed;
        if(rule.center){
          for(const tag of [one(pr,'fitText'),one(run,'tab')].filter(Boolean)){tag.remove();changed=true;}
        }
      }
      if(rule.center)changed=set(ensure(ensure(p,'pPr'),'jc'),'val','center')||changed;
      if(changed)change(p,'封面'+({19:'題名',20:'作者與指導教授',21:'日期'})[id]+' '+size+' pt');
    }
  }
  const degree=s.coverRows[2];
  if(degree&&/^[碩博]士論文$/.test(selected(18))&&compact(word(degree))===selected(18)+'初稿'){
    const chars=all(degree,'t');let suffix=2;
    for(const t of chars.reverse()){
      if(!suffix)break;
      t.textContent=t.textContent.replace(/\s+$/,'');
      while(suffix&&t.textContent.endsWith('初稿'[suffix-1])){
        t.textContent=t.textContent.slice(0,-1).trimEnd();suffix--;
      }
    }
    change(degree,'套用範例正式學位名稱');
  }
  const targets=new Map([...s.ch.map(p=>[p,1]),...s.sub.map(p=>[p,2])]);
  if(selected(37)==='1 / 2'){
    const headingStyles=new Map();
    for(const [id,style] of s.styleMap){const name=attr(one(style,'name'),'val')||'';const m=name.match(/^heading ([12])$/i);if(m)headingStyles.set(Number(m[1]),id);}
    let changed=0;
    for(const p of s.body){
      const level=targets.get(p),pp=one(p,'pPr');
      if(level){
        const pr=ensure(p,'pPr');let dirty=set(ensure(pr,'outlineLvl'),'val',level-1);
        if(headingStyles.has(level))dirty=set(ensure(pr,'pStyle'),'val',headingStyles.get(level))||dirty;
        if((level===2||chapter.test(compact(word(p))))&&headingStyles.has(level)){
          dirty=set(ensure(ensure(pr,'numPr'),'numId'),'val','0')||dirty;
        }
        if(dirty){changed++;locations.push(s.loc(p)+'：第 '+level+' 層標題');}
      }else if(/^heading \d$/i.test(s.styleName(p)) && (compact(word(p)).length>75||cap.test(compact(word(p))))){
        one(pp,'pStyle')?.remove();one(pp,'outlineLvl')?.remove();
        changed++;locations.push(s.loc(p)+'：移除誤用的章節層級');
      }
    }
    if(changed)changes.push('校正 '+changed+' 個章、節與誤用標題的段落層級。');
  }
  if(selected(38)==='圖在前，圖說在後'){
    for(const p of s.figs){
      let block=p.previousElementSibling;
      while(block&&['bookmarkStart','bookmarkEnd'].includes(block.localName))block=block.previousElementSibling;
      if(!block||!pic(block))continue;
      const anchors=block.localName==='p'?[block]:all(block,'p').filter(q=>q.parentElement.localName==='tc');
      for(const anchor of anchors)set(ensure(ensure(anchor,'pPr'),'keepNext'),'val','1');
      locations.push(s.loc(p)+'：圖形段落與下方圖說盡量同頁。');
    }
  }
  if(selected(38)==='圖說在前，圖在後'){
    for(const p of s.figs){
      const before=p.previousElementSibling,after=p.nextElementSibling;
      const simple=q=>q?.localName==='p'&&!word(q)&&q.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing','inline').length&&
        !all(q,'sectPr').length&&!all(q,'bookmarkStart').length&&!all(q,'bookmarkEnd').length;
      if(simple(before)&&!pic(after)&&!all(p,'sectPr').length){before.before(p);change(p,'依規範將圖說移至行內圖上方');}
      if(simple(p.nextElementSibling))set(ensure(ensure(p,'pPr'),'keepNext'),'val','1');
    }
  }
  if(selected(34)==='章首另頁'&&s.ch.length&&set(ensure(ensure(s.ch[0],'pPr'),'pageBreakBefore'),'val','1')){
    locations.push(s.loc(s.ch[0])+'：第一章另頁起');
  }
  if(selected(34)==='章首另頁')for(const p of s.ch.slice(1)){
    let previous=p.previousElementSibling,sectionBreak=false;
    while(previous?.localName==='p'&&!word(previous)){
      const tags=Array.from(previous.querySelectorAll('*'));
      if(all(previous,'sectPr').length){sectionBreak=true;break;}
      // Preserve anchors, comments, revisions and any objects in spacer paragraphs.
      if(tags.some(n=>n.namespaceURI!==W||/^(comment|fld|instr|drawing|pict|object|ins$|del$|tab$)/.test(n.localName)))break;
      const anchors=Array.from(previous.children).filter(n=>['bookmarkStart','bookmarkEnd'].includes(n.localName));
      if(tags.filter(n=>n.localName.startsWith('bookmark')).length!==anchors.length)break;
      const insertAt=one(p,'pPr')?.nextSibling??p.firstChild;
      for(const anchor of anchors)p.insertBefore(anchor,insertAt);

      const spacer=previous;previous=previous.previousElementSibling;spacer.remove();
    }
    if(set(ensure(ensure(p,'pPr'),'pageBreakBefore'),'val',sectionBreak?'0':'1'))locations.push(s.loc(p)+'：章首另頁');
  }
  for(const [id,p] of [[29,s.zh],[30,s.body[0]]]){
    if(!p||!selected(id)||selected(id)===observed[id].value)continue;
    const sect=s.sec(p),starts=s.ps.filter(q=>q.parentElement.localName==='body'&&s.sec(q)===sect&&word(q));
    if(!sect || (id===30&&starts[0]!==p) || (id===29&&starts.includes(s.coverRows[0]))){warnings.push(s.loc(p)+'：與前置內容共用節，請確認頁碼分節。');continue;}
    const pg=ensure(sect,'pgNumType');
    if(id===29)set(pg,'fmt',selected(id));
    else{const [fmt,n]=selected(id).split('/');set(pg,'fmt',fmt);if(/^\d+$/.test(n))set(pg,'start',n);}
    change(p,'套用範例分節頁碼 '+selected(id));
  }
  for(const p of s.ps.filter(p=>p.parentElement?.localName==='body')){
    if(!selected(32)||!/^表\s*\d+[-‐‑–—]/.test(word(p)))continue;
    for(const hyphen of all(p,'noBreakHyphen')){
      const prev=hyphen.parentElement.previousElementSibling;
      if(prev&&word(prev).endsWith('-')){hyphen.remove();locations.push(s.loc(p)+'：移除表號重複連字號');}
    }
  }
  if(selected(31)){
    for(const p of s.ps.slice(0,start)){
      const code=all(p,'instrText').find(t=>/\bTOC\s+\\o/.test(t.textContent));
      if(!code)continue;
      const before=all(p,'t').filter(t=>Boolean(t.compareDocumentPosition(code)&4));
      if(before.map(t=>t.textContent).join('')==='中文'&&word(p).startsWith('中文摘要')){
        before.forEach(t=>t.textContent='');locations.push(s.loc(p)+'：清除目錄欄位外重複的「中文」');
      }
    }
  }
  const after=await structure(doc,styles,start,zip);
  for(const [key,rule] of Object.entries(profile)){
    const id=Number(key),name=names[id-14],got=after.out[id];
    if(!name||!got)continue;
    const message='〔'+id+' '+name+'〕'+(rule.value?'範例 '+rule.value:'範例證據不足')+'；'+(got.value?'稿件 '+got.value:'須確認')+'。'+([38,39].includes(id)?(got.at.split('、')[0]+' 等位置，詳見修改位置清單。'):got.at);
    const manual=!rule.value||rule.value!==got.value||[22,28,31,32,33,34,38,39].includes(id);
    (manual?warnings:locations).push(message);
    if([38,39].includes(id)){
      const list=id===38?s.figs:s.tabs;
      for(const p of list)locations.push(s.loc(p)+(id===38?'：核對圖形下緣與圖說位置。':'：分頁後核對跨頁處的表頭與續表提示。'));
    }
  }
  return after.out;
}
