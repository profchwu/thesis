// Keep only versioned, public rendering assets in this cache.
const cacheName='thesis-pagination-assets-v1';
// The main converter and each pthread request the same runtime. Share a
// single buffered fetch during startup, without persisting versioned JS.
let startupScript;
async function runtimeScript(req){
  if(!startupScript){
    const pending=fetch(req).then(async res=>{
      if(!res.ok)throw Error('分頁程式載入失敗 HTTP '+res.status);
      const headers=new Headers(res.headers);
      headers.delete('Content-Encoding');
      headers.delete('Content-Length');
      headers.set('Cross-Origin-Opener-Policy','same-origin');
      headers.set('Cross-Origin-Embedder-Policy','require-corp');
      return {body:await res.arrayBuffer(),headers};
    });
    startupScript=pending;
    const release=()=>{if(startupScript===pending)startupScript=null;};
    pending.then(()=>setTimeout(release,30000),release);
  }
  const {body,headers}=await startupScript;
  return new Response(body,{headers});
}
async function asset(url){
  let cache;
  try{
    cache=await caches.open(cacheName);
    const hit=await cache.match(url);
    if(hit)return hit;
  }catch{/* Private browsing may disable persistent storage. */}
  const response=await fetch(url);
  if(cache&&response.ok){
    try{await cache.put(url,response.clone());}catch{/* Continue with the network response. */}
  }
  return response;
}
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const req=event.request,u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==self.location.origin)return;
  const runtime=new URL('vendor/pagination/',self.registration.scope);
  if(u.href===runtime.href+'soffice.js'&&!req.headers.has('Range')){
    event.respondWith(runtimeScript(req));
    return;
  }
  if([runtime.pathname+'soffice.wasm',runtime.pathname+'soffice.data'].includes(u.pathname)){
    event.respondWith((async()=>{
      const compressed=await asset(u.href+'.gz');
      if(!compressed.ok)return new Response('分頁引擎下載失敗',{status:502});
      return new Response(compressed.body.pipeThrough(new DecompressionStream('gzip')),{headers:{
        'Content-Type':u.pathname.endsWith('.wasm')?'application/wasm':'application/octet-stream',
        'Cross-Origin-Resource-Policy':'same-origin'
      }});
    })());
    return;
  }
  if(req.mode==='navigate'||req.destination==='worker'||req.destination==='sharedworker'){
    event.respondWith((async()=>{
      const res=await fetch(req),headers=new Headers(res.headers);
      headers.set('Cross-Origin-Opener-Policy','same-origin');
      headers.set('Cross-Origin-Embedder-Policy','require-corp');
      return new Response(res.body,{status:res.status,statusText:res.statusText,headers});
    })());
  }
});
