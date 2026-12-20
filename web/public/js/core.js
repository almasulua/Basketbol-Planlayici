/* Basketbol Planlayıcı — çekirdek: yardımcılar, durum, sunucu eşitleme, giriş
   Derleme adımı yok: dosyalar app.html içinde sırayla <script> ile yüklenir ve aynı genel (global) kapsamı paylaşır.
   Sıra: core → lineup → view-saha → view-stats → view-admin → main. Çizim: pitch.js (HSP), istatistik: stats.js (HSS). */
'use strict';
const {ROLE_NAMES,PATTERNS,PRESETS,FORMATIONS,SIZES,TK,wLayout,posOf,jerseyIcon,PX,PY,PW,PH,pxy,esc,clamp,fmtDate,r1}=HSP;
/* ================= Yardımcılar ================= */
const $=(s,r=document)=>r.querySelector(s);
const $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
// Kimlikler tahmin edilemez olmalı (fotoğraf adresi /api/photo/<kimlik> herkese açık): Math.random yerine crypto
const uid=()=>{const a=crypto.getRandomValues(new Uint8Array(9));let s='';for(const b of a)s+='abcdefghijklmnopqrstuvwxyz0123456789'[b%36];return s+Date.now().toString(36).slice(-3);};
const pad=n=>String(n).padStart(2,'0');
const toISO=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const addDays=(iso,n)=>{const [y,m,d]=iso.split('-').map(Number);return toISO(new Date(y,m-1,d+n));};
const fmtShort=iso=>{const [,m,d]=iso.split('-');return d+'.'+m;};
const byName=(a,b)=>a.name.localeCompare(b.name,'tr');
function shuffle(a){a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('on'),2800);}
const lsGet=k=>{try{return localStorage.getItem(k);}catch(e){return null;}};
const lsSet=(k,v)=>{try{localStorage.setItem(k,v);}catch(e){}};

/* ================= Durum ================= */
const PREF_KEY='hs_prefs_v1';
const SKEYS=['teams','title','publicStyle','lastN','decay','fallback','allowSelfRating','match'];
let state=null;
const ui={rkey:'points',rdir:-1,profile:null,season:'all',tab:'saha',sort:{key:'avg',dir:-1},open:{},rate:{},users:null,newPass:null};
const API={rev:0,busy:false,dirty:false,t:null,status:'ok',srv:{players:{},weeks:{},settings:''},retry:null};

const isAdmin=()=>!!(state&&state.me&&state.me.role==='admin');
const dis=()=>isAdmin()?'':' disabled';
const personName=id=>{const p=((state&&state.people)||[]).find(x=>x.id===id);return p?p.display_name:'bir üye';};
const pl=id=>state.players.find(p=>p.id===id);
const cur=()=>state.weeks.find(w=>w.id===state.cur)||state.weeks[0];
const weeksSorted=()=>state.weeks.slice().sort((a,b)=>a.date.localeCompare(b.date)||a.created-b.created);
const tk=t=>TK[t];

function loadPrefs(){try{return JSON.parse(lsGet(PREF_KEY))||{};}catch(e){return {};}}
function savePrefs(){
  const S=state.settings;
  lsSet(PREF_KEY,JSON.stringify({show:S.show,ratingMode:S.ratingMode,benchMode:S.benchMode,cur:state.cur}));
}
// Varsayılan hafta tarihi: sıradaki maç günü; yoksa İstanbul'a göre bugün (cihazın saat dilimine göre değil)
const defaultDate=()=>((state&&state.settings&&state.settings.match&&HSP.nextMatch(state.settings.match))||{}).iso||HSS.today();
function newWeekObj(date,from){
  const cfg=from?JSON.parse(JSON.stringify(from.cfg)):{teams:2,sizes:[5,5],formations:['2-2-1','2-2-1']};
  return {id:uid(),date,created:Date.now(),attendees:from?from.attendees.slice():[],ratings:{},cfg,slots:{A:[],B:[]},custom:{A:{},B:{}},score:{a:'',b:''},note:'',dscore:{a:'',b:''},dnote:'',
    _m:{rst:'open',stats:{},motm:null,poll:{status:'off',voters:0,mine:null,counts:null},status:'editing',rev:null,by:null,at:null,note:null,published:null,pubAt:null,rstatus:'none',official:{}}};
}
function weekFromServer(v,idx){
  const d=v.draft||{};
  const w={id:v.id,date:v.date,created:idx,attendees:d.attendees||[],cfg:d.cfg,slots:d.slots,custom:d.custom,dscore:d.score||{a:'',b:''},dnote:d.note||'',score:{a:(v.result||{}).a||'',b:(v.result||{}).b||''},note:(v.result||{}).note||'',ratings:{},
    _m:{status:v.status,rev:v.draft_rev,by:v.submitted_by,at:v.submitted_at,note:v.review_note,published:v.published,pubAt:v.published_at,rstatus:v.rating_status,official:v.official||{},rst:v.result_status||'open',stats:v.stats||{},motm:v.motm||null,poll:v.poll||{status:'off',voters:0,mine:null,counts:null}}};
  for(const [pid,o] of Object.entries(v.official||{}))w.ratings[pid]=o.value;
  return w;
}
const draftOf=w=>({cfg:w.cfg,attendees:w.attendees,slots:w.slots,custom:w.custom,score:w.dscore||{a:'',b:''},note:w.dnote||''});
const wsnap=w=>JSON.stringify({date:w.date,d:draftOf(w)});
const pbody=p=>({name:p.name,num:p.num==null?null:p.num,pos:p.pos||[],base:p.base==null?null:p.base,active:p.active!==false,nick:p.nick||'',foot:p.foot||'',height:p.height||null,bio:p.bio||'',guest:!!p.guest});
const psnap=p=>JSON.stringify(pbody(p));
const serverSettings=()=>{const o={};SKEYS.forEach(k=>o[k]=state.settings[k]);return o;};

function adopt(sj){
  const pref=loadPrefs();
  const keepCur=state?state.cur:pref.cur;
  const S=Object.assign({},sj.group.settings);
  S.show=Object.assign({names:true,nums:true,ratings:false,style:'jersey'},pref.show||{});
  S.ratingMode=pref.ratingMode||'weighted';S.benchMode=pref.benchMode||'auto';
  state={me:sj.me,groupName:sj.group.name,people:sj.people,claims:sj.claims||[],rsvp:sj.rsvp||{},rsvpMeta:sj.rsvp_meta||{},settings:S,players:sj.players.map(p=>({id:p.id,name:p.name,num:p.num,pos:p.pos||[],base:p.base,active:p.active!==false,nick:p.nick||'',foot:p.foot||'',height:p.height||null,bio:p.bio||'',guest:!!p.guest,photo:p.photo})),weeks:[],cur:null};
  state.weeks=sj.weeks.map((v,i)=>weekFromServer(v,i));
  if(!state.weeks.length)state.weeks=[newWeekObj(defaultDate())];
  normalizeAll();
  state.cur=state.weeks.some(w=>w.id===keepCur)?keepCur:weeksSorted().pop().id;
  API.rev=sj.rev;
  API.srv={players:{},weeks:{},settings:JSON.stringify(serverSettings())};
  state.players.forEach(p=>API.srv.players[p.id]=psnap(p));
  sj.weeks.forEach(v=>{const w=state.weeks.find(x=>x.id===v.id);API.srv.weeks[v.id]=wsnap(w);});
  ui.rate={};
}

/* ================= Sunucu iletişimi ================= */
function setStatus(s){
  API.status=s;
  const el=$('#sync');if(!el)return;
  const m={ok:['☁ Kayıtlı',''],saving:['⏳ Kaydediliyor…',''],err:['⚠ Bağlantı yok','Değişiklikler bağlantı gelince yeniden denenecek']};
  el.textContent=m[s][0];el.title=m[s][1];el.className='sync '+s;
}
async function api(method,url,body){
  const h={'X-HS':'1'};
  if(body!==undefined)h['Content-Type']='application/json';
  const r=await fetch(url,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'same-origin'});
  let j=null;try{j=await r.json();}catch(e){}
  const xr=r.headers.get('x-rev');
  if(xr!=null&&r.ok&&+xr===API.rev+1)API.rev=+xr;
  if(r.status===401&&state){state=null;showLogin('Oturum süresi doldu, tekrar giriş yap.');}
  return {status:r.status,json:j};
}
const errMsg=r=>(r.json&&r.json.error)||('Hata '+r.status);

function save(){
  savePrefs();
  API.dirty=true;clearTimeout(API.t);API.t=setTimeout(push,450);setStatus('saving');
}
async function flush(){
  clearTimeout(API.t);
  for(let i=0;i<50&&API.busy;i++)await new Promise(r=>setTimeout(r,100));
  if(API.dirty)await push();
}
async function push(){
  if(API.busy||!state)return;
  API.busy=true;API.dirty=false;
  let net=false,reloadNeeded=false;
  const bad=(r,what)=>{toast(what+': '+errMsg(r));reloadNeeded=true;};
  try{
    if(isAdmin()){
      const sj=JSON.stringify(serverSettings());
      if(sj!==API.srv.settings){
        const r=await api('PUT','/api/settings',{settings:serverSettings()});
        if(r.status===200)API.srv.settings=sj;else if(r.status!==401)bad(r,'Ayarlar kaydedilemedi');
      }
    }
    for(const p of state.players){
      const pj=psnap(p);
      if(API.srv.players[p.id]===pj)continue;
      const r=await api('PUT','/api/players/'+p.id,pbody(p));
      if(r.status===200)API.srv.players[p.id]=pj;else if(r.status!==401)bad(r,'Oyuncu kaydedilemedi');
    }
    if(isAdmin()){
      for(const id of Object.keys(API.srv.players)){
        if(state.players.some(p=>p.id===id))continue;
        const r=await api('DELETE','/api/players/'+id);
        if(r.status===200)delete API.srv.players[id];else if(r.status!==401)bad(r,'Oyuncu silinemedi');
      }
    }
    for(const w of state.weeks){
      const sj=wsnap(w);
      if(API.srv.weeks[w.id]===sj)continue;
      const r=await api('PUT','/api/weeks/'+w.id+'/draft',{baseRev:w._m.rev,date:w.date,draft:draftOf(w)});
      if(r.status===200){w._m.rev=r.json.draft_rev;w._m.status=r.json.status;API.srv.weeks[w.id]=sj;}
      else if(r.status===409){toast('Bu hafta başka biri tarafından değiştirildi; güncel hali yüklendi. Değişikliğini tekrar yap.');reloadNeeded=true;}
      else if(r.status!==401)bad(r,'Hafta kaydedilemedi');
    }
    if(isAdmin()){
      for(const id of Object.keys(API.srv.weeks)){
        if(state.weeks.some(w=>w.id===id))continue;
        const r=await api('DELETE','/api/weeks/'+id);
        if(r.status===200)delete API.srv.weeks[id];else if(r.status!==401)bad(r,'Hafta silinemedi');
      }
    }
  }catch(e){net=true;}
  API.busy=false;
  if(net){API.dirty=true;setStatus('err');clearTimeout(API.retry);API.retry=setTimeout(push,5000);return;}
  if(reloadNeeded){await reload(true);return;}
  if(API.dirty){push();return;}
  setStatus('ok');
  if(state&&!uiBusy())refreshChrome();
}
async function reload(quiet){
  const r=await api('GET','/api/state');
  if(r.status!==200){if(r.status!==401)setStatus('err');return false;}
  $('#login').hidden=true;adopt(r.json);setStatus('ok');render();
  if(!quiet)toast('Güncellendi');
  return true;
}
function uiBusy(){
  const a=document.activeElement;
  return !!drag||!$('#pop').hidden||document.hidden||!$('#crop').hidden||(a&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)&&a.type!=='checkbox'&&a.type!=='button');
}
async function poll(){
  if(!state||API.busy||API.dirty||uiBusy())return;
  try{
    const r=await api('GET','/api/rev');
    if(r.status!==200){if(r.status!==401)setStatus('err');return;}
    if(API.status==='err')setStatus('ok');
    if(r.json.rev===API.rev)return;
    if(API.dirty||uiBusy())return;
    if(await reload(true))toast('Başkası değişiklik yaptı, güncellendi');
  }catch(e){setStatus('err');}
}

/* ================= Giriş ================= */
function showLogin(msg){
  const m=$('#login');m.hidden=false;
  $('#loginErr').textContent=msg||'';
  setTimeout(()=>{const u=$('#lgUser');if(u&&!u.value)u.focus();else $('#lgPass').focus();},50);
}
async function doLogin(){
  const username=$('#lgUser').value.trim(),password=$('#lgPass').value;
  if(!username||!password){$('#loginErr').textContent='Kullanıcı adı ve şifre gerekli';return;}
  $('#lgBtn').disabled=true;
  try{
    const r=await api('POST','/api/login',{username,password});
    if(r.status===200){$('#lgPass').value='';$('#login').hidden=true;await start();}
    else $('#loginErr').textContent=errMsg(r);
  }catch(e){$('#loginErr').textContent='Sunucuya ulaşılamadı — internet bağlantını kontrol et';}
  $('#lgBtn').disabled=false;
}
async function start(){
  const r=await api('GET','/api/state');
  if(r.status===401){showLogin();return;}
  if(r.status!==200){showLogin('Veriler yüklenemedi: '+errMsg(r));return;}
  $('#login').hidden=true;adopt(r.json);setStatus('ok');ui.tab=ui.tab==='yonet'&&!isAdmin()?'saha':ui.tab;openHash();render();
  if(!start.timer)start.timer=setInterval(poll,15000);
}
// Derin bağlantı: app.html#profil (kendi profilim), app.html#oyuncu/<kimlik>, app.html#<sekme>
function openHash(){
  const h=decodeURIComponent(location.hash||'').slice(1);if(!h||!state)return;
  let id=null;
  if(h==='profil')id=state.me.player_id;
  else if(h.startsWith('oyuncu/'))id=h.slice(7);
  if(id&&pl(id)){ui.profile=id;ui.tab='oyuncu';}
  else if(TABS().some(t=>t[0]===h)){ui.profile=null;ui.tab=h;} // uygulama kısayolları: #saha, #puan, #sira…
  try{history.replaceState(null,'',location.pathname+location.search);}catch(e){}
}
async function init(){
  init.offline=false;
  try{
    const r=await api('GET','/api/me');
    if(r.status===200&&r.json&&r.json.user)await start();else showLogin();
  }catch(e){init.offline=true;showLogin('Sunucuya ulaşılamadı — internet bağlantını kontrol et. Bağlantı gelince kendiliğinden denenir; son yayınlanan kadro aşağıdaki bağlantıdan çevrimdışı da açılır.');retryInit();}
}
// Açılışta ağ yoktu: bağlantı gelene kadar sessizce yeniden dene ("online" olayı her cihazda güvenilir değil)
function retryInit(){
  clearTimeout(init.t);
  init.t=setTimeout(async()=>{
    if(state||!init.offline)return;
    try{
      const r=await api('GET','/api/me');
      init.offline=false;$('#loginErr').textContent='';
      if(r.status===200&&r.json&&r.json.user)await start();
    }catch(e){retryInit();}
  },5000);
}

function normalizeWeek(w){
  w.attendees=(w.attendees||[]).filter((id,i,a)=>pl(id)&&a.indexOf(id)===i);
  w.ratings=w.ratings||{};
  w.cfg=w.cfg||{teams:2,sizes:[5,5],formations:['2-2-1','2-2-1']};
  w.cfg.teams=w.cfg.teams===1?1:2;
  for(let t=0;t<2;t++){
    if(!SIZES.includes(w.cfg.sizes[t]))w.cfg.sizes[t]=5;
    const list=FORMATIONS[w.cfg.sizes[t]];
    if(!list.some(x=>x[0]===w.cfg.formations[t]))w.cfg.formations[t]=list[0][0];
  }
  w.slots=w.slots||{A:[],B:[]};w.custom=w.custom||{A:{},B:{}};w.score=w.score||{a:'',b:''};w.dscore=w.dscore||{a:'',b:''};
  const seen=new Set();
  for(let t=0;t<2;t++){
    const size=w.cfg.sizes[t],arr=w.slots[tk(t)]||[],out=[];
    for(let i=0;i<size;i++){
      let id=(t===1&&w.cfg.teams===1)?null:(arr[i]||null);
      if(id&&(!w.attendees.includes(id)||seen.has(id)))id=null;
      if(id)seen.add(id);
      out.push(id);
    }
    w.slots[tk(t)]=out;
    w.custom[tk(t)]=w.custom[tk(t)]||{};
  }
}
function normalizeAll(){state.weeks.forEach(normalizeWeek);}
