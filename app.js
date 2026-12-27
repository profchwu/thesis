import {documentType,manuscriptType} from './document-type.js';
import {conferenceRules,samplePage,labels as conferenceLabels} from './conference-rules.js';
import {verifyOriginal} from './content-guard.js';
import {recordCompletion} from './dashboard.js';
import {writtenProfile,schoolNotes} from './written-profile.js';
import {assess,rates} from './layout-audit.js';
import {outputNames,createLayoutReport} from './layout-report.js';
import {names as structureNames} from './structure.js';
import {AUTHOR,DISCLAIMER} from './notice.js?v=20260922-citations10';
import {refreshChecklist} from './checklist.js';
import {auditDocumentFonts, readRequirement, openDocx, inspectDocx, formatDocx} from './engine.js?v=fonts2';
const $=s=>document.querySelector(s);
const defs=[['paper','紙張大小','select',['A4','Letter']],['top','上邊界（公分）','number'],['bottom','下邊界（公分）','number'],['left','左邊界（公分）','number'],['right','右邊界（公分）','number'],['coverMargins','獨立封面邊界（上 / 下 / 左 / 右）','text'],['cjk','中文字型','text'],['latin','英文字型','text'],['size','本文字級（pt）','number'],['line','本文行距（倍）','number'],['color','本文文字顏色','select',['黑色']],['page','頁碼位置','select',['頁尾置中','頁尾靠左','頁尾靠右']]];
let activeSource=null;
let thesis=null,requirements=null,rules={},output=null,report='',reportDoc=null,busy=false,plan=null;
let enabledStructure=new Set(),reportData=null;
const LIBRARY_KEY='thesis-studio-requirements-v1';
let library=[];
try{const saved=JSON.parse(localStorage.getItem(LIBRARY_KEY)||'[]');if(Array.isArray(saved))library=saved.filter(x=>x&&typeof x.id==='string'&&typeof x.name==='string'&&typeof x.text==='string'&&x.text.length<=1500000&&typeof x.date==='string');}catch{}
function drawLibrary(selected=''){const select=$('#saved-requirements');for(const option of Array.from(select.options))if(option.hasAttribute('data-saved'))option.remove();for(const item of library){const option=new Option(`${item.name}｜${item.date}`,item.id);option.dataset.saved='1';select.add(option);}select.value=selected;}
async function rememberRequirement(text,name,samples={}){const normalized=text.normalize('NFKC').replace(/\s+/g,' ').trim();const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalized+JSON.stringify(samples)));const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');const exists=library.find(x=>x.id===id);if(!exists)library.unshift({id,name,text,samples,date:new Date().toLocaleDateString('zh-TW')});drawLibrary(id);try{localStorage.setItem(LIBRARY_KEY,JSON.stringify(library));$('#library-note').textContent='規範已記住，下次可從下拉選單選取。僅儲存於目前瀏覽器，不保存論文；不跨裝置同步。';}catch{$('#library-note').textContent='瀏覽器儲存空間不足或禁止儲存：本次仍可使用規範，但關閉後可能需重新上傳。';}}
function formatProgress(){
  const box=$('#format-progress'),meter=$('#format-meter');
  const start=performance.now();
  const tick=()=>{$('#format-elapsed').textContent='已用 '+Math.floor((performance.now()-start)/1000)+' 秒';};
  const timer=setInterval(tick,1000);
  tick();
  box.hidden=false;
  return {
    step(index,title,detail){
      meter.value=index;
      $('#format-stage').textContent=index+' / 5　'+title;
      $('#format-detail').textContent=detail;
    },
    close(){clearInterval(timer);box.hidden=true;}
  };
}
let currentProgress;
const status=(text,error=false)=>{$('#status').textContent=text;$('#status').classList.toggle('error',error);};
function invalidate(){plan=null;$('#plan').hidden=true;output=null;report='';reportDoc=null;reportData=null;$('#result').hidden=true;update();}
function update(){$('#review-empty').hidden=!!plan||!!output;$('#confirm-format').disabled=busy||!plan;const enabled=Object.values(rules).filter(r=>r.enabled).length+enabledStructure.size;$('#format').disabled=busy||!thesis||!requirements||(!enabled&&!enabledStructure.size);$('#ready-text').textContent=busy?'處理中，請稍候…':thesis&&requirements?`將套用 ${enabled} 項排版設定`:'完成匯入後即可整理';$('#rule-count').textContent=requirements?`${enabled} 項已選取`:'等待讀取';$('#top-preview').textContent=rules.top?.enabled?`上邊界 ${rules.top.value} cm`:'上邊界 —';$('#preview-values').textContent=defs.filter(([key])=>rules[key]?.enabled).map(([key,label])=>`${label}：${rules[key].value}`).join(' · ')||'載入規範後，這裡會顯示排版設定。';$('.steps li:nth-child(2)').classList.toggle('active',!!requirements);$('.steps li:nth-child(3)').classList.toggle('active',!!output);updateGuidance();}
function updateGuidance(){const stage=output||plan?3:thesis&&requirements?2:1;for(const item of document.querySelectorAll('.steps [data-stage]')){const n=Number(item.dataset.stage),done=n<stage||(n===3&&!!output);item.classList.toggle('active',n===stage);item.classList.toggle('complete',done);if(n===stage)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');item.querySelector('.stage-state').textContent=done?'已完成':n===stage?'目前步驟':'待操作';}$('#guide-import').textContent=thesis&&requirements?'論文與規範已就緒，可繼續設定':thesis?'下一步：上傳或選取學校規範':requirements?'下一步：上傳 Word 論文':'上傳 Word，再上傳或選取學校規範';$('#guide-format').textContent=stage===2?'下一步：核對設定及正文起點，點選預覽':'核對設定與正文起點，再列出修改項目';$('#guide-download').textContent=output?'已完成：下載 Word 及排版報告書':plan?'下一步：查看各類清單，確認後產生 Word':'逐項檢視 → 確認套用 → 下載 Word';}
$('#guide-ai').addEventListener('click',()=>$('#open-ai').click());
function drawRules(){
const panel=$('#structure-source'),profile=requirements?.structureProfile;
panel.hidden=!profile;
if(profile){
  const snapshot=requirements.sourceRules;const layoutCount=['paper','top','bottom','left','right','cjk','latin','size','line'].filter(k=>snapshot[k]?.value).length+(snapshot.coverMargins?.value?4:0);
  const extra=Object.values(profile).filter(r=>r.value).length;
  panel.querySelector('summary').textContent='範例辨識 '+(layoutCount+extra)+'/40（'+((layoutCount+extra)*2.5)+'%）｜查看逐項依據';
}
panel.querySelector('ol').replaceChildren(...Object.entries(profile||{}).map(([id,row])=>{const li=document.createElement('li');li.value=Number(id);const label=document.createElement('label'),check=document.createElement('input');
check.type='checkbox';check.id='enable-structure-'+id;check.checked=enabledStructure.has(Number(id));
check.addEventListener('change',()=>{if(check.checked)enabledStructure.add(Number(id));else enabledStructure.delete(Number(id));invalidate();});
label.append(check,document.createTextNode(' '+structureNames[id-14]+'：'+(row.value||'需人工確認')+(row.points?' '+row.points+' pt':'')+'。'+row.at));li.append(label);return li;}));
const conf=requirements?.conference;
const pending=activeSource&&!requirements;
const choose=$('#document-type');
choose.disabled=busy||!activeSource;
if(!activeSource){choose.value='';$('#type-note').textContent='讀取格式規範後自動判別';}
for(const selector of ['.scope-grid','.scope-note','label[for="table-cuts"]','#table-cuts','#repair-indexes']){
  const el=selector==='#repair-indexes'?$(selector).parentElement:$(selector);
  el.style.display=conf||pending?'none':'';
}
$('.compact-help').textContent=conf?'依規範自動辨識通欄區與雙欄起點，保留原稿文字和數字。':pending?'確認類型後才會載入排版設定。':'核對下方設定與正文起點，再列出預計修改項目。';
$('#rules').style.display=pending?'none':'';
$('#audit-review summary span').textContent=conf?'研討會排版與內容檢核':'排版達成率與人工核對';
$('#audit-pdf').closest('label').hidden=!!conf;
if(conf){
  panel.hidden=false;
  const entries=Object.entries(conf.v);
  panel.querySelector('summary').textContent='研討會雙欄 · 規範辨識 '+entries.length+'/40｜查看逐項依據';
  panel.querySelector('ol').replaceChildren(...entries.map(([id,val])=>{
    const li=document.createElement('li');li.value=+id;li.textContent=conferenceLabels[id-1]+'　'+(Array.isArray(val)?val.join('–'):val);return li;
  }));
}
const container=$('#rules');container.replaceChildren();for(const [key,label,type,options] of defs){if(conf&&["page","color","coverMargins"].includes(key))continue;const rule=rules[key]??={value:'',enabled:false,evidence:''};const box=document.createElement('div');box.className='rule';const lab=document.createElement('label');lab.className='rule-label';const check=document.createElement('input');check.type='checkbox';check.checked=rule.enabled;check.id=`enable-${key}`;lab.append(check,document.createTextNode(label));const input=document.createElement(type==='select'?'select':'input');input.id=`rule-${key}`;input.setAttribute('aria-label',label);if(type==='select'){input.add(new Option('保留原格式',''));for(const v of options)input.add(new Option(v,v));}else{input.type=type;if(type==='number'){input.min=key==='size'?'6':key==='line'?'0.5':'0';input.max=key==='size'?'72':key==='line'?'4':'10';input.step='0.1';}input.placeholder='未辨識，保留原格式';}input.value=rule.value;const evidence=document.createElement('small');evidence.textContent=rule.evidence||'原文未明確辨識；如要套用，可自行指定。';check.addEventListener('change',()=>{rule.enabled=check.checked;invalidate();});input.addEventListener('input',()=>{rule.value=input.value;rule.enabled=!!input.value;check.checked=rule.enabled;rule.evidence='使用者手動指定';evidence.textContent=rule.evidence;invalidate();});const sourceDetails=document.createElement('details');sourceDetails.className='rule-evidence';const sourceSummary=document.createElement('summary');sourceSummary.textContent='來源';sourceDetails.append(sourceSummary,evidence);box.append(lab,input,sourceDetails);container.append(box);}update();}
async function loadRules(text,name,samples={},override=''){document.dispatchEvent(new Event('thesis-context-changed')); const detected=documentType(text,name),type=override||detected;
activeSource={text,name,samples};
requirements=null;rules={};enabledStructure.clear();invalidate();
$('#document-type').value=type;
$('#repair-indexes').checked=false;$('#table-cuts').value='';
$('#document-font-note').hidden=true;$('#pdf-result').textContent='';
$('#source-pages').value='';$('#audit-pdf').value='';
$('#source').textContent=text;$('#requirements-name').textContent=name;
$('#type-note').textContent=type?(override?'已手動選擇':'已自動辨識')+' · '+(type==='conference'?'研討會論文':'學位論文'):'類型不明或規範同時提及兩種論文，請選擇排版類型。';
const conference=type==='conference'&&conferenceRules(text,samples.pageGeometry);
if(!type||type==='conference'&&!conference){
  if(type)$('#type-note').textContent='這份研討會規範未明訂雙欄，已停止套用雙欄與學位論文設定。';
  drawRules();status($('#type-note').textContent);return;
}
const {pageGeometry,...degreeSamples}=samples;
if(conference){
  rules=structuredClone(conference.rules);enabledStructure.clear();
  requirements={type,name,text,conference,sourceRules:conference.rules};
  $('#document-font-note').hidden=true;$('#repair-indexes').checked=false;
  $('#source').textContent=text;$('#requirements-name').textContent=name;invalidate();drawRules();
  status('已辨識研討會雙欄規範，請檢視逐項依據。');return;
}
const {structureProfile:sampleProfile,documentFonts:whole,typography:pattern,...layout}=degreeSamples;
let documentFonts=!!whole,typography=pattern;
const combined={...sampleProfile,...writtenProfile(text)};
if(sampleProfile?.[39]?.tableFonts)combined[39]={...combined[39],tableFonts:sampleProfile[39].tableFonts};
for(const id of [38,39]){
  if(sampleProfile?.[id]?.captionLine&&combined[id]&&!combined[id].captionLine)
    combined[id]={...combined[id],captionLine:sampleProfile[id].captionLine};
}
if(!whole&&text.replace(/\s/g,'').includes('金門大學')){
 const bytes=new TextEncoder().encode(text.normalize('NFKC').replace(/\s+/g,' ').trim());
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const preset=await kinmen();
 if(digest===preset.sourceHash){
   for(const id of [19,20,21]){
     const rule=preset.samples.structureProfile[id];
     combined[id]={...rule,...(combined[id]?.value?combined[id]:{}),points:rule.points,center:rule.center};
   }
   documentFonts=preset.samples.documentFonts;typography=preset.samples.typography;
 }
}
const structureProfile=Object.keys(combined).length?combined:undefined;
const sourceRules={...layout,...readRequirement(text)};rules=structuredClone(sourceRules);enabledStructure=new Set(Object.keys(structureProfile||{}).map(Number));requirements={type,name,text,structureProfile,sourceRules,documentFonts,typography};
$('#document-font-note').hidden=!documentFonts;$('#repair-indexes').checked=Boolean(structureProfile?.[31]?.value);$('#source').textContent=text;$('#requirements-name').textContent=name;invalidate();drawRules();status(`已讀取「${name}」。請檢視擷取結果；未辨識與特殊要求請參閱原文。`);}
$('#document-type').addEventListener('change',async e=>{
  if(!activeSource||busy)return;
  const {text,name,samples}=activeSource;
  lock(true);
  try{await loadRules(text,name,samples,e.target.value)}
  catch(error){requirements=null;rules={};enabledStructure.clear();drawRules();status(error.message,true)}
  finally{lock(false)}
});
function lock(value){busy=value;$('#document-type').disabled=value||!activeSource;for(const s of ['#source-pages','#thesis','#requirements','#preset','#saved-requirements','#scope','#body-start'])$(s).disabled=value||(s==='#body-start'&&!thesis);for(const el of document.querySelectorAll('#rules input,#rules select,#structure-source input,#table-cuts,#repair-indexes'))el.disabled=value;update();}
async function upload(file,kind){if(!file||busy)return;document.dispatchEvent(new Event('thesis-context-changed'));lock(true);invalidate();$('#table-cuts').value='';status('正在讀取檔案…');try{if(file.size>(kind==='thesis'?30:15)*1024*1024)throw Error('檔案超過大小上限，請縮小後再試。');const ext=file.name.split('.').pop().toLowerCase();if(kind==='thesis'){if(thesis)$('#source-pages').value='';if(ext!=='docx')throw Error('論文請使用 .docx。舊版 .doc 請先在 Word 另存為 .docx。');const bytes=await file.arrayBuffer();const zip=await openDocx(bytes);const info=await inspectDocx(zip);thesis={name:file.name,bytes,info,kind:manuscriptType(info.paragraphs)};$('#thesis-name').textContent=file.name;const start=$('#body-start');start.replaceChildren();start.add(new Option('請選擇正文起點',''));for(const p of info.paragraphs.filter(p=>p.text.trim()))start.add(new Option(`${p.index+1} · ${p.text.slice(0,80)}`,String(p.index)));if(info.start>=0)start.value=String(info.start);status(`已讀取 ${info.paragraphs.filter(p=>p.text.trim()).length} 個段落。${info.start>=0?'已找到可能的正文起點，請確認。':'請選擇正文起始段落，或改為套用全文一般段落。'}`);}else{let text='',samples={};if(ext==='txt')text=await file.text();else if(ext==='docx'){const zip=await openDocx(await file.arrayBuffer());const info=await inspectDocx(zip,{template:true});samples=info.samples??{};text=info.paragraphs.map(p=>p.text).join('\n');}else if(ext==='pdf'){const pdfjs=await import('./vendor/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',import.meta.url).href;const pdf=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;try{if(pdf.numPages>150)throw Error('規範 PDF 超過 150 頁，請擷取相關章節再上傳。');for(let n=1;n<=pdf.numPages;n++){const page=await pdf.getPage(n);const content=await page.getTextContent();
if(n<3)(samples.pageGeometry??=[]).push(samplePage(content.items,page.view[2],page.view[3]));
text+=content.items.map(i=>i.str+(i.hasEOL?'\n':' ')).join('')+'\n';}}finally{await pdf.destroy();}}else throw Error('規範請使用 PDF、.docx 或 UTF-8 TXT。');if(text.replace(/\s/g,'').length<30)throw Error('無法讀取足夠文字。掃描 PDF 請先做文字辨識（OCR），或改用文字版規範。');if(documentType(text,file.name)==='degree')delete samples.pageGeometry;
await loadRules(text,file.name,samples);await rememberRequirement(text,file.name,samples);}}catch(e){if(kind==='thesis'){thesis=null;$('#thesis-name').textContent='讀取失敗，請重新選擇';$('#body-start').replaceChildren(new Option('上傳論文後選擇',''));}else{activeSource=null;requirements=null;rules={};enabledStructure.clear();$('#requirements-name').textContent='讀取失敗，請重新選擇';$('#source').textContent='尚未載入格式要求。';drawRules();}status(e.message||'無法讀取檔案，請確認格式及密碼保護。',true);}finally{lock(false);}}
for(const kind of ['thesis','requirements']){const input=$(`#${kind}`),drop=$(`#${kind}-drop`);input.addEventListener('change',()=>upload(input.files[0],kind));drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('drag');});drop.addEventListener('dragleave',()=>drop.classList.remove('drag'));drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('drag');upload(e.dataTransfer.files[0],kind);});}
async function loadPreset(){if(busy)return;lock(true);try{const response=await fetch('./nthu.json');if(!response.ok)throw Error('無法載入清大規範');await loadRules((await response.json()).text,'清大研究生畢業論文格式｜114.05.29');$('#saved-requirements').value='nthu';}catch(e){status(e.message,true);}finally{lock(false);}}
$('#preset').addEventListener('click',loadPreset);
async function kinmen(){const res=await fetch('./kinmen.json');if(!res.ok)throw Error('金門規範讀取失敗，請重新選取。');return res.json();}
$('#saved-requirements').addEventListener('change',async()=>{
 if(busy)return;
 const id=$('#saved-requirements').value;if(id==='nthu')return loadPreset();
 lock(true);invalidate();$('#table-cuts').value='';
 try{
   if(id==='kinmen'){const preset=await kinmen();await loadRules(preset.text,preset.name,preset.samples);return;}
   const saved=library.find(x=>x.id===id);
   if(saved){
     let samples=saved.samples;
     if(!samples?.structureProfile?.[39]?.tableFonts&&saved.name.includes('金門')){
       const preset=await kinmen(),bytes=new TextEncoder().encode(saved.text.normalize('NFKC').replace(/\s+/g,' ').trim());
       const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
       if(hash===preset.sourceHash)samples=preset.samples;
     }
     await loadRules(saved.text,saved.name,samples);return;
   }
   activeSource=null;requirements=null;rules={};enabledStructure.clear();$('#source').textContent='尚未載入格式要求。';$('#requirements-name').textContent='尚未選擇檔案';drawRules();
 }catch(e){activeSource=null;requirements=null;rules={};enabledStructure.clear();drawRules();status(e.message,true);}finally{lock(false);}
});
$('#table-cuts').addEventListener('input',invalidate);
$('#repair-indexes').addEventListener('change',invalidate);
$('#scope').addEventListener('change',invalidate);$('#body-start').addEventListener('change',invalidate);
async function confirmConversion(){
 const dialog=$('#conversion-check');
 dialog.querySelector('p').textContent=thesis.kind==='degree'
  ?'原稿為博碩士論文，目標為研討會論文。將保留原文與數字，把題名、摘要與關鍵詞移到前面，正文改為雙欄，寬表與大圖可跨欄。學位版頁碼與浮水印不沿用。篇幅或摘要超限會另列，不會刪減原文。'
  :'原稿疑似研討會論文，目標為學位論文。將依學校規範排版，缺少的封面或審定書不會自動補寫。';
 dialog.returnValue='cancel';
 return new Promise(resolve=>{
   dialog.addEventListener('close',()=>resolve(dialog.returnValue==='convert'),{once:true});
   dialog.showModal();
 });
}
async function run(mode='preview'){if(mode==='apply'&&!plan)throw Error('請先重新檢視預計修改清單。');if(busy||!thesis||!requirements)throw Error('請先上傳論文及讀取格式要求。');if(mode==='preview'&&thesis.kind&&thesis.kind!==requirements.type&&!await confirmConversion()){
 invalidate();status('已取消轉換，原稿與規範設定已保留。');return;
}
const selected={};for(const [key,label,type] of defs){const r=rules[key];if(!r?.enabled||!$('#rule-'+key))continue;if(!String(r.value).trim())throw Error(`請填寫「${label}」，或取消勾選。`);if(type==='number'){const n=Number(r.value),el=$(`#rule-${key}`);if(!Number.isFinite(n)||n<Number(el.min)||n>Number(el.max))throw Error(`「${label}」超出可用範圍（${el.min}–${el.max}）。`);selected[key]=n;}else selected[key]=r.value;}if(!Object.keys(selected).length&&!enabledStructure.size)throw Error('請至少選擇一項排版設定。');const conf=requirements.conference;const start=conf||$('#scope').value==='all'?0:Number($('#body-start').value);if(!conf&&$('#scope').value==='body'&&$('#body-start').value==='')throw Error('請先選擇正文起始段落。');if(selected.coverMargins&&!/^(?:\s*\d+(?:\.\d+)?\s*\/){3}\s*\d+(?:\.\d+)?\s*$/.test(selected.coverMargins))throw Error('封面邊界請輸入四個以 / 分隔的公分數。');selected.structureProfile=requirements.structureProfile?Object.fromEntries(Object.entries(requirements.structureProfile).filter(([id])=>enabledStructure.has(Number(id)))):undefined;selected.documentFonts=requirements.documentFonts;selected.typography=requirements.typography;
selected.correctTable41=mode==='preview'
  ? !!(thesis.info.hasTable41Marker&&selected.typography&&selected.structureProfile?.[39]?.value==='續下頁／（續）')
  : plan.correctTable41;
if(conf)selected.fromDegree=thesis.kind==='degree';selected.tableCuts=conf?'':$('#table-cuts').value;selected.repairIndexes=!conf&&$('#repair-indexes').checked;lock(true);invalidate();status(mode==='preview'?'正在比對論文與格式要求，整理預計修改清單…':'正在套用已確認的修改…');await new Promise(resolve=>setTimeout(resolve,30));try{const result=conf?await (await import('./conference.js')).formatConference(thesis.bytes,conf,selected,mode==='preview',message=>{currentProgress?.step(3,'計算分頁',message);status(message)}):await formatDocx(thesis.bytes,selected,start,{preview:mode==='preview'});let changes=result.changes;const warnings=[...result.warnings];if(!conf)warnings.push('已選取目錄修復及對應規範時，網站會在下載前分頁並核對目錄。','封面、書名頁、簽章文件、章節順序、摘要頁數與關鍵詞、圖表標號及引用格式需人工核對；本工具不代寫或移動內容。');if(!conf&&/清華/.test(requirements.text))warnings.push('清大規範另要求封面中英並列、封面後一頁空白頁、摘要關鍵詞 5–7 個、圖說在下／表說在上；請對照原文逐項確認。','紙本封底、書背、米黃色封面、裝訂與繳交份數需於印製時處理。');if(mode==='preview'){plan={changes,warnings,correctTable41:selected.correctTable41};
$('#confirm-format').textContent=selected.correctTable41?'確認表 4-1「(績)」改為「(續)」並排版':'確認以上修改，產生 Word';
for(const [selector,items]of [['#planned-changes',changes.length?changes:['選取的設定與原檔一致，無新增修改。']],['#planned-locations',result.locations.length?result.locations:['沒有段落或頁面格式需要修改；欄位更新設定如有變動會列於上方。']],['#planned-warnings',warnings]]){$(selector).replaceChildren(...items.map(t=>{const li=document.createElement('li');li.textContent=t;return li;}));}$('#plan-summary').textContent=`「${thesis.name}」將依「${requirements.name}」調整。請先檢視以下項目，確認後才產生修改檔。`;$('#plan').hidden=false;refreshChecklist('plan');status('已列出預計修改的位置及範圍，尚未套用。');if(innerWidth<1000)$('#plan').scrollIntoView({behavior:'smooth',block:'start'});return{changes,warnings};}const timestamp=new Date().toLocaleString('zh-TW');
let automaticProof=null;
currentProgress?.step(2,'分析文件','正在整理章節、目錄和續表');
if(selected.repairIndexes && [31,32,33].some(id=>selected.structureProfile?.[id]?.value==='目錄與對應頁碼')){
  const {paginateWord}=await import('./browser-pagination.js?v=assets2');
  const before=await inspectDocx(await openDocx(await result.blob.arrayBuffer()),{template:true});
  const onProgress=message=>{
    currentProgress?.step(3,'計算分頁',message);
    status(message);
  };
  const paginated=await paginateWord(result.blob,before.start,onProgress,selected.structureProfile?.[39]?.value==='續下頁／（續）',selected.structureProfile,selected);
  result.blob=paginated.word;automaticProof=paginated.proof;
  if(paginated.changes)changes.push(...paginated.changes);
  if(paginated.fittedCount)changes.push('收回短末頁：'+paginated.fittedCount+' 個正文段落的字距收緊 0.25 點；字級與行距沿用選取的設定。');
}
currentProgress?.step(4,'核對排版','正在比對頁碼、標題與圖表位置');
const inspected=conf?{}:await inspectDocx(await openDocx(await result.blob.arrayBuffer()),{template:true});
const rows=conf?result.rows:assess({...requirements.sourceRules,structureProfile:requirements.structureProfile},inspected.samples||{},rules,enabledStructure);
reportData={conferenceScore:result.conferenceScore,original:thesis.name,source:requirements.name,date:timestamp,start:conf?result.start:start,changes,warnings,rows,schoolNotes:conf?[]:schoolNotes(requirements.text),settings:defs.filter(([key])=>rules[key]?.enabled).map(([key,label])=>({label,...rules[key]}))};
reportData.originalBytes=thesis.bytes;reportData.selection=selected;
reportData.fontSettings={documentFonts:selected.documentFonts,cjk:selected.cjk,latin:selected.latin};
reportData.originalChanges=[...changes];reportData.baseWord=result.blob;reportData.proofProfile=inspected.samples?.structureProfile||{};
$('#audit-pdf').value='';$('#pdf-result').textContent='';drawAudit(rows);
output=null;
const pageSource=conf?null:automaticProof||$('#source-pages').files[0];
if(conf){
  output=result.blob;
  $('#pdf-result').textContent=[...result.conferenceScore.notices,...result.conferenceScore.manual].join('　');
  $('#audit-score').textContent='研討會雙欄 · 辨識 '+result.conferenceScore.recognition+'　自動排版符合 '+result.conferenceScore.automatic;
  $('#audit-items').replaceChildren(...rows.filter(r=>r.expected).map(r=>{const p=document.createElement('p');p.textContent=r.id+' '+r.name+'　'+r.status+'　'+r.where;return p}),...result.conferenceScore.locations.map(t=>{const p=document.createElement('p');p.textContent=t;return p}));
}
if(pageSource){
  try{await applyPageProof(pageSource,reportData,++proofRun,!!automaticProof);}
  catch(err){invalidate();throw err;}
}
if(!pageSource&&!conf){
  try{await verifyFinal(result.blob,reportData,[]);output=result.blob;drawAudit(rows);}
  catch(err){invalidate();throw err;}
}
currentProgress?.step(5,'產生檔案','正在建立 Word 和排版報告書');
changes=reportData.changes;
reportDoc=await createLayoutReport(reportData);
recordCompletion(thesis);report=`論文格式修改說明\n網站作者：${AUTHOR}\n免責聲明：${DISCLAIMER}\n\n論文：${thesis.name}\n格式來源：${requirements.name}\n時間：${timestamp}\n一般段落的字級與行距：第 ${start+1} 個段落起\n\n已修改\n${changes.map(s=>'• '+s).join('\n')||'• 選取的設定與原檔一致，無新增修改。'}\n\n仍需確認\n${warnings.map(s=>'• '+s).join('\n')}\n\n修改位置與逐項檢核\n${result.locations.join('\n')}\n\n套用設定與來源\n${defs.filter(([key])=>rules[key]?.enabled).map(([key,label])=>`• ${label}：${rules[key].value}；${rules[key].evidence}`).join('\n')}`;for(const [selector,items]of [['#changes',changes.length?changes:['選取的設定與原檔一致，無新增修改。']],['#warnings',warnings]]){$(selector).replaceChildren(...items.map(t=>{const li=document.createElement('li');li.textContent=t;return li;}));}$('#result-summary').textContent=conf?$('#audit-score').textContent:`已產生 ${outputNames(thesis.name).thesis}。請依修改紀錄核對封面、目錄、正文與待確認項目。`;$('#result').hidden=false;refreshChecklist('result');status(conf?'已完成研討會雙欄排版與原稿比對。':pageSource?$('#pdf-result').textContent:'Word 與報告已產生；如需依實頁更新目錄，請在核對區加入同版分頁 PDF。');if(innerWidth<1000)$('#result').scrollIntoView({behavior:'smooth',block:'start'});return{changes,warnings};}finally{lock(false);}}
$('#format').addEventListener('click',()=>run('preview').catch(e=>status(e.message,true)));
$('#confirm-format').addEventListener('click',async()=>{
  if(busy)return;
  currentProgress=formatProgress();
  currentProgress.step(1,'套用規範','正在設定頁面、段落和圖表格式');
  try{
    await run('apply');
  }catch(error){
    status(error.message,true);
    $('#status').scrollIntoView({block:'center'});
  }finally{
    currentProgress.close();
    currentProgress=null;
  }
});
$('#back-to-rules').addEventListener('click',()=>{invalidate();$('#rules-panel').scrollIntoView({behavior:'smooth'});status('調整設定後，請重新列出預計修改項目。');});
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
$('#download').addEventListener('click',()=>{if(output)download(output,outputNames(thesis.name).thesis);});function drawAudit(rows){
 const score=()=>{const r=rates(rows);$('#audit-score').textContent='格式辨識率 '+r.recognition+'　自動排版達成率 '+r.automatic+'　含人工確認 '+r.achievement+'（'+r.separate+'）';};score();
 const items=$('#audit-items');items.replaceChildren();
 for(const row of rows.filter(r=>['待人工確認','缺件'].includes(r.status))){
   const label=document.createElement('label'),select=document.createElement('select'),initial=row.status;
   label.append(document.createTextNode(row.id+' '+row.name+'　'+row.where));
   for(const val of [initial,'人工確認符合','人工確認不符',...(row.id===22&&initial!=='缺件'?['缺件']:[])])select.add(new Option(val,val));
   select.id='review-'+row.id;select.addEventListener('change',()=>{row.status=select.value;reportDoc=null;score();});label.append(select);items.append(label);
 }
}
let proofRun=0;
async function verifyFinal(blob,data,updates){
  const diff=await verifyOriginal(data.originalBytes,blob,updates,data.selection.correctTable41);
  const result=await auditDocumentFonts(blob,data.selection,data.rows);
  if(result)data.changes.push('下載檔複核通過 '+result.total+' 段，含章標題 '+(result.roles.chapter||0)+'、節標題 '+(result.roles.section||0)+'、表格文字 '+(result.roles.cell||0)+' 段。');
  data.integrity='原稿文字與數字比對通過。另計目錄頁碼更新 '+diff.changed+' 筆、補列目錄 '+diff.entries+' 筆、合併重複續表欄位 '+diff.merged+' 筆、續頁提示 '+diff.notices+' 處、重複表頭 '+diff.headers+' 列。';
  if(data.selection.correctTable41)data.integrity='除表 4-1 續表標記「績」改為「續」外，其餘'+data.integrity;
  data.changes.unshift(data.integrity);
  const counts=new Map();
  for(const line of data.changes)counts.set(line,(counts.get(line)||0)+1);
  data.changes=Array.from(counts,([line,n])=>n>1?line+'（共 '+n+' 處）':line);
}
async function applyPageProof(file,data,run,measurement=false){
   const {verifyPages}=await import('./page-proof.js');
   const evidence=await verifyPages(file,data.proofProfile,{measurement});
   if(reportData!==data||run!==proofRun)return;
   const {writeVerifiedIndexes}=await import('./verified-indexes.js');
   const fixed=await writeVerifiedIndexes(data.baseWord,evidence,data.rows);
   if(reportData!==data||run!==proofRun)return;
   data.changes=[...data.originalChanges];
   await verifyFinal(fixed.blob,data,fixed.updates);
   if(reportData!==data||run!==proofRun)return;
   data.differences=fixed.differences;
   if(fixed.differences.length)data.changes.push('保留 '+fixed.differences.length+' 筆目錄與正文題名差異，詳見報告（正文不含自動編號）。');
   output=fixed.blob;
   if(fixed.summary.length)data.changes.push('依「'+file.name+'」的實際分頁，在瀏覽器更新 '+fixed.summary.reduce((a,b)=>a+b,0)+' 筆目錄頁碼與內部連結。');
   for(const [key,result] of Object.entries(evidence)){
     const row=data.rows[Number(key)-1];if(row.expected!==({28:'無 PAGE 欄位',38:'圖在前，圖說在後',39:'續下頁／（續）',31:'目錄與對應頁碼',32:'目錄與對應頁碼',33:'目錄與對應頁碼',34:'章首另頁'})[key]||!row.selected)continue;
     row.actual=result.detail;row.where=result.where;row.status=result.pass?'符合':result.failed?'不符':'待人工確認';
   }
   for(const row of data.rows){
     if(data.fontSettings?.documentFonts&&[10,11].includes(row.id))continue;
     const page=evidence.positions?.[row.id];
     if(!page)continue;
     if(!row.baseLocation)row.baseLocation=row.where;
     row.where=page+(page.includes('段）')||row.id===22||[28,31,32,33].includes(row.id)?'':'；'+row.baseLocation);
   }
   reportDoc=null;drawAudit(data.rows);$('#pdf-result').textContent='已核對 '+file.name+'。'+(fixed.summary.length?'已將 '+fixed.summary.reduce((a,b)=>a+b,0)+' 筆目錄頁碼寫入可下載的 Word。':'')+'結果已寫入報告。';
}
$('#source-pages').addEventListener('change',invalidate);
$('#audit-pdf').addEventListener('change',async e=>{
 const data=reportData,file=e.target.files[0],run=++proofRun;if(!file||!data)return;
 const msg=$('#pdf-result');msg.textContent='正在核對實頁並更新 Word…';
 const actions=['#download','#report-docx','#layout-pdf'].map(s=>$(s));
 actions.forEach(b=>b.disabled=true);
 try{await applyPageProof(file,data,run);}
 catch(err){if(data===reportData&&run===proofRun)msg.textContent='未套用這份 PDF：'+err.message;}
 finally{if(run===proofRun)actions.forEach(b=>b.disabled=false);}
});
$('#report-docx').addEventListener('click',async()=>{const data=reportData;if(!data)return;try{const blob=reportDoc||await createLayoutReport(structuredClone(data));if(data===reportData)download(blob,outputNames(data.original).report);}catch(e){status('無法產生排版報告書：'+e.message,true);}});
$('#layout-pdf').addEventListener('click',async e=>{
  const data=reportData,button=e.currentTarget;
  if(!data||button.disabled)return;
  button.disabled=true;
  try{
    const {createLayoutPDF}=await import('./layout-pdf.js');
    const word=reportDoc||await createLayoutReport(structuredClone(data));
    const pdf=await createLayoutPDF(word,msg=>{if(reportData===data)status(msg);});
    if(reportData===data){download(pdf,outputNames(data.original).report.replace(/\.docx$/i,'.pdf'));status('PDF 排版報告書已下載。');}
  }catch(err){if(reportData===data)status('PDF 匯出失敗：'+err.message,true);}
  finally{button.disabled=false;}
});
$('#report').addEventListener('click',()=>{if(report)download(new Blob(['\ufeff'+report],{type:'text/plain;charset=utf-8'}),thesis.name.replace(/\.docx$/i,'')+'_修改說明.txt');});
drawLibrary();drawRules();
if(document.modelContext?.registerTool){const lifecycle=new AbortController();try{Promise.resolve(document.modelContext.registerTool({name:'read_thesis_format_status',description:'讀取目前論文、規範與選取的排版設定；不讀取論文全文。',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:true},execute:input=>{if(!input||Object.keys(input).length)throw Error('不接受參數');return{thesis:thesis?.name??null,requirements:requirements?.name??null,settings:Object.fromEntries(Object.entries(rules).filter(([,r])=>r.enabled).map(([k,r])=>[k,r.value])),downloadReady:!!output};}},{signal:lifecycle.signal})).catch(()=>{});}catch{}window.addEventListener('pagehide',()=>lifecycle.abort(),{once:true});}

export function getAIContext(){return{thesis,requirements,formatted:output};}
export function setAILock(value){lock(value);}
export function applyAIRules(proposals){for(const r of proposals)rules[r.key]={value:r.value,enabled:true,evidence:'AI 擷取；原文：'+r.evidence};invalidate();drawRules();}
