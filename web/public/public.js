/* Herkese açık kadro sayfası (index.html). Satır içi <script> yok: İçerik Güvenlik Politikası (CSP) script-src 'self' ile çalışır. */
(function(){
'use strict';
const $=s=>document.querySelector(s);
const toast=m=>{const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('on'),2200);};
let data=null,stale=false;
async function load(week){
  const u='/api/public'+(week?'?week='+encodeURIComponent(week):'');
  const r=await fetch(u,{cache:'no-store'});
  if(!r.ok)throw new Error('http');
  data=await r.json();
  stale=r.headers.get('X-HS-Cevrimdisi')==='1'; // servis çalışanı ağa ulaşamadı, son kopyayı verdi
  $('#offNote').hidden=!stale;
  draw();
}
let cdTimer=null;
function drawInfo(){
  const m=data.group.settings.match,el=$('#info');
  if(!m){el.hidden=true;return;}
  el.hidden=false;
  const upd=()=>{const c=$('#cd');if(c)c.textContent=HSP.countdownText(m);};
  el.innerHTML='<div><b>'+HSP.esc(HSP.matchLine(m))+'</b><br>📍 '+(m.mapUrl?'<a href="'+HSP.esc(m.mapUrl)+'" target="_blank" rel="noopener">'+HSP.esc(m.venue)+'</a>':HSP.esc(m.venue))+'</div><div class="cd" id="cd"></div>';
  upd();clearInterval(cdTimer);cdTimer=setInterval(upd,30000);
}
function draw(){
  const g=data.group;
  drawInfo();
  $('#gname').textContent=g.name;
  document.title=g.settings.title+' · '+g.name;
  const sel=$('#weekSel');
  if(data.weeks.length>1){
    sel.hidden=false;
    sel.innerHTML=data.weeks.map(w=>'<option value="'+HSP.esc(w.id)+'"'+(data.week&&w.id===data.week.id?' selected':'')+'>'+HSP.fmtDate(w.date)+'</option>').join('');
  }else sel.hidden=true;
  if(!data.week){$('#stage').innerHTML='<div class="msg">Henüz yayınlanmış bir kadro yok.</div>';$('#bar').hidden=true;return;}
  const doc=data.week.doc,w={date:data.week.date,cfg:doc.cfg,slots:doc.slots,custom:doc.custom,score:doc.score||{a:'',b:''}};
  const ctx={teams:g.settings.teams,title:g.settings.title,show:{names:true,nums:true,ratings:false,style:g.settings.publicStyle},scores:null,player:id=>data.players[id]||{id,name:'?',num:null,photo:null}};
  ctx.award=data.week.prev_motm?data.week.prev_motm.player_id:null;
  $('#stage').innerHTML=HSP.pitchSVG(w,ctx);
  $('#bar').hidden=false;
  const r=data.week.result||{},st=data.week.stats||{};
  const lst=k=>Object.keys(st).filter(id=>st[id][k]>0&&data.players[id]).sort((x,y)=>st[y][k]-st[x][k]).map(id=>HSP.esc(data.players[id].name)+(st[id][k]>1?' ('+st[id][k]+')':''));
  const gl=lst('g'),al=lst('a');
  let note='';
  if(gl.length||al.length||r.note)note='<div class="info" style="margin-top:10px;display:block">'+(gl.length?'<div>🏀 <b>Sayılar:</b> '+gl.join(', ')+'</div>':'')+(al.length?'<div>🅰 <b>Asistler:</b> '+al.join(', ')+'</div>':'')+(r.note?'<div style="opacity:.85;margin-top:4px">'+HSP.esc(r.note)+'</div>':'')+'</div>';
  $('#stage').insertAdjacentHTML('beforeend',note);
  const mt=data.week.motm,pm=data.week.prev_motm;
  $('#motmBox').innerHTML='';
  if(pm&&data.players[pm.player_id])$('#motmBox').insertAdjacentHTML('beforeend','<div class="info" style="margin-top:10px">🏆 <span><b>Geçen haftanın oyuncusu:</b> '+HSP.esc(data.players[pm.player_id].name)+' <small style="opacity:.7">('+HSP.fmtDate(pm.date)+')</small></span></div>');
  if(mt&&data.players[mt.player_id]){
    const p=data.players[mt.player_id],doc2=data.week.doc,T=data.group.settings.teams,s2=(data.week.stats||{})[p.id];
    const t=(doc2.slots.A||[]).includes(p.id)?0:((doc2.cfg.teams===2&&(doc2.slots.B||[]).includes(p.id))?1:null),ts=t==null?null:T[t];
    $('#motmBox').insertAdjacentHTML('beforeend','<div style="max-width:420px;margin:14px auto 0">'+HSP.motmCardSVG({name:p.name,photo:p.photo,teamColor:ts&&ts.color,color2:ts&&ts.color2,pattern:ts?ts.pattern:'solid',teamName:ts?ts.name:'',value:mt.value,goals:s2?s2.g:null,assists:s2?s2.a:null,date:HSP.fmtDate(data.week.date),title:data.group.settings.title,group:data.group.name})+(mt.poll?'<div style="text-align:center;opacity:.75;font-size:13px;margin-top:6px">🗳 Üye oylamasıyla seçildi</div>':'')+'<button id="motmShare" class="pri" style="width:100%;margin-top:8px">Haftanın oyuncusunu paylaş</button></div>');
    $('#motmShare').onclick=async()=>{try{const r=await HSP.sharePNG($('#motmcard'),'haftanin-oyuncusu.png','🏆 Haftanın oyuncusu: '+p.name,1080,1350);if(r==='downloaded')toast('Resim indirildi');}catch(e){toast('Resim oluşturulamadı');}};
  }
}
$('#weekSel').onchange=e=>{history.replaceState(null,'','?hafta='+encodeURIComponent(e.target.value));load(e.target.value).catch(()=>toast('Yüklenemedi'));};
$('#shareBtn').onclick=async()=>{
  try{const r=await HSP.sharePNG($('#stage svg'),'kadro-'+data.week.date+'.png',data.group.settings.title+' '+HSP.fmtDate(data.week.date)+'\n'+location.href);if(r==='downloaded')toast('Resim indirildi');}
  catch(e){toast('Resim oluşturulamadı');}
};
function waText(){
  const doc=data.week.doc,w={date:data.week.date,cfg:doc.cfg,slots:doc.slots,attendees:doc.attendees};
  return HSP.lineupText(w,{match:data.group.settings.match,teams:data.group.settings.teams,player:id=>data.players[id],url:location.origin+'/?hafta='+data.week.id});
}
$('#waBtn').onclick=()=>window.open(HSP.waLink(waText()),'_blank','noopener');
$('#linkBtn').onclick=async()=>{
  const url=location.origin+'/?hafta='+encodeURIComponent(data.week.id);
  try{await navigator.clipboard.writeText(url);toast('Bağlantı kopyalandı');}catch(e){prompt('Bağlantı:',url);}
};
let season=null,skey='points',sdir=-1,syear='all';
async function loadSeason(){
  if(!season){const r=await fetch('/api/public/season',{cache:'no-store'});season=await r.json();}
  drawSeason();
}
function drawSeason(){
  const years=Array.from(new Set(season.weeks.map(w=>w.date.slice(0,4)))).sort().reverse();
  const opt=syear==='all'?{}:{from:syear+'-01-01',to:syear+'-12-31'};
  const st=HSS.allStats(season.players,season.weeks,opt),rows=HSS.rankRows(season.players,st,{key:skey,dir:sdir}),kg=HSS.kings(season.players,st);
  const th=(k,l)=>'<th data-k="'+k+'" tabindex="0" role="button">'+l+(skey===k?(sdir>0?' ▲':' ▼'):'')+'</th>';
  const medal=i=>i===0?'🥇':i===1?'🥈':i===2?'🥉':(i+1);
  let o='<div style="display:flex;justify-content:flex-end;margin-bottom:8px"><select id="syear" aria-label="Sezon"><option value="all">Tüm zamanlar</option>'+years.map(y=>'<option value="'+y+'"'+(syear===y?' selected':'')+'>'+y+'</option>').join('')+'</select></div>';
  if(kg.length)o+='<div class="kg">'+kg.map(k=>'<div><small>'+k.label+'</small><b>'+k.names.map(HSP.esc).join(', ')+'</b><small>'+k.value+'</small></div>').join('')+'</div>';
  o+=rows.length?'<div class="rkw"><table class="rk"><thead><tr><th>#</th>'+th('name','Oyuncu')+th('played','Maç')+th('points','Puan')+th('wins','G')+th('draws','B')+th('losses','M')+th('winRate','Gal. %')+th('goals','Sayı')+th('assists','Asist')+th('motm','🏆')+'</tr></thead><tbody>'
    +rows.map((r,i)=>{const s=r.s;return '<tr><td>'+medal(i)+'</td><td>'+HSP.esc(r.p.name)+'</td><td>'+s.played+'/'+s.total+'</td><td><b>'+s.points+'</b></td><td>'+s.wins+'</td><td>'+s.draws+'</td><td>'+s.losses+'</td><td>'+(s.winRate==null?'–':Math.round(s.winRate*100)+'%')+'</td><td>'+s.goals+'</td><td>'+s.assists+'</td><td>'+(s.motm||'')+'</td></tr>';}).join('')+'</tbody></table></div>':'<div class="msg">Bu dönemde oynanmış maç yok.</div>';
  const el=$('#sira');el.innerHTML=o;
  $('#syear').onchange=e=>{syear=e.target.value;drawSeason();};
  el.querySelectorAll('th[data-k]').forEach(t=>{t.onclick=()=>{const k=t.dataset.k;if(skey===k)sdir*=-1;else{skey=k;sdir=k==='name'?1:-1;}drawSeason();};t.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();t.onclick();}};});
}
function showTab(t){
  const s=t==='sira';
  $('#tKadro').classList.toggle('on',!s);$('#tSira').classList.toggle('on',s);$('#tKadro').setAttribute('aria-pressed',String(!s));$('#tSira').setAttribute('aria-pressed',String(s));
  $('#sira').hidden=!s;$('#stage').hidden=s;$('#motmBox').hidden=s;$('#bar').hidden=s||!data||!data.week;if(s)$('#info').hidden=true;
  if(s)loadSeason().catch(()=>{$('#sira').innerHTML='<div class="msg">Yüklenemedi.</div>';});
  else drawInfo();
}
$('#tKadro').onclick=()=>showTab('kadro');$('#tSira').onclick=()=>showTab('sira');
const q=new URLSearchParams(location.search).get('hafta');
load(q).catch(()=>{$('#stage').innerHTML='<div class="msg">Yüklenemedi. İnternet bağlantınızı kontrol edin.</div>';});
window.addEventListener('online',()=>{if(stale)load(new URLSearchParams(location.search).get('hafta')).catch(()=>{});});
})();
