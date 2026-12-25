// Keep only versioned, public rendering assets in this cache.
const cacheName='thesis-pagination-assets-v1';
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
  if([runtime.pathname+'NotoSerifTC.ttf',runtime.pathname+'Tinos-Regular.ttf'].includes(u.pathname)){
    event.respondWith(asset(u.href));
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
