/* Basketbol Planlayıcı — kadro: puan hesabı, otomatik kadro, fotoğraf/logo, sürükle-bırak
   Derleme adımı yok: dosyalar app.html içinde sırayla <script> ile yüklenir ve aynı genel (global) kapsamı paylaşır.
   Sıra: core → lineup → view-saha → view-stats → view-admin → main. Çizim: pitch.js (HSP), istatistik: stats.js (HSS). */
'use strict';
/* ================= Puanlar ================= */
function histArr(pid,beforeId,ws){
  ws=ws||weeksSorted();
  let upto=ws.length;
  if(beforeId){const ix=ws.findIndex(w=>w.id===beforeId);if(ix>=0)upto=ix;}
  const a=[];
  for(let i=0;i<upto;i++){const r=ws[i].ratings[pid];if(typeof r==='number')a.push(r);}
  return a;
}
function statsFromArr(arr){
  const n=arr.length;
  if(!n)return {n:0,avg:null,last:null,weighted:null};
  const S=state.settings;
  const avg=arr.reduce((a,b)=>a+b,0)/n;
  const l=arr.slice(-Math.max(1,S.lastN));
  const last=l.reduce((a,b)=>a+b,0)/l.length;
  let ws=0,wv=0;
  for(let i=0;i<n;i++){const w=Math.pow(S.decay,i);ws+=w;wv+=w*arr[n-1-i];}
  return {n,avg,last,weighted:wv/ws};
}
// Verilen oyuncular için "kadro kurma puanı" (seçili haftadan ÖNCEKİ haftalara göre)
function computeScores(ids,beforeId){
  const ws=weeksSorted(),m=state.settings.ratingMode;
  const key=m==='avg'?'avg':(m==='last'?'last':'weighted');
  const all=state.players.map(p=>({id:p.id,st:statsFromArr(histArr(p.id,beforeId,ws))}));
  const rated=all.filter(x=>x.st.n>0);
  const fb=rated.length?rated.reduce((s,x)=>s+x.st[key],0)/rated.length:state.settings.fallback;
  const out={};
  for(const id of ids){
    const x=all.find(y=>y.id===id),p=pl(id);
    if(x&&x.st.n>0)out[id]={v:x.st[key],n:x.st.n,est:false};
    else{
      const b=p&&p.base!=null&&p.base!==''&&!isNaN(+p.base)?+p.base:fb;
      out[id]={v:b,n:0,est:true};
    }
  }
  return out;
}
const hasPos=(id,r)=>((pl(id)||{}).pos||[]).includes(r);

/* ================= Otomatik kadro ================= */
function teamCounts(m,sA,sB){
  let nA=Math.round(m*sA/(sA+sB));nA=Math.min(nA,sA);
  let nB=m-nA;
  if(nB>sB){nB=sB;nA=m-nB;}
  return [nA,nB];
}
function splitTeams(ids,nA,nB,sc){
  const avg=a=>a.length?a.reduce((s,id)=>s+sc[id].v,0)/a.length:0;
  const obj=(A,B)=>{
    let o=Math.abs(avg(A)-avg(B));
    for(const r of 'GFC'){
      const a=A.filter(id=>hasPos(id,r)).length,b=B.filter(id=>hasPos(id,r)).length;
      o+=Math.abs(a-b)*0.06;
    }
    return o;
  };
  const res=[];
  for(let rep=0;rep<40;rep++){
    const s=shuffle(ids);let A=s.slice(0,nA),B=s.slice(nA);
    let best=obj(A,B),imp=true;
    while(imp){
      imp=false;
      for(let i=0;i<A.length;i++)for(let j=0;j<B.length;j++){
        const x=A[i];A[i]=B[j];B[j]=x;
        const o=obj(A,B);
        if(o<best-1e-9){best=o;imp=true;}else{B[j]=A[i];A[i]=x;}
      }
    }
    res.push({A:A.slice(),B:B.slice(),o:best});
  }
  const min=Math.min(...res.map(r=>r.o));
  const good=res.filter(r=>r.o<=min+0.05);
  const pick=good[Math.floor(Math.random()*good.length)];
  return [pick.A,pick.B];
}
function assignToSlots(ids,lay,sc){
  const res=new Array(lay.length).fill(null);
  const left=ids.slice().sort((a,b)=>sc[b].v-sc[a].v);
  const take=k=>left.splice(k,1)[0];
  // 1) Tercih edilen pozisyona göre
  for(const role of ['C','G','F']){
    lay.forEach((s,i)=>{
      if(s.role!==role||res[i]!=null)return;
      const k=left.findIndex(id=>hasPos(id,role));
      if(k>=0)res[i]=take(k);
    });
  }
  // 2) Kalan boşlukları önce "tercihsiz" oyunculardan, sonra herkesten doldur
  lay.forEach((s,i)=>{
    if(res[i]!=null||!left.length)return;
    let k=left.findIndex(id=>!((pl(id)||{}).pos||[]).length);
    if(k<0)k=0;
    res[i]=take(k);
  });
  return res;
}
function autoBuild(kind){
  const w=cur();
  const ids=w.attendees.filter(id=>pl(id));
  if(!ids.length){toast('Önce bu hafta gelen oyuncuları seçin');return;}
  const scores=computeScores(ids,w.id);
  const nT=w.cfg.teams,sizes=w.cfg.sizes.slice(0,nT),cap=sizes.reduce((a,b)=>a+b,0);
  let sel=ids.slice();
  if(sel.length>cap){
    let mode=state.settings.benchMode;
    if(mode==='auto')mode=nT===1?'best':'random';
    if(mode==='best')sel.sort((a,b)=>scores[b].v-scores[a].v);else sel=shuffle(sel);
    sel=sel.slice(0,cap);
  }
  const flat={};sel.forEach(id=>flat[id]={v:0,n:0});
  const use=kind==='random'?flat:scores;
  let groups;
  if(nT===1){groups=[sel];}
  else{
    const [nA,nB]=teamCounts(sel.length,sizes[0],sizes[1]);
    if(kind==='random'){const s=shuffle(sel);groups=[s.slice(0,nA),s.slice(nA)];}
    else groups=splitTeams(sel,nA,nB,scores);
  }
  for(let t=0;t<nT;t++){
    w.slots[tk(t)]=assignToSlots(groups[t],wLayout(w,t),use);
    w.custom[tk(t)]={};
  }
  save();render();
  const avg=g=>g.length?g.reduce((s,id)=>s+scores[id].v,0)/g.length:0;
  if(nT===2)toast('Kadro kuruldu · '+state.settings.teams[0].name+' '+r1(avg(groups[0]))+' / '+state.settings.teams[1].name+' '+r1(avg(groups[1])));
  else toast('Kadro kuruldu · ortalama '+r1(avg(groups[0])));
}
function assignPlayer(t,i,pid){
  const w=cur();
  if(pid){
    for(let tt=0;tt<2;tt++){
      const ix=w.slots[tk(tt)].indexOf(pid);
      if(ix>=0){w.slots[tk(tt)][ix]=w.slots[tk(t)][i]||null;}
    }
  }
  w.slots[tk(t)][i]=pid||null;
  save();
}

/* ================= Fotoğraf / logo yükleme ================= */
function loadImg(file){
  return new Promise((res,rej)=>{
    const u=URL.createObjectURL(file),im=new Image();
    im.onload=()=>res({im,u});
    im.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('okunamadı'));};
    im.src=u;
  });
}
async function setLogo(file,t){
  try{
    const {im,u}=await loadImg(file);
    const iw=im.naturalWidth||256,ih=im.naturalHeight||256;
    let max=256,url='';
    for(let i=0;i<4;i++){
      const k=Math.min(1,max/Math.max(iw,ih));
      const cv=document.createElement('canvas');cv.width=Math.max(1,Math.round(iw*k));cv.height=Math.max(1,Math.round(ih*k));
      cv.getContext('2d').drawImage(im,0,0,cv.width,cv.height);
      url=cv.toDataURL('image/png');
      if(url.length<=190000)break;
      max=Math.round(max*0.7);
    }
    URL.revokeObjectURL(u);
    if(url.length>190000){toast('Logo çok büyük, daha sade bir görsel deneyin.');return;}
    state.settings.teams[t].logo=url;
    save();render();toast('Logo eklendi');
  }catch(e){toast('Görsel okunamadı. JPG, PNG veya SVG deneyin.');}
}
function closeCrop(){const m=$('#crop');m.hidden=true;m.innerHTML='';}
async function uploadPhoto(p,dataUrl){
  await flush();
  const r=await api('PUT','/api/players/'+p.id+'/photo',{data:dataUrl});
  if(r.status===200){p.photo=dataUrl;render();toast(p.name+' için fotoğraf eklendi');}
  else toast('Fotoğraf yüklenemedi: '+errMsg(r));
}
function openCrop(file,pid){
  const p=pl(pid);if(!p)return;
  loadImg(file).then(({im,u})=>{
    const iw=im.naturalWidth,ih=im.naturalHeight,S=300,m=$('#crop');
    m.innerHTML='<div class="mbox"><h3>Fotoğrafı yerleştir — '+esc(p.name)+'</h3><canvas id="cropCv" width="300" height="300"></canvas>'
      +'<label class="lbl">Yakınlaştır</label><input type="range" id="cropZoom" min="1" max="4" step="0.01" value="1" style="width:100%">'
      +'<div class="hint">Fotoğrafı sürükleyerek yüzü ortala. Altıgenin içi kartta görünecek alandır.</div>'
      +'<div class="row2"><button class="btn pri" id="cropOk">Kaydet</button><button class="btn" id="cropNo">İptal</button></div></div>';
    m.hidden=false;
    const cv=$('#cropCv'),ctx=cv.getContext('2d'),zs=$('#cropZoom');
    const bs=Math.max(S/iw,S/ih);let zoom=1,x=0,y=0;
    const dims=()=>[iw*bs*zoom,ih*bs*zoom];
    const fix=()=>{const [dw,dh]=dims();x=clamp(x,S-dw,0);y=clamp(y,S-dh,0);};
    const hex=()=>{ctx.moveTo(150,0);ctx.lineTo(280,75);ctx.lineTo(280,225);ctx.lineTo(150,300);ctx.lineTo(20,225);ctx.lineTo(20,75);ctx.closePath();};
    const draw=()=>{
      ctx.fillStyle='#12224f';ctx.fillRect(0,0,S,S);
      const [dw,dh]=dims();ctx.drawImage(im,x,y,dw,dh);
      ctx.fillStyle='rgba(0,0,0,.55)';ctx.beginPath();ctx.rect(0,0,S,S);hex();ctx.fill('evenodd');
      ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.beginPath();hex();ctx.stroke();
    };
    {const [dw,dh]=dims();x=(S-dw)/2;y=(S-dh)*0.2;fix();}
    draw();
    let d=null;
    cv.onpointerdown=e=>{d={px:e.clientX,py:e.clientY,x0:x,y0:y};cv.setPointerCapture(e.pointerId);};
    cv.onpointermove=e=>{if(!d)return;x=d.x0+(e.clientX-d.px);y=d.y0+(e.clientY-d.py);fix();draw();};
    cv.onpointerup=cv.onpointercancel=()=>{d=null;};
    zs.oninput=()=>{
      const [dw0,dh0]=dims(),cx=(S/2-x)/dw0,cy=(S/2-y)/dh0;
      zoom=+zs.value;const [dw,dh]=dims();x=S/2-cx*dw;y=S/2-cy*dh;fix();draw();
    };
    cv.addEventListener('wheel',e=>{e.preventDefault();zs.value=clamp(+zs.value-e.deltaY*0.002,1,4);zs.oninput();},{passive:false});
    $('#cropNo').onclick=()=>{URL.revokeObjectURL(u);closeCrop();};
    $('#cropOk').onclick=()=>{
      const o=document.createElement('canvas');o.width=o.height=256;
      const c=o.getContext('2d');c.fillStyle='#12224f';c.fillRect(0,0,256,256);
      const f=256/S,[dw,dh]=dims();c.drawImage(im,x*f,y*f,dw*f,dh*f);
      const data=o.toDataURL('image/jpeg',0.85);
      URL.revokeObjectURL(u);closeCrop();uploadPhoto(p,data);
    };
  }).catch(()=>toast('Görsel okunamadı. JPG veya PNG deneyin (iPhone HEIC desteklenmez).'));
}

/* ================= Sürükle-bırak & açılır pencere ================= */
let drag=null;
function svgPoint(svg,e){const pt=svg.createSVGPoint();pt.x=e.clientX;pt.y=e.clientY;return pt.matrixTransform(svg.getScreenCTM().inverse());}
document.addEventListener('pointerdown',e=>{
  const tok=e.target.closest&&e.target.closest('.tok');
  if(!tok||e.button>0)return;
  const t=+tok.dataset.t,i=+tok.dataset.i,p=posOf(cur(),t,i);
  drag={tok,svg:tok.ownerSVGElement,t,i,sx:e.clientX,sy:e.clientY,moved:false,x:p.x,y:p.y,id:e.pointerId};
  try{tok.setPointerCapture(e.pointerId);}catch(_){}
  e.preventDefault();
});
document.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  if(!drag.moved&&Math.hypot(e.clientX-drag.sx,e.clientY-drag.sy)<5)return;
  drag.moved=true;closePop();
  const p=svgPoint(drag.svg,e);
  drag.x=clamp((p.x-PX)/PW,0.02,0.98);drag.y=clamp((p.y-PY)/PH,0.04,0.96);
  const [sx,sy]=pxy(drag.x,drag.y);
  drag.tok.setAttribute('transform','translate('+sx+' '+sy+') scale('+(drag.tok.dataset.k||1)+')');
});
function endDrag(e,cancel){
  if(!drag||e.pointerId!==drag.id)return;
  const d=drag;drag=null;
  if(cancel)return;
  if(d.moved){cur().custom[tk(d.t)][d.i]={x:d.x,y:d.y};save();}
  else openPop(d.t,d.i,d.tok);
}
document.addEventListener('pointerup',e=>endDrag(e,false));
document.addEventListener('pointercancel',e=>endDrag(e,true));

function closePop(){const p=$('#pop');p.hidden=true;p.innerHTML='';}
function locMap(w){
  const m={};
  for(let t=0;t<w.cfg.teams;t++)w.slots[tk(t)].forEach((id,i)=>{if(id)m[id]={t,i};});
  return m;
}
function openPop(t,i,anchor){
  const w=cur(),sl=wLayout(w,t)[i],pop=$('#pop');
  const scores=computeScores(w.attendees,w.id),loc=locMap(w);
  const cands=w.attendees.map(pl).filter(Boolean).sort(byName);
  const here=w.slots[tk(t)][i];
  let h='<div class="pop-h">'+esc(state.settings.teams[t].name)+' · '+ROLE_NAMES[sl.role]+'</div><div class="pop-l">';
  if(!cands.length)h+='<div class="hint" style="padding:8px">Bu hafta gelen oyuncu yok.</div>';
  cands.forEach(p=>{
    const l=loc[p.id];
    const tag=p.id===here?'✓ burada':(l?(w.cfg.teams===2?state.settings.teams[l.t].name+' · ':'')+ROLE_NAMES[wLayout(w,l.t)[l.i].role]:'yedek');
    h+='<button data-act="popPick" data-id="'+p.id+'"><span>'+esc(p.name)+' <small>'+r1(scores[p.id].v)+'</small></span><small>'+esc(tag)+'</small></button>';
  });
  h+='</div><div class="pop-f"><button class="btn sm" data-act="popClear">Boşalt</button><button class="btn sm" data-act="popReset">Konumu sıfırla</button><button class="btn sm" data-act="popClose">Kapat</button></div>';
  pop.innerHTML=h;pop.dataset.t=t;pop.dataset.i=i;pop.hidden=false;
  const r=anchor.getBoundingClientRect(),pw=250,ph=pop.offsetHeight;
  let left=r.right+10;if(left+pw>innerWidth-8)left=Math.max(8,r.left-pw-10);
  pop.style.left=left+'px';pop.style.top=clamp(r.top-20,8,Math.max(8,innerHeight-ph-8))+'px';
}
