const prefix='profchwu_thesis_studio_v1_';
const service='https://countapi.mileshilliard.com/api/v1/';
const canonical=s=>s.normalize('NFKC').replace(/\s+/g,'').replace(/台/g,'臺');
const validSchool=s=>s==='未辨識學校'||/^[\p{Script=Han}]{2,18}(大學|學院)$/u.test(s);
function schoolOf(paragraphs){
  for(const {text} of paragraphs.slice(0,12)){
    const school=canonical(text);
    if(validSchool(school))return school;
  }
  return '未辨識學校';
}
function schoolHex(name){
  return Array.from(new TextEncoder().encode(name),b=>b.toString(16).padStart(2,'0')).join('');
}
function schoolKey(name){return 'school_'+schoolHex(name);}
async function integer(operation,key,value){
  const fullKey=prefix+key;
  const url=new URL(service+operation+'/'+fullKey);
  url.searchParams.set('t',Date.now());
  if(value!==undefined)url.searchParams.set('value',value);
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(9000)});
  if(operation==='get'&&response.status===404)return '0';
  if(!response.ok)throw Error('計數服務暫時無法連線');
  // School names are UTF-8 packed into a decimal integer. Keep the original
  // digits when reading the API's JSON number to avoid floating-point rounding.
  const raw=await response.text();
  const digits=raw.match(/"value"\s*:\s*"?(\d+)"?\s*[,}]/)?.[1];
  if(JSON.parse(raw).key!==fullKey||!digits||digits.length>260)throw Error('計數服務回傳無效');
  return digits;
}
async function count(operation,key){
  const n=Number(await integer(operation,key));
  if(!Number.isSafeInteger(n))throw Error('計數超出範圍');
  return n;
}
async function readSchool(slot){
  const value=await integer('get','directory_slot_'+slot);
  if(value==='0')return null;
  const hex=BigInt(value).toString(16);
  if(hex.length%2)throw Error('學校索引內容異常');
  const school=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(hex.match(/../g),b=>parseInt(b,16)));
  if(!validSchool(school))throw Error('學校索引內容異常');
  return school;
}
async function registerSchool(school){
  const hex=schoolHex(school),marker='directory_school_'+hex;
  if(await count('get',marker))return;
  // Atomic slot allocation lets two previously unseen schools arrive together.
  // Simultaneous registrations of one school are coalesced when listing.
  const slot=await count('hit','directory_size');
  await integer('set','directory_slot_'+slot,BigInt('0x'+hex).toString());
  await integer('set',marker,String(slot));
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
let pending=Promise.resolve(),syncError=false;
export function recordCompletion(thesis){
  const school=schoolOf(thesis.info.paragraphs);
  const task=async()=>{
    await registerSchool(school);
    if(!await claim(thesis.bytes,school))return;
    const results=await Promise.allSettled([count('hit','total'),count('hit',schoolKey(school))]);
    if(results.some(r=>r.status==='rejected'))syncError=true;
  };
  pending=pending.then(task).catch(()=>{syncError=true;});
}
const dialog=document.querySelector('#service-dashboard');
const $=s=>dialog.querySelector(s);
let revision=0;
async function refresh(){
  const run=++revision;
  $('#dash-total').textContent='…';$('#dash-schools').replaceChildren();$('#dash-state').textContent='讀取全站統計中…';
  await pending;
  const names=new Set();
  let incomplete=false,sum=0;
  try{
    const [total,size]=await Promise.all([count('get','total'),count('get','directory_size')]);
    if(run!==revision)return;
    $('#dash-total').textContent=total.toLocaleString();
    const active=[];
    for(let i=1;i<=size;i++){
      if(run!==revision)return;
      try{
        const school=await readSchool(i);
        if(!school||names.has(school))continue;
        names.add(school);
        const n=await count('get',schoolKey(school));
        if(n>0){active.push({school,n});sum+=n;}
      }catch{incomplete=true;}
      // Keep large directories within the provider's read rate limit.
      if(i<size)await new Promise(resolve=>setTimeout(resolve,220));
    }
    if(run!==revision)return;
    active.sort((a,b)=>b.n-a.n||a.school.localeCompare(b.school,'zh-Hant'));
    for(const {school,n} of active){
      const li=document.createElement('li'),name=document.createElement('span'),value=document.createElement('b');
      name.textContent=school;value.textContent=n.toLocaleString()+' 篇';li.append(name,value);$('#dash-schools').append(li);
    }
    $('#dash-state').textContent=incomplete||syncError||sum!==total?'部分統計尚未同步，請稍後重新整理。':!active.length?'目前尚無完成排版的紀錄。':'';
  }catch{if(run===revision){$('#dash-total').textContent='暫無資料';$('#dash-state').textContent='全站統計讀取失敗，請重新整理。';}}
}
document.querySelector('#open-dashboard').addEventListener('click',()=>{dialog.showModal();refresh();});
dialog.addEventListener('close',()=>{revision++;});
$('#dash-close').addEventListener('click',()=>dialog.close());
$('#dash-refresh').addEventListener('click',refresh);
