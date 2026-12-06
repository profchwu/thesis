if('serviceWorker' in navigator){
  navigator.serviceWorker.register(new URL('./pagination-worker.js',document.currentScript.src)).then(async()=>{
    await navigator.serviceWorker.ready;
    if(crossOriginIsolated)return;
    const reload=()=>{
      if(sessionStorage.getItem('pagination-isolation-attempt')!==location.href){
        sessionStorage.setItem('pagination-isolation-attempt',location.href);
        location.reload();
      }
    };
    if(navigator.serviceWorker.controller)reload();
    else navigator.serviceWorker.addEventListener('controllerchange',reload,{once:true});
  }).catch(()=>{});
  if(crossOriginIsolated)sessionStorage.removeItem('pagination-isolation-attempt');
}
