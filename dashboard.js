const prefix='profchwu_thesis_studio_v1_';
const service='https://countapi.mileshilliard.com/api/v1/';
const defaults=['國立金門大學','國立清華大學','未辨識學校'];
const canonical=s=>s.normalize('NFKC').replace(/\s+/g,'').replace(/台/g,'臺');
function schoolOf(paragraphs){
  for(const {text} of paragraphs.slice(0,12)){
    const school=canonical(text);
    if(/^[\p{Script=Han}]{2,18}(大學|學院)$/u.test(school))return school;
  }
  return '未辨識學校';
}
function schoolKey(name){
  return 'school_'+Array.from(new TextEncoder().encode(canonical(name)),b=>b.toString(16).padStart(2,'0')).join('');
}
async function count(operation,key){
  const fullKey=prefix+key;
  const response=await fetch(service+operation+'/'+fullKey+'?t='+Date.now(),{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(9000)});
  if(operation==='get'&&response.status===404)return 0;
  if(!response.ok)throw Error('計數服務暫時無法連線');
  const data=await response.json();
  if(data.key!==fullKey||data.value==null||!Number.isSafeInteger(Number(data.value))||Number(data.value)<0)throw Error('計數服務回傳無效');
  return Number(data.value);
}
let database;
function openDB(){
  if(!database)database=new Promise((resolve,reject)=>{
    const req=indexedDB.open('thesis-studio-dashboard',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('files');
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
  return database;
}
async function claim(bytes,school){
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const db=await openDB();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('files','readwrite'),store=tx.objectStore('files'),lookup=store.get(hash);
    let fresh=false;
    lookup.onsuccess=()=>{if(lookup.result===undefined){store.add(school,hash);fresh=true;}};
    tx.oncomplete=()=>resolve(fresh);tx.onabort=()=>reject(tx.error);
  });
}
async function knownSchools(){
  const db=await openDB();
  return new Promise((resolve,reject)=>{
    const req=db.transaction('files').objectStore('files').getAll();
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
let pending=Promise.resolve(),syncError=false;
export function recordCompletion(thesis){
  const school=schoolOf(thesis.info.paragraphs);
  const task=async()=>{
    if(!await claim(thesis.bytes,school))return;
    const results=await Promise.allSettled([count('hit','total'),count('hit',schoolKey(school))]);
    if(results.some(r=>r.status==='rejected'))syncError=true;
  };
  pending=pending.then(task).catch(()=>{syncError=true;});
}
const dialog=document.querySelector('#service-dashboard');
const $=s=>dialog.querySelector(s);
let revision=0;
const requested=new Set(defaults);
async function refresh(){
  const run=++revision;
  $('#dash-total').textContent='…';$('#dash-schools').replaceChildren();$('#dash-state').textContent='讀取全站統計中…';
  await pending;
  for(const s of await knownSchools().catch(()=>[]))requested.add(s);
  const names=[...requested];
  const [total,...results]=await Promise.allSettled([count('get','total'),...names.map(n=>count('get',schoolKey(n)))]);
  if(run!==revision)return;
  $('#dash-total').textContent=total.status==='fulfilled'?total.value.toLocaleString():'暫無資料';
  const values=names.map((s,i)=>({school:s,n:results[i].status==='fulfilled'?results[i].value:null})).sort((a,b)=>(b.n??-1)-(a.n??-1));
  for(const {school,n} of values){
    const li=document.createElement('li'),name=document.createElement('span'),value=document.createElement('b');
    name.textContent=school;value.textContent=n===null?'讀取失敗':n.toLocaleString()+' 篇';li.append(name,value);$('#dash-schools').append(li);
  }
  $('#dash-state').textContent=syncError?'部分排版紀錄未確認送達，全站數字可能偏低。':[total,...results].some(x=>x.status==='rejected')?'部分資料讀取失敗，請重新整理。':'';
}
document.querySelector('#open-dashboard').addEventListener('click',()=>{dialog.showModal();refresh();});
$('#dash-close').addEventListener('click',()=>dialog.close());
$('#dash-refresh').addEventListener('click',refresh);
$('#dash-find').addEventListener('submit',e=>{
  e.preventDefault();const input=$('#dash-name'),school=canonical(input.value);
  if(!/^[\p{Script=Han}]{2,18}(大學|學院)$/u.test(school)){input.setCustomValidity('請輸入完整中文校名，例如國立臺灣大學');input.reportValidity();return;}
  requested.add(school);input.value='';refresh();
});
$('#dash-name').addEventListener('input',()=>$('#dash-name').setCustomValidity(''));
