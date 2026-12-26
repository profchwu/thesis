import {typography} from './typography.js';
import {table41Marker} from './content-guard.js';
import {embedLinkedCharts} from './chart-data.js';
import {prepareTables} from './continuation.js';
import {structure,applyStructure} from './structure.js';
import {repairIndexes} from './index-repair.js';
import {linkIndexPages,repairNativeRows} from './verified-indexes.js';
import {bodyIndex, sampleRules} from './template-layout.js';
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main',R='http://schemas.openxmlformats.org/officeDocument/2006/relationships',REL='http://schemas.openxmlformats.org/package/2006/relationships',CT='http://schemas.openxmlformats.org/package/2006/content-types';
const elements=(node,name)=>Array.from(node.getElementsByTagNameNS(W,name));
const child=(node,name)=>Array.from(node.children).find(n=>n.namespaceURI===W&&n.localName===name);
const attr=(node,name)=>node?.getAttributeNS(W,name)??'';
const parse=text=>{if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('不支援含自訂 XML 實體的文件。');const doc=new DOMParser().parseFromString(text,'application/xml');if(doc.querySelector('parsererror'))throw Error('Word 內部資料損毀，請在 Word 重新另存。');return doc;};
const xml=doc=>new XMLSerializer().serializeToString(doc);
const orders={pPr:['pStyle','keepNext','keepLines','pageBreakBefore','framePr','widowControl','numPr','suppressLineNumbers','pBdr','shd','tabs','suppressAutoHyphens','kinsoku','wordWrap','overflowPunct','topLinePunct','autoSpaceDE','autoSpaceDN','bidi','adjustRightInd','snapToGrid','spacing','ind','contextualSpacing','mirrorIndents','suppressOverlap','jc','textDirection','textAlignment','textboxTightWrap','outlineLvl','divId','cnfStyle','rPr','sectPr','pPrChange'],rPr:['rStyle','rFonts','b','bCs','i','iCs','caps','smallCaps','strike','dstrike','outline','shadow','emboss','imprint','noProof','snapToGrid','vanish','webHidden','color','spacing','w','kern','position','sz','szCs','highlight','u','effect','bdr','shd','fitText','vertAlign','rtl','cs','em','lang','eastAsianLayout','specVanish','oMath','rPrChange'],sectPr:['headerReference','footerReference','footnotePr','endnotePr','type','pgSz','pgMar','paperSrc','pgBorders','lnNumType','pgNumType','cols','formProt','vAlign','noEndnote','titlePg','textDirection','bidi','rtlGutter','docGrid','printerSettings','sectPrChange']};
function ensure(node,name){let el=child(node,name);if(el)return el;el=node.ownerDocument.createElementNS(W,'w:'+name);const order=orders[node.localName];if(order){const index=order.indexOf(name),next=Array.from(node.children).find(n=>order.indexOf(n.localName)>index);node.insertBefore(el,next||null);}else if(name==='pPr'||name==='rPr')node.insertBefore(el,node.firstChild);else node.append(el);return el;}
function set(node,name,value){if(attr(node,name)===String(value))return false;node.setAttributeNS(W,'w:'+name,String(value));return true;}
export async function openDocx(bytes){let zip;try{zip=await JSZip.loadAsync(bytes);}catch{throw Error('無法開啟 Word 檔案，請確認為未加密的 .docx。');}const files=Object.values(zip.files);if(files.length>5000||files.reduce((s,f)=>s+(f._data?.uncompressedSize||0),0)>180*1024*1024)throw Error('解壓縮後檔案過大，請先壓縮論文圖片。');if(!zip.file('word/document.xml')||!zip.file('[Content_Types].xml'))throw Error('這不是有效的 .docx 論文。');return zip;}
export async function inspectDocx(zip,{template=false}={}){const doc=parse(await zip.file('word/document.xml').async('string'));const paragraphs=elements(doc,'p').map((p,index)=>({index,text:elements(p,'t').map(t=>t.textContent).join('')}));const styles=zip.file('word/styles.xml')?parse(await zip.file('word/styles.xml').async('string')):null;
const start=bodyIndex(doc,styles);
const samples=template&&start>=0?sampleRules(doc,styles):{};
if(template&&start>=0&&styles)samples.structureProfile=(await structure(doc,styles,start,zip)).out;
return {paragraphs,start,...(template?{samples}:{hasTable41Marker:!!table41Marker(doc)})};}
export function readRequirement(raw){const t=raw.normalize('NFKC').replace(/\s+/g,' ').replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu,'$1');const rules={};const put=(key,value,evidence)=>{rules[key]={value:String(value),enabled:true,evidence:'原文：'+evidence.trim().slice(0,140)};};
const unique=(key,matches,convert=m=>m[1])=>{const values=matches.map(convert);if(new Set(values).size===1&&matches.length)put(key,values[0],matches[0][0]);};
if(/A4/i.test(t)&&!/(?:A3|Letter|B5)/i.test(t))put('paper','A4',t.match(/.{0,15}A4.{0,28}/i)[0]);
if(/\b(?:US\s+)?Letter\b/i.test(t)&&!/(?:A3|A4|B5)/i.test(t))put('paper','Letter',t.match(/.{0,15}Letter.{0,28}/i)[0]);
const unit='(?:公分|厘米|cm|centimeters?|吋|英吋|inch(?:es)?|mm|毫米)';const amount='(\\d+(?:\\.\\d+)?)';
const cm=m=>{const u=m[2].toLowerCase();return +(Number(m[1])*(/吋|inch/.test(u)?2.54:/mm|毫米/.test(u)?.1:1)).toFixed(3);};
for(const [key,label,en] of [['top','上','top'],['bottom','下','bottom'],['left','左','left'],['right','右','right']]){const re=new RegExp(`(?:${label}(?:方|邊界|邊距|側)?|${en}(?: margin)?)[\\s:：為各]*${amount}\\s*(${unit})`,'gi');unique(key,[...t.matchAll(re)],cm);}
for(const [pair,keys] of [['左右',['left','right']],['上下',['top','bottom']]]){const matches=[...t.matchAll(new RegExp(`${pair}(?:邊界|邊距)?[\\s各為:：]*${amount}\\s*(${unit})`,'gi'))];for(const key of keys){const label={left:'左',right:'右',top:'上',bottom:'下'}[key];const individual=[...t.matchAll(new RegExp(`(?:${label}(?:方|邊界|邊距|側)?|${key}(?: margin)?)[\\s:：為各]*${amount}\\s*(${unit})`,'gi'))];delete rules[key];unique(key,[...individual,...matches],cm);}}
const common=[...t.matchAll(new RegExp('(?:四邊|四周|各邊|all margins?)(?:的)?(?:邊界|邊距)?[\\s:：為各均]*'+amount+'\\s*('+unit+')','gi'))];
if(common.length)for(const key of ['top','bottom','left','right'])if(!rules[key])unique(key,common,cm);
const fontPatterns={cjk:/(?:中文|中文字[型體]?)[^。；;]{0,24}?(標楷體|新細明體|細明體|微軟正黑體|宋體|黑體)/g,latin:/(?:英文|英文字[型體]?)[^。；;]{0,30}?(Times\s+New\s+Roman|Arial|Calibri)/gi};for(const [key,re]of Object.entries(fontPatterns))unique(key,[...t.matchAll(re)],m=>m[1].replace(/\s+/g,' '));
// Cover and title font sizes do not become body font requirements.
const clauses=t.split(/[。；;]/).filter(s=>/本文|正文|body|中文.*英文/i.test(s));const sizes=[];for(const clause of clauses)sizes.push(...clause.matchAll(/(\d+(?:\.\d+)?)\s*(?:號|pt\b|點)/gi));unique('size',sizes,m=>Number(m[1]));
unique('line',[...t.matchAll(/(\d+(?:\.\d+)?)\s*(?:倍)?行距/g)],m=>Number(m[1]));if(!rules.line&&/單行間距|單倍行距|single[- ]spac/i.test(t))put('line',1,t.match(/單行間距|單倍行距|single[- ]spac\w*/i)[0]);if(!rules.line&&/雙倍行距|double[- ]spac/i.test(t))put('line',2,'雙倍行距');
if(/(?:顏色為|字[體色]為?|文字顏色)[\s:：]*(?:黑色|黑)/.test(t))put('color','黑色',t.match(/.{0,12}(?:顏色為|字[體色]為?|文字顏色)[\s:：]*(?:黑色|黑).{0,12}/)[0]);
if(/(?:各頁|每頁)[^。]{0,12}(?:正下方|下方中央)[^。]{0,12}(?:頁數|頁碼)|頁碼[^。]{0,20}(?:頁尾置中|下方置中|底端置中|下方中央)/.test(t))put('page','頁尾置中',t.match(/[^。]{0,15}(?:正下方|下方中央|頁尾置中|下方置中|底端置中)[^。]{0,20}/)[0]);for(const side of ['左','右']){const hit=t.match(new RegExp('頁碼[^。；]{0,16}(?:頁尾|下方|底端)(?:置|靠)'+side));if(hit)put('page','頁尾靠'+side,hit[0]);}
return rules;}
export async function formatDocx(bytes,settings,start,{preview=false}={}){const zip=await openDocx(bytes),doc=parse(await zip.file('word/document.xml').async('string')),paragraphs=elements(doc,'p');if(!Number.isInteger(start)||start<0||start>=paragraphs.length)throw Error('正文起始段落不正確。');const originalFormula=Array.from(doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/officeDocument/2006/math','oMath')).map(xml).join('');const changes=[],warnings=[],locations=[],counts={font:0,size:0,color:0,line:0};const styles=zip.file('word/styles.xml')?parse(await zip.file('word/styles.xml').async('string')):null;
const profile=settings.structureProfile;
if(settings.correctTable41){
  const marker=table41Marker(doc);
  if(!marker||!settings.typography||profile?.[39]?.value!=='續下頁／（續）')throw Error('未能確認表 4-1 續表標記，已停止修改。');
  marker.node.replaceData(marker.offset,1,'續');
  changes.push('表 4-1 續表標記「(績)」改為「(續)」，僅更正 1 字。');
}
const semanticStart=start||bodyIndex(doc,styles);
if(profile && semanticStart>=0)await applyStructure(doc,styles,semanticStart,zip,profile,{changes,warnings,locations,ensure,set});
const originalText=elements(doc,'t').map(n=>n.textContent).join('\u0000');
const styleMap=new Map(styles?elements(styles,'style').map(s=>[attr(s,'styleId'),s]):[]);function specialStyle(id,seen=new Set()){if(!id||seen.has(id))return false;seen.add(id);const s=styleMap.get(id);if(/heading|title|caption|toc|標題|标题|圖說|图说/i.test(id+' '+attr(s&&child(s,'name'),'val')))return true;if(s&&elements(s,'outlineLvl').some(n=>Number(attr(n,'val'))<9))return true;return s?specialStyle(attr(child(s,'basedOn'),'val'),seen):false;}
const hasAncestor=(p,name)=>{let node=p.parentElement;while(node){if(node.namespaceURI===W&&node.localName===name)return true;node=node.parentElement;}return false;};let skipped=0,eligible=0;
function applyFonts(pr,fonts){
  if(settings.documentFonts)return; // Apply once, after index and table repair.
  if(fonts.cjk||fonts.latin){const f=ensure(pr,'rFonts');let changed=false;for(const [name,value]of [['eastAsia',fonts.cjk],['ascii',fonts.latin],['hAnsi',fonts.latin]])if(value){changed=set(f,name,value)||changed;const theme=name==='eastAsia'?'eastAsiaTheme':name+'Theme';if(f.hasAttributeNS(W,theme)){f.removeAttributeNS(W,theme);changed=true;}}if(changed)counts.font++;}
}
const tableFonts={},sharedFonts={};
for(const key of ['cjk','latin']){
  const family=profile?.[39]?.tableFonts?.[key];
  if(settings[key]&&family){
    tableFonts[key]=family;
    if(family===settings[key])sharedFonts[key]=family;
  }
}
for(let i=start;i<paragraphs.length;i++){const p=paragraphs[i],text=elements(p,'t').map(t=>t.textContent).join(''),pp=child(p,'pPr');if(hasAncestor(p,'tbl')||/^[圖表]\s*\d|^[（(]續下頁/.test(text.trim())){
  const fonts=/^圖/.test(text.trim())?sharedFonts:tableFonts;
  if((fonts.cjk||fonts.latin)&&!p.getElementsByTagNameNS('http://schemas.openxmlformats.org/officeDocument/2006/math','oMath').length)for(const pr of elements(p,'rPr')){
    if(pr.parentElement.localName==='pPr'||!child(pr.parentElement,'t'))applyFonts(pr,fonts);
  }
}
if(!text.trim())continue;const ps=attr(pp&&child(pp,'pStyle'),'val');if(hasAncestor(p,'tbl')||hasAncestor(p,'txbxContent')||specialStyle(ps)||(pp&&elements(pp,'outlineLvl').some(n=>Number(attr(n,'val'))<9))||/^(第[一二三四五六七八九十百壹貳參\d]+[章節]|Chapter\s+\d+|[圖表]\s*\d|Figure\s*\d|Table\s*\d|摘要$|Abstract$|參考文獻$)/i.test(text.trim())||elements(p,'drawing').length||p.getElementsByTagNameNS('http://schemas.openxmlformats.org/officeDocument/2006/math','oMath').length||elements(p,'instrText').length||elements(p,'fldSimple').length){
  skipped++;
  const fonts=hasAncestor(p,'tbl')||/^表\s*\d|^[（(]續下頁/.test(text.trim())?tableFonts:sharedFonts;
  if(fonts.cjk||fonts.latin)for(const r of elements(p,'r')){
    if(!child(r,'t')||hasAncestor(r,'del')||r.closest('oMath'))continue;
    const pr=ensure(r,'rPr');
    if(/symbol|dingbat|wingdings|webdings/i.test(attr(child(pr,'rFonts'),'ascii')||''))continue;
    applyFonts(pr,fonts);
  }
  continue;
}eligible++;const previousCounts={...counts};if(settings.line!==undefined){const pr=ensure(p,'pPr'),spacing=ensure(pr,'spacing');let changed=set(spacing,'line',Math.round(settings.line*240));changed=set(spacing,'lineRule','auto')||changed;changed=set(ensure(pr,'snapToGrid'),'val','0')||changed;if(changed)counts.line++;}
for(const r of elements(p,'r')){if(!elements(r,'t').length||hasAncestor(r,'del')||elements(r,'fldChar').length)continue;const pr=ensure(r,'rPr');applyFonts(pr,settings);if(settings.size){let changed=set(ensure(pr,'sz'),'val',Math.round(settings.size*2));changed=set(ensure(pr,'szCs'),'val',Math.round(settings.size*2))||changed;if(changed)counts.size++;}if(settings.color){const color=ensure(pr,'color');let changed=set(color,'val','000000');for(const a of ['themeColor','themeTint','themeShade'])if(color.hasAttributeNS(W,a)){color.removeAttributeNS(W,a);changed=true;}if(changed)counts.color++;}}
const affected=Object.keys(counts).filter(k=>counts[k]>previousCounts[k]).map(k=>({font:'字型',size:'字級',color:'文字顏色',line:'行距'})[k]);if(affected.length)locations.push(`第 ${i+1} 個段落「${text.slice(0,70)}${text.length>70?'…':''}」：${affected.join('、')}。`);
}
if(Object.keys(tableFonts).length)changes.push('表格與表題依範例套用 '+Object.values(tableFonts).join('、')+'。與正文相同的字型也套用至圖說、文字方塊與章節標題。');
if(counts.font)changes.push(`字型：${[settings.cjk&&'中文 '+settings.cjk,settings.latin&&'英文 '+settings.latin].filter(Boolean).join('；')}。調整 ${counts.font} 個文字片段。`);if(counts.size)changes.push(`本文字級：${settings.size} pt。調整 ${counts.size} 個文字片段。`);if(counts.color)changes.push(`本文文字改為黑色：${counts.color} 個文字片段。`);if(counts.line)changes.push(`本文 ${settings.line} 倍行距，關閉段落對齊格線：${counts.line} 個段落。`);
const allSections=elements(doc,'sectPr').filter(s=>!hasAncestor(s,'sectPrChange'));const sections=allSections.filter(s=>{const p=s.parentElement?.localName==='pPr'?s.parentElement.parentElement:null;return !p||paragraphs.indexOf(p)>=start;});let paperCount=0,marginCount=0;const twips=cm=>Math.round(cm/2.54*1440);for(const s of sections){const beforePaper=paperCount,beforeMargin=marginCount;if(settings.paper){const size=ensure(s,'pgSz'),dims=settings.paper==='A4'?[11906,16838]:[12240,15840];if(attr(size,'orient')==='landscape'||Number(attr(size,'w'))>Number(attr(size,'h')))dims.reverse();let changed=set(size,'w',dims[0]);changed=set(size,'h',dims[1])||changed;if(changed)paperCount++;}let changed=false;for(const key of ['top','bottom','left','right'])if(settings[key]!==undefined)changed=set(ensure(s,'pgMar'),key,twips(settings[key]))||changed;if(changed)marginCount++;if(paperCount>beforePaper||marginCount>beforeMargin)locations.push(`第 ${allSections.indexOf(s)+1} 節：${[paperCount>beforePaper?'紙張大小／方向':'',marginCount>beforeMargin?'頁面邊界':''].filter(Boolean).join('、')}（此節全部頁面）。`);}
if(settings.coverMargins){
  const values=settings.coverMargins.split('/').map(Number);
  if(values.length!==4||values.some(v=>!Number.isFinite(v)||v<0||v>10))throw Error('封面四邊須介於 0 至 10 公分。');
  const cover=allSections[0],end=cover?.parentElement?.parentElement;
  const prefix=paragraphs.slice(0,paragraphs.indexOf(end)+1).map(p=>elements(p,'t').map(t=>t.textContent).join('')).join('').replace(/\s/g,'');
  if(end?.localName==='p' && /大學|University/i.test(prefix) && /論文|Thesis/i.test(prefix) && !/摘要|目錄|Abstract/i.test(prefix)){
    const margin=ensure(cover,'pgMar');
    const touched=['top','bottom','left','right'].map((k,i)=>set(margin,k,twips(values[i])));
    if(touched.some(Boolean)){changes.push('已依範例套用獨立封面四邊界：'+settings.coverMargins+' 公分。');locations.push('第 1 節：獨立封面邊界。');}
  }else warnings.push('封面未辨識為獨立節，請確認封面邊界。');
}
if(paperCount)changes.push(`紙張：${settings.paper} （保留原方向），調整 ${paperCount} 個節。`);if(marginCount)changes.push(`頁面邊界：${[['top','上'],['bottom','下'],['left','左'],['right','右']].filter(([k])=>settings[k]!==undefined).map(([k,n])=>n+' '+settings[k]+' 公分').join('、')}，調整 ${marginCount} 個節。`);
if(settings.page){const align=({'頁尾靠左':'left','頁尾靠右':'right'})[settings.page]||'center';const relPath='word/_rels/document.xml.rels';const rels=zip.file(relPath)?parse(await zip.file(relPath).async('string')):parse(`<Relationships xmlns="${REL}"/>`);const types=parse(await zip.file('[Content_Types].xml').async('string'));let inserted=0,aligned=0,footerId=1;for(const section of sections){for(const type of ['default','first','even']){if(type==='first'&&!child(section,'titlePg'))continue;if(type==='even'){const st=zip.file('word/settings.xml')?await zip.file('word/settings.xml').async('string'):'';if(!/evenAndOddHeaders/.test(st))continue;}let ref=elements(section,'footerReference').find(n=>attr(n,'type')===type);if(!ref){const sectionIndex=allSections.indexOf(section);for(let i=sectionIndex-1;i>=0&&!ref;i--)ref=elements(allSections[i],'footerReference').find(n=>attr(n,'type')===type);}const beforeFooter=inserted+aligned;let footer=null,oldPath=null;if(ref){const id=ref.getAttributeNS(R,'id');const rel=Array.from(rels.documentElement.children).find(n=>n.getAttribute('Id')===id);if(rel){const target=rel.getAttribute('Target');oldPath=target.startsWith('/')?target.slice(1):'word/'+target.replace(/^\.\//,'');if(zip.file(oldPath))footer=parse(await zip.file(oldPath).async('string'));}if(!footer){warnings.push('部分既有頁尾無法解析，已保留；請在 Word 檢查頁碼。');continue;}}if(!footer)footer=parse(`<w:ftr xmlns:w="${W}"/>`);
// Clone linked footers so untouched front matter retains its own footer.
const pageParagraphs=elements(footer,'p').filter(p=>/\bPAGE\b/i.test(elements(p,'instrText').map(n=>n.textContent).join(''))||elements(p,'fldSimple').some(n=>/\bPAGE\b/i.test(attr(n,'instr'))));if(pageParagraphs.length){for(const p of pageParagraphs)if(set(ensure(ensure(p,'pPr'),'jc'),'val',align))aligned++;}else{const p=footer.createElementNS(W,'w:p');footer.documentElement.append(p);set(ensure(ensure(p,'pPr'),'jc'),'val',align);const field=footer.createElementNS(W,'w:fldSimple');set(field,'instr',' PAGE ');set(field,'dirty','true');p.append(field);const r=footer.createElementNS(W,'w:r');const t=footer.createElementNS(W,'w:t');t.textContent='1';r.append(t);field.append(r);inserted++;}
if(inserted+aligned>beforeFooter)locations.push(`第 ${allSections.indexOf(section)+1} 節，${({default:'一般',first:'首頁',even:'偶數頁'})[type]}頁尾：${pageParagraphs.length?'既有頁碼改為'+settings.page:'新增'+settings.page+'頁碼'}。`);
while(zip.file(`word/thesisFooter${footerId}.xml`))footerId++;const path=`word/thesisFooter${footerId}.xml`;let id=`rIdThesis${footerId}`;while(Array.from(rels.documentElement.children).some(n=>n.getAttribute('Id')===id))id+='x';footerId++;zip.file(path,xml(footer));if(oldPath){const oldRels=oldPath.replace(/([^/]+)$/,'_rels/$1.rels');if(zip.file(oldRels))zip.file(path.replace(/([^/]+)$/,'_rels/$1.rels'),await zip.file(oldRels).async('uint8array'));}const rel=rels.createElementNS(REL,'Relationship');rel.setAttribute('Id',id);rel.setAttribute('Type',R+'/footer');rel.setAttribute('Target',path.slice(5));rels.documentElement.append(rel);const over=types.createElementNS(CT,'Override');over.setAttribute('PartName','/'+path);over.setAttribute('ContentType','application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml');types.documentElement.append(over);let direct=elements(section,'footerReference').find(n=>attr(n,'type')===type);if(!direct){direct=doc.createElementNS(W,'w:footerReference');section.insertBefore(direct,Array.from(section.children).find(n=>!['headerReference','footerReference'].includes(n.localName))||null);set(direct,'type',type);}direct.setAttributeNS(R,'r:id',id);
}}zip.file(relPath,xml(rels));zip.file('[Content_Types].xml',xml(types));if(inserted)changes.push(`新增${settings.page}的自動頁碼：${inserted} 個頁尾（保留原有頁尾內容）。`);if(aligned)changes.push(`既有頁碼改為${settings.page}：${aligned} 個頁尾段落。`);if(inserted||aligned)warnings.push('保留原節的頁碼起算與數字格式；若正文需重新從 1 起算或前言使用羅馬數字，請在 Word 檢查。既有頁首頁碼不會移除。');}
if(settings.repairIndexes && semanticStart>0){changes.push(...repairIndexes(doc,elements(doc,'p'),semanticStart,profile,styles));if(styles)zip.file('word/styles.xml',xml(styles));}
await embedLinkedCharts(zip,changes,warnings);
// Keep field refresh under the author's control. Requesting a full update on
// open also prompts Word about external sources in otherwise ordinary theses.
if(zip.file('word/settings.xml')){
  const settingsDoc=parse(await zip.file('word/settings.xml').async('string'));
  const update=child(settingsDoc.documentElement,'updateFields');
  if(update&&!['0','false','off'].includes(attr(update,'val'))){
    update.remove();
    zip.file('word/settings.xml',xml(settingsDoc));
    changes.push('開啟文件時保留現有欄位結果；可在 Word 手動更新目錄與頁碼。');
  }
}
if(elements(doc,'t').map(n=>n.textContent).join('\u0000')!==originalText||Array.from(doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/officeDocument/2006/math','oMath')).map(xml).join('')!==originalFormula)throw Error('內容完整性檢查未通過，已停止輸出。');if(profile?.[39]?.value)prepareTables(doc,settings.tableCuts,{ensure,set,changes,warnings,locations});
if(settings.repairIndexes && semanticStart>0){
  changes.push(...repairNativeRows(doc,profile));
  const count=linkIndexPages(doc,profile);
  if(count)changes.push('已將 '+count+' 筆目錄頁碼連至正文書籤。');
}
if(settings.typography){
  if(profile?.[29]?.value==='upperRoman')await fillRomanFooters(doc,zip,changes);
  if(profile?.[39]?.value&&!settings.tableCuts&&elements(doc,'t').some(n=>n.textContent.includes('續下頁')))splitWideMatrices(doc,{ensure,set,changes,warnings,locations});
  if(profile?.[39]?.value)fillNotices(doc,changes);
  const checked=typography(doc,bodyIndex(doc,styles),settings,{ensure,set});
  changes.push('依範例分別套用前置頁、各層標題、正文、圖說與表格格式，共 '+checked.total+' 個文字段落。');
}
if(settings.documentFonts&&(settings.cjk||settings.latin)){
  const changed=await visitFontParts(zip,doc,settings,true);
  changes.push('全文字型（含前置頁、圖表、文字方塊、頁碼與清單編號）：'+[settings.cjk,settings.latin].filter(Boolean).join('、')+'。修正 '+changed+' 處。');
}
zip.file('word/document.xml',xml(doc));
if(!settings.typography)warnings.push(`文字格式處理範圍：第 ${start+1} 個段落起的 ${eligible} 個一般段落；另有 ${skipped} 個特殊段落不套用一般正文行距和字級。`);if(start>0)warnings.push('頁面設定以「節」為單位；正文起點與前置頁若屬同一節，該節全部頁面會一併套用。');if(elements(doc,'ins').length||elements(doc,'del').length)warnings.push('文件含追蹤修訂，已保留；建議在 Word 確認修訂狀態。');warnings.push('字型須在開啟檔案的電腦上安裝，否則 Word 可能代換字型。橫向跨頁、圖表寬度及特殊章節請另行確認。');if(preview)return{changes,warnings,locations};const blob=await zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',compression:'DEFLATE',compressionOptions:{level:6}});return{blob,changes,warnings,locations};}
function fillNotices(doc,changes){
  const key=p=>p?.localName==='p'?elements(p,'t').map(t=>t.textContent).join('').normalize('NFKC').replace(/\s/g,''):'';
  for(const table of elements(doc,'tbl')){
    if(table.parentElement.localName!=='body')continue;
    const notice=table.nextElementSibling,id=key(table.previousElementSibling).match(/^表\d+[-.‐‑–—]\d+/)?.[0];
    if(!id||notice?.localName!=='p'||Array.from(notice.children).some(n=>n.localName!=='pPr'&&n.localName!=='r')||
       elements(notice,'r').some(r=>Array.from(r.children).some(n=>n.localName!=='rPr'))||elements(notice,'sectPr').length)continue;
    const next=key(notice.nextElementSibling);
    if(next.match(/^表\d+[-.‐‑–—]\d+/)?.[0]!==id||!next.endsWith('(續)'))continue;
    const run=doc.createElementNS(W,'w:r');
    ensure(run,'t').textContent='(續下頁)';notice.append(run);
    changes.push(id+' 補入續下頁提示');
  }
}
async function fillRomanFooters(doc,zip,changes){
  const rel=zip.file('word/_rels/document.xml.rels');
  if(!rel)return;
  const paths=new Map(Array.from(parse(await rel.async('string')).documentElement.children).map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
  for(const sect of elements(doc,'sectPr')){
    if(attr(child(sect,'pgNumType'),'fmt')!=='upperRoman')continue;
    const list=[];
    for(const ref of elements(sect,'footerReference')){
      const path=paths.get(ref.getAttributeNS(R,'id'));
      if(!path||!/^footer\d+\.xml$/.test(path))continue;
      const f=parse(await zip.file('word/'+path).async('string'));
      const code=elements(f,'instrText').map(t=>t.textContent).join('').trim();
      const value=elements(f,'t').map(t=>t.textContent).join('').trim();
      if(elements(f,'drawing').length||elements(f,'pict').length)continue;
      list.push({ref,empty:!value&&!code&&!elements(f,'fldSimple').length,page:/^PAGE(?:\s|$)/i.test(code)&&/^[IVXLCDM0-9]*$/i.test(value)});
    }
    const source=list.find(x=>x.page);
    if(source)for(const x of list.filter(x=>x.empty)){
      x.ref.setAttributeNS(R,'r:id',source.ref.getAttributeNS(R,'id'));
      changes.push('前置頁空白頁尾沿用同節的 PAGE 頁碼欄位。');
    }
  }
}
function splitWideMatrices(doc,api){
  const tables=elements(doc,'tbl').filter(t=>t.parentElement.localName==='body');
  for(const t of tables.reverse()){
    const grid=child(t,'tblGrid'),caption=t.previousElementSibling;
    if(!grid||!caption||elements(grid,'gridCol').length<14)continue;
    const title=elements(caption,'t').map(x=>x.textContent).join('').replace(/\s/g,'');
    const id=title.match(/^表(\d+)[-.－](\d+)/);
    const rows=Array.from(t.children).filter(r=>r.localName==='tr');
    if(!id||rows.length<14||/[（(]續/.test(title)||!elements(rows[0],'gridSpan').length)continue;
    const safe=rows.map((r,j)=>j>=4&&j<rows.length-2&&!elements(r,'vMerge').some(n=>attr(n,'val')!=='restart')?j:0).filter(Boolean);
    const cut=safe.sort((a,b)=>Math.abs(a-rows.length/2)-Math.abs(b-rows.length/2))[0];
    if(cut)prepareTables(doc,'表'+id[1]+'-'+id[2]+'：'+(cut+1)+'/2',{...api,onlyPlanned:true});
  }
}
export function applyMeasuredCuts(doc,request,settings,bodyStart){
  const changes=[];
  prepareTables(doc,request,{ensure,set,changes,warnings:[],locations:[],onlyPlanned:true});
  if(settings?.typography)typography(doc,bodyStart,settings,{ensure,set});
  return changes;
}

// A list label is rendered from numbering.xml, not from the paragraph text.
// Also include the cached contents and switches of PAGE and TOC fields.
const fontSlots=[['eastAsia','cjk'],['ascii','latin'],['hAnsi','latin']];
async function visitFontParts(zip,doc,fonts,write){
  let changes=0;
  const stats={cjk:{total:0,bad:0},latin:{total:0,bad:0}};
  // Word draws chart tick labels using DrawingML, outside w:rFonts.
  for(const entry of zip.file(/^word\/charts\/chart\d+\.xml$/)){
    const chart=parse(await entry.async('string')),before=changes;
    const drawing='http://schemas.openxmlformats.org/drawingml/2006/main';
    for(const [tag,key] of [['latin','latin'],['ea','cjk']]){
      if(!fonts[key])continue;
      for(const font of chart.getElementsByTagNameNS(drawing,tag)){
        if(!font.closest('valAx,catAx')||font.closest('title'))continue;
        const check=stats[key];check.total++;
        if(font.getAttribute('typeface')===fonts[key])continue;
        if(write){font.setAttribute('typeface',fonts[key]);changes++;}
        else{check.bad++;check.first||=entry.name+' 座標軸';}
      }
    }
    if(write&&before!==changes)zip.file(entry.name,xml(chart));
  }
  const parts=['word/document.xml',...Object.keys(zip.files).filter(n=>/^word\/(?:header[^/]*|footer[^/]*|thesisFooter\d+|footnotes|endnotes|numbering)\.xml$/i.test(n))];
  for(const part of parts){
    const root=part==='word/document.xml'?doc:parse(await zip.file(part).async('string'));
    const prior=changes;
    const paragraphs=elements(root,'p');
    function visit(node,where){
      const pr=child(node,'rPr');
      const current=pr&&child(pr,'rFonts');
      if(/^(symbol|wingdings.*|webdings|dingbats)$/i.test(attr(current,'ascii')))return;
      let changed=false;
      for(const [slot,key] of fontSlots){
        if(!fonts[key])continue;
        const theme=slot+'Theme';
        const ok=attr(current,slot)===fonts[key]&&!current?.hasAttributeNS(W,theme);
        if(!write){
          const check=stats[key];check.total++;
          if(!ok){check.bad++;check.first??=where();}
        }else if(!ok){
          let props=pr||child(node,'rPr');
          if(!props&&node.localName==='lvl'){
            props=root.createElementNS(W,'w:rPr');node.append(props);
          }
          const f=ensure(props||ensure(node,'rPr'),'rFonts');
          set(f,slot,fonts[key]);f.removeAttributeNS(W,theme);changed=true;
        }
      }
      if(changed)changes++;
    }
    const place=p=>part==='word/document.xml'?'第 '+(paragraphs.indexOf(p)+1)+' 段':part;
    for(const r of elements(root,'r')){
      if(!Array.from(r.children).some(n=>n.namespaceURI===W&&['t','instrText','fldChar','tab','noBreakHyphen'].includes(n.localName)))continue;
      if(r.closest('oMath,del'))continue;
      visit(r,()=>place(r.closest('p')));
    }
    // Format paragraph marks for text, tabs and automatic numbering. Empty
    // spacer lines around anchored figures carry layout, not printed text.
    for(const p of paragraphs){
      const pp=child(p,'pPr');
      if(!pp||!child(pp,'rPr'))continue;
      if(child(pp,'numPr')||child(pp,'tabs')||p.parentElement.localName==='tc'||
        Array.from(p.children).some(r=>r.localName==='r'&&(child(r,'t')||child(r,'tab')||child(r,'fldChar')))){
        visit(pp,()=>place(p));
      }
    }
    if(part==='word/numbering.xml')for(const level of elements(root,'lvl')){
      const type=attr(child(level,'numFmt'),'val');
      if(type&&!['bullet','none'].includes(type))visit(level,()=>'自動編號層級 '+(Number(attr(level,'ilvl'))+1));
    }
    if(write&&part!=='word/document.xml'&&changes!==prior)zip.file(part,xml(root));
  }
  return write?changes:stats;
}

export async function auditDocumentFonts(blob,settings,rows){
  const fonts=settings.documentFonts&&(settings.cjk||settings.latin);
  if(!fonts&&!settings.typography)return;
  const zip=await openDocx(await blob.arrayBuffer());
  const doc=parse(await zip.file('word/document.xml').async('string'));
  let checked;
  if(settings.typography){
    const styles=zip.file('word/styles.xml')?parse(await zip.file('word/styles.xml').async('string')):null;
    checked=typography(doc,bodyIndex(doc,styles),settings);
    if(checked.bad.length){
      const issue=checked.bad[0];
      throw Error('排版複核未通過：第 '+issue.paragraph+' 段（'+issue.name+'）'+issue.problems.join('、')+'，已停止下載。');
    }
  }
  if(!fonts)return checked;
  const expected={cjk:rows[9].expected,latin:rows[10].expected};
  const stats=await visitFontParts(zip,doc,expected,false);
  for(const [key,id] of [['cjk',10],['latin',11]]){
    const row=rows[id-1],check=stats[key];
    if(!row.selected||!row.expected)continue;
    row.name=row.name.replace(/^正文(?:及圖表)?/,'全文');
    row.where=check.first||'封面、前置頁、正文、圖表、欄位與自動編號';
    row.actual=check.bad?check.bad+' 處設定不符':check.total?row.expected:'無法讀取';
    row.status=check.bad?'不符':check.total?'符合':'待人工確認';
  }
  return checked;
}
