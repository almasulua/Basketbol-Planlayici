/* Uygulama kabuğu (PWA): servis çalışanı kaydı, "Yeni sürüm var — Yenile" çubuğu, telefona yükleme.
   app.html ve index.html tarafından yüklenir; başka dosyaya bağımlı değildir. */
(function(){
'use strict';
const standalone=()=>!!(window.navigator.standalone||matchMedia('(display-mode: standalone)').matches||matchMedia('(display-mode: minimal-ui)').matches);
const ua=navigator.userAgent||'';
// iPadOS 13+ kendini Mac olarak tanıtır; dokunmatik ekranla ayırt edilir
const ios=()=>/iphone|ipad|ipod/i.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1);
let deferred=null,reg=null,reloading=false;
const changed=()=>{try{window.dispatchEvent(new Event('hs-pwa'));}catch(e){}};

window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;changed();});
window.addEventListener('appinstalled',()=>{deferred=null;changed();});

function showUpdateBar(){
  if(document.getElementById('updBar'))return;
  const b=document.createElement('div');
  b.id='updBar';b.setAttribute('role','status');b.setAttribute('aria-live','polite');
  b.style.cssText='position:fixed;left:10px;right:10px;bottom:calc(92px + env(safe-area-inset-bottom));z-index:90;display:flex;gap:10px;align-items:center;justify-content:space-between;max-width:520px;margin:0 auto;padding:10px 12px 10px 16px;border-radius:14px;background:#0b1635;color:#fff;border:1px solid rgba(255,255,255,.3);box-shadow:0 6px 24px rgba(0,0,0,.35);font:600 14px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  const t=document.createElement('span');t.textContent='Yeni sürüm var.';
  const btn=document.createElement('button');
  btn.type='button';btn.id='updBtn';btn.textContent='Yenile';
  btn.style.cssText='min-height:44px;min-width:88px;padding:8px 16px;border-radius:10px;border:0;background:#fff;color:#0b1635;font:inherit;font-weight:700;cursor:pointer';
  btn.onclick=()=>{
    btn.disabled=true;btn.textContent='Yenileniyor…';reloading=true;
    const w=reg&&reg.waiting;
    if(w)w.postMessage({type:'SKIP_WAITING'});
    // çalışan zaten devreye girdiyse (başka sekme yeniledi) ya da cevap gecikirse yine de yenile
    setTimeout(()=>location.reload(),w?3000:0);
  };
  b.appendChild(t);b.appendChild(btn);document.body.appendChild(b);
}

if('serviceWorker'in navigator){
  const hadController=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(reloading){location.reload();return;}
    // başka bir sekme güncellemeyi devreye aldı: bu sekme eski dosyalarla açık, kullanıcıya bırak
    if(hadController)showUpdateBar();
  });
  navigator.serviceWorker.register('/sw.js').then(r=>{
    reg=r;
    const watch=w=>{if(!w)return;w.addEventListener('statechange',()=>{if(w.state==='installed'&&navigator.serviceWorker.controller)showUpdateBar();});};
    if(r.waiting&&navigator.serviceWorker.controller)showUpdateBar();
    watch(r.installing);
    r.addEventListener('updatefound',()=>watch(r.installing));
    // Uygulama günlerce açık kalabilir: öne geldiğinde (en çok saatte bir) yeni sürüm var mı diye bak
    let last=Date.now();
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden||Date.now()-last<3600e3)return;
      last=Date.now();r.update().catch(()=>{});
    });
  }).catch(()=>{});
}

window.HSPWA={
  standalone,ios,
  canInstall:()=>!!deferred,
  async install(){
    if(!deferred)return false;
    const d=deferred;deferred=null;
    d.prompt();
    let ok=false;
    try{ok=(await d.userChoice).outcome==='accepted';}catch(e){}
    changed();return ok;
  }
};
})();
