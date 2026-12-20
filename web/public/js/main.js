/* Basketbol Planlayıcı — çizim döngüsü, eylemler (A: tıklama, C: değişiklik, I: yazma), olaylar, başlangıç
   Derleme adımı yok: dosyalar app.html içinde sırayla <script> ile yüklenir ve aynı genel (global) kapsamı paylaşır.
   Sıra: core → lineup → view-saha → view-stats → view-admin → main. Çizim: pitch.js (HSP), istatistik: stats.js (HSS). */
'use strict';
/* ================= Render ================= */
function render(){
  if(!state)return;
  normalizeAll();
  renderHeader();
  const app=$('#app');
  if(ui.tab==='saha'){
    if(!$('#side')){app.innerHTML='<div class="saha"><aside id="side"></aside><section id="mainCol"></section></div>';}
    renderSide();renderMain();
  }else{
    closePop();
    app.innerHTML=ui.tab==='oyuncu'?viewPlayers():ui.tab==='puan'?viewRate():ui.tab==='sira'?viewRank():ui.tab==='gecmis'?viewHist():ui.tab==='yonet'?viewAdmin():viewSettings();
  }
}
function refreshTeamVisuals(t){
  const s=state.settings.teams[t];
  $$('.tdot[data-t="'+t+'"]').forEach(e=>e.style.background=s.color);
  $$('.jprev[data-t="'+t+'"]').forEach(e=>e.innerHTML=jerseyIcon(s.color,s.color2,s.pattern,34));
  $$('[data-lbl="'+t+'"]').forEach(e=>e.textContent=s.name);
}

/* ================= Eylemler ================= */
function setTeamSize(t,n){
  const w=cur();w.cfg.sizes[t]=n;w.cfg.formations[t]=FORMATIONS[n][0][0];
  w.custom[tk(t)]={};
}
function exportText(){
  const w=cur(),S=state.settings;
  let s='🏀 Basketbol — '+fmtDate(w.date)+'\n';
  for(let t=0;t<w.cfg.teams;t++){
    const lay=wLayout(w,t),ids=w.slots[tk(t)];
    s+='\n'+(t===0?'🔴':'🔵')+' '+S.teams[t].name+' ('+w.cfg.formations[t]+')\n';
    for(const r of ['K','D','O','F']){
      const names=lay.map((sl,i)=>sl.role===r&&ids[i]?pl(ids[i]).name:null).filter(Boolean);
      if(names.length)s+=ROLE_NAMES[r]+': '+names.join(', ')+'\n';
    }
  }
  const loc=locMap(w),bench=w.attendees.map(pl).filter(p=>p&&!loc[p.id]).map(p=>p.name);
  if(bench.length)s+='\nYedek: '+bench.join(', ')+'\n';
  return s;
}
function copyText(txt){
  const fallback=()=>{const ta=document.createElement('textarea');ta.value=txt;document.body.appendChild(ta);ta.select();try{document.execCommand('copy');toast('Kadro kopyalandı');}catch(e){toast('Kopyalanamadı');}ta.remove();};
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(txt).then(()=>toast('Kadro kopyalandı'),fallback);else fallback();
}
async function pngBlob(){return HSP.pngBlob($('#pitch'));}
const pubLink=()=>location.origin+'/'+(cur()._m.published?'?hafta='+cur().id:'');
async function afterFlow(okMsg){await reload(true);if(okMsg)toast(okMsg);}

const A={
  tab(el){ui.tab=el.dataset.v;if(ui.tab==='yonet')ui.users=null;if(ui.tab==='ayar')NT.load();render();window.scrollTo(0,0);},
  setTeams(el){const w=cur();w.cfg.teams=+el.dataset.v;save();render();},
  setFormation(el){const w=cur(),t=+el.dataset.t;w.cfg.formations[t]=el.dataset.f;w.custom[tk(t)]={};save();render();},
  toggleAtt(el){const w=cur(),id=el.dataset.id,i=w.attendees.indexOf(id);if(i>=0){w.attendees.splice(i,1);}else w.attendees.push(id);save();render();},
  attAll(){const w=cur();w.attendees=activePlayers().map(p=>p.id);save();render();},
  attNone(){const w=cur();w.attendees=[];save();render();},
  addGuest(){
    const inp=$('#guestName'),n=(inp.value||'').trim();if(!n)return;
    const p={id:uid(),name:n,num:null,pos:[],base:null,active:false,guest:true,photo:null};inp.value='';
    state.players.push(p);cur().attendees.push(p.id);save();render();toast(n+' eklendi (misafir)');
  },
  autoBalance(){autoBuild('balanced');},
  autoRandom(){autoBuild('random');},
  clearLineup(){const w=cur();w.slots={A:[],B:[]};w.custom={A:{},B:{}};save();render();},
  preset(el){const s=state.settings.teams[+el.dataset.t],p=PRESETS[+el.dataset.i];s.color=p.c;s.color2=p.c2;s.pattern=p.p;s.num=p.num;save();render();},
  logoPick(el){ui.logoT=+el.dataset.t;$('#logoFile').click();},
  logoDel(el){state.settings.teams[+el.dataset.t].logo=null;save();render();},
  photoPick(el){ui.photoId=el.dataset.id;$('#photoFile').click();},
  async photoDel(el){
    const p=pl(el.dataset.id);await flush();
    const r=await api('DELETE','/api/players/'+p.id+'/photo');
    if(r.status===200){p.photo=null;render();}else toast('Silinemedi: '+errMsg(r));
  },
  resetPos(){const w=cur();w.custom={A:{},B:{}};save();renderMain();},
  async png(){try{HSP.download(await pngBlob(),'dizilis-'+cur().date+'.png');}catch(e){toast('Resim oluşturulamadı');}},
  async share(){try{const r=await HSP.sharePNG($('#pitch'),'dizilis-'+cur().date+'.png',state.settings.title+' '+fmtDate(cur().date));if(r==='downloaded')toast('Resim indirildi');}catch(e){toast('Resim oluşturulamadı');}},
  copyText(){copyText(exportText());},
  profile(el,e){if(e)e.preventDefault();ui.profile=el.dataset.id;if(el.dataset.go)ui.tab='oyuncu';render();window.scrollTo(0,0);},
  rsort(el){const k=el.dataset.k;if(ui.rkey===k)ui.rdir*=-1;else{ui.rkey=k;ui.rdir=k==='name'?1:-1;}render();},
  profileBack(){ui.profile=null;render();},
  async installApp(){const ok=await HSPWA.install();if(ok)toast('Uygulama yüklendi');render();},
  cmpOpen(el){ui.cmp={a:el.dataset.id,b:(ui.cmp&&ui.cmp.b!==el.dataset.id&&ui.cmp.b)||''};ui.tab='sira';render();const c=$('#cmp');if(c)c.scrollIntoView();},
  myProfile(){ui.profile=state.me.player_id;ui.tab='oyuncu';render();window.scrollTo(0,0);},
  whoClick(){if(!state)return;if(state.me.player_id&&pl(state.me.player_id))A.myProfile();else{ui.tab='ayar';NT.load();render();window.scrollTo(0,0);}},
  async profileLink(el){const u=location.origin+'/app.html#oyuncu/'+el.dataset.id;try{await navigator.clipboard.writeText(u);toast('Profil bağlantısı kopyalandı');}catch(e){prompt('Bağlantı:',u);}},
  async pollSet(el){
    const w=cur(),v=el.dataset.v;
    if(v==='reset'&&!confirm('Oylama iptal edilsin mi? Verilen oylar silinir.'))return;
    const r=await api('POST','/api/weeks/'+w.id+'/motm-poll',{action:v});
    if(r.status===200)await afterFlow(v==='open'?'Oylama açıldı':v==='close'?'Oylama kapandı, sonuç açıklandı':'Oylama iptal edildi');else toast(errMsg(r));
  },
  /* --- eşleştirme --- */
  async claimSend(){
    const id=($('#claimSel')||{}).value;if(!id){toast('Önce listeden oyuncunu seç');return;}
    await flush();
    const r=await api('POST','/api/me/claim',{player_id:id});
    if(r.status===200)await afterFlow(r.json.linked?'Oyuncunla eşleştin':'İstek yöneticiye gönderildi');else toast(errMsg(r));
  },
  async claimCancel(){const r=await api('DELETE','/api/me/claim');if(r.status===200)await afterFlow('İstek geri alındı');else toast(errMsg(r));},
  claimLater(){lsSet('hs_claim_later','1');render();},
  async claimApprove(el){const r=await api('POST','/api/claims/'+el.dataset.u+'/approve',{});if(r.status===200){ui.users=null;await afterFlow('Eşleştirme onaylandı');}else{toast(errMsg(r));await reload(true);}},
  async claimReject(el){const r=await api('POST','/api/claims/'+el.dataset.u+'/reject',{});if(r.status===200)await afterFlow('İstek reddedildi');else toast(errMsg(r));},
  async rsvp(el){
    const w=cur(),R=rsvpOf(w),u=el.dataset.u||state.me.id;
    let st=el.dataset.s;if(R[u]===st)st=null;
    await flush();
    const r=await api('PUT','/api/weeks/'+w.id+'/rsvp',{status:st,user_id:el.dataset.u||undefined});
    if(r.status!==200){toast(errMsg(r));return;}
    A._rsvpDone(w,u,st,r.json);
  },
  _rsvpDone(w,u,st,j){
    const m=(state.rsvp[w.id]=state.rsvp[w.id]||{}),mm=(state.rsvpMeta[w.id]=state.rsvpMeta[w.id]||{});
    if(st)m[u]=st;else delete m[u];
    if(st==='yes')mm[u]={at:j.at,g:j.guests||0};else delete mm[u];
    renderMain();
    if(u===state.me.id&&j.waitlisted)toast('Kontenjan dolu: bekleme listesinde '+j.position+'. sıradasın');
  },
  async rsvpGuests(el){
    const w=cur();await flush();
    const r=await api('PUT','/api/weeks/'+w.id+'/rsvp',{status:'yes',guests:+el.dataset.n});
    if(r.status!==200){toast(errMsg(r));return;}
    A._rsvpDone(w,state.me.id,'yes',r.json);
  },
  rsvpApply(){
    const w=cur(),R=rsvpOf(w),Q=rsvpQueue(w);let add=0,rem=0,wt=0;const unl=[];
    (state.people||[]).forEach(p=>{
      const st=R[p.id];if(!st)return;
      if(st==='yes'&&Q.wait.includes(p.id)){wt++;return;}
      if(!p.player_id||!pl(p.player_id)){if(st==='yes')unl.push(p.display_name);return;}
      const i=w.attendees.indexOf(p.player_id);
      if(st==='yes'&&i<0){w.attendees.push(p.player_id);add++;}
      if(st==='no'&&i>=0){w.attendees.splice(i,1);rem++;}
    });
    save();render();
    toast(add+' oyuncu eklendi, '+rem+' çıkarıldı'+(wt?' · '+wt+' kişi bekleme listesinde':'')+(Q.guests?' · '+Q.guests+' misafiri elle ekle':'')+(unl.length?' · Oyuncusu eşleşmeyen: '+unl.join(', '):''));
  },
  rsvpInvite(){window.open(HSP.waLink(inviteText(cur())),'_blank','noopener');},
  whatsapp(){
    const w=cur();
    const t=HSP.lineupText(w,{match:state.settings.match,teams:state.settings.teams,player:pl,url:pubLink()});
    window.open(HSP.waLink(t),'_blank','noopener');
  },
  async copyLink(){const u=pubLink();try{await navigator.clipboard.writeText(u);toast('Bağlantı kopyalandı');}catch(e){prompt('Bağlantı:',u);}},
  pushOn(){NT.on();},pushOff(){NT.off();},pushTest(){NT.test();},
  async copyPub(){try{await navigator.clipboard.writeText(location.origin+'/');toast('Bağlantı kopyalandı');}catch(e){prompt('Bağlantı:',location.origin+'/');}},
  async copyPass(){const t=$('#npVal').textContent;try{await navigator.clipboard.writeText(t);toast('Şifre kopyalandı');}catch(e){prompt('Şifre:',t);}},
  benchPick(el){
    const w=cur();
    for(let t=0;t<w.cfg.teams;t++){const i=w.slots[tk(t)].indexOf(null);if(i>=0){assignPlayer(t,i,el.dataset.id);renderMain();return;}}
    toast('Boş yer yok — bir oyuncuyu çıkarıp deneyin');
  },
  popPick(el){const p=$('#pop');assignPlayer(+p.dataset.t,+p.dataset.i,el.dataset.id);renderMain();},
  popClear(){const p=$('#pop');assignPlayer(+p.dataset.t,+p.dataset.i,null);renderMain();},
  popReset(){const p=$('#pop');delete cur().custom[tk(+p.dataset.t)][+p.dataset.i];save();renderMain();},
  popClose(){closePop();},
  newWeek(){
    const last=weeksSorted().pop();
    const w=newWeekObj(last?addDays(last.date,7):defaultDate(),last);
    state.weeks.push(w);state.cur=w.id;save();render();toast('Yeni hafta oluşturuldu (gelenler önceki haftadan kopyalandı)');
  },
  delWeek(){
    const w=cur();
    if(!confirm(fmtDate(w.date)+' haftası (puanlar ve kadro dahil) silinsin mi?'))return;
    if(state.weeks.length===1){state.weeks=[newWeekObj(defaultDate())];}
    else state.weeks=state.weeks.filter(x=>x.id!==w.id);
    state.cur=weeksSorted().pop().id;save();render();
  },
  gotoWeek(el){state.cur=el.dataset.id;savePrefs();ui.tab=el.dataset.tab||'puan';render();window.scrollTo(0,0);},
  addPlayer(){
    const n=($('#npName').value||'').trim();if(!n)return;
    const b=parseFloat(($('#npBase').value||'').replace(',','.'));
    state.players.push({id:uid(),name:n,num:($('#npNum').value||'').trim()||null,pos:[],base:isNaN(b)?null:clamp(b,0,10),active:true,photo:null});
    save();render();$('#npName').focus();
  },
  addBulk(){
    const names=($('#bulk').value||'').split('\n').map(s=>s.trim()).filter(Boolean);
    names.forEach(n=>state.players.push({id:uid(),name:n,num:null,pos:[],base:null,active:true,photo:null}));
    save();render();if(names.length)toast(names.length+' oyuncu eklendi');
  },
  togPos(el){const p=pl(el.dataset.id),r=el.dataset.r;p.pos=p.pos||[];const i=p.pos.indexOf(r);if(i>=0)p.pos.splice(i,1);else p.pos.push(r);save();render();},
  delPlayer(el){
    const p=pl(el.dataset.id);
    if(!confirm(p.name+' ve tüm puan geçmişi silinsin mi? (Sadece kadro dışı bırakmak için “Geniş kadro” kutusunu kaldırın.)'))return;
    state.players=state.players.filter(x=>x.id!==p.id);
    state.weeks.forEach(w=>{w.attendees=w.attendees.filter(i=>i!==p.id);delete w.ratings[p.id];});
    save();render();
  },
  sort(el){const k=el.dataset.k;if(ui.sort.key===k)ui.sort.dir*=-1;else ui.sort={key:k,dir:k==='name'?1:-1};render();},
  histAll(){ui.histAll=!ui.histAll;render();},
  selAll(el){el.select();},
  exportJSON(){
    const o={v:1,players:state.players.map(p=>({id:p.id,name:p.name,num:p.num,pos:p.pos,base:p.base,active:p.active})),
      weeks:weeksSorted().map(w=>({id:w.id,date:w.date,attendees:w.attendees,cfg:w.cfg,slots:w.slots,custom:w.custom,score:w.score,note:w.note,ratings:w.ratings})),
      settings:serverSettings()};
    HSP.download(new Blob([JSON.stringify(o,null,2)],{type:'application/json'}),'basketbol-yedek-'+toISO(new Date())+'.json');
  },
  async exportFull(el){
    await flush();
    const r=await api('GET','/api/export?photos='+(el.dataset.p==='1'?'1':'0'));
    if(r.status!==200){toast('Yedek alınamadı: '+errMsg(r));return;}
    HSP.download(new Blob([JSON.stringify(r.json)],{type:'application/json'}),'basketbol-tam-yedek-'+HSS.today()+'.json');
    toast('Yedek indirildi'+(r.json.photos_skipped?' ('+r.json.photos_skipped+' fotoğraf boyut sınırı yüzünden atlandı)':''));
    if(ui.audit)ui.audit.rev=-1;
  },
  exportCSV(el){
    // Excel (Türkçe) için: ";" ayraç, UTF-8 BOM; formül sayılabilecek hücrelerin başına ' konur
    const cell=v=>{let s=v==null?'':String(v);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return /[";\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
    const num=v=>v==null?'':String(Math.round(v*100)/100).replace('.',',');
    const T=state.settings.teams;let rows,name;
    if(el.dataset.v==='stats'){
      const st=PS();name='istatistik-'+(ui.season==='all'?'tum-zamanlar':ui.season);
      rows=[['Oyuncu','Maç','Toplam maç','Katılım %','Galibiyet','Beraberlik','Mağlubiyet','Puan','Galibiyet %','Sayı','Asist','Ort. puan','Haftanın oyuncusu','En uzun seri']]
        .concat(HSS.rankRows(state.players,st,{key:'points',dir:-1}).map(({p,s})=>[p.name,s.played,s.total,num(s.att==null?null:s.att*100),s.wins,s.draws,s.losses,s.points,num(s.winRate==null?null:s.winRate*100),s.goals,s.assists,num(s.avg),s.motm,s.bestStreak]));
    }else{
      name='maclar';
      rows=[['Tarih','Durum',T[0].name,T[0].name+' skor',T[1].name+' skor',T[1].name,'Sonuç onaylı','Sayılar','Asistler','Haftanın oyuncusu','Not']]
        .concat(weeksSorted().map(w=>{
          const doc=w._m.published||{slots:{A:[],B:[]}},st=w._m.stats||{},nm=id=>pl(id)?pl(id).name:'';
          const side=k=>((doc.slots&&doc.slots[k])||[]).filter(Boolean).map(nm).filter(Boolean).join(', ');
          const list=k=>Object.keys(st).filter(id=>st[id][k]>0&&pl(id)).map(id=>nm(id)+(st[id][k]>1?' ('+st[id][k]+')':'')).join(', ');
          return [fmtDate(w.date),w._m.published?'Yayınlandı':'Taslak',side('A'),w.score.a,w.score.b,side('B'),w._m.rst==='final'?'Evet':'Hayır',list('g'),list('a'),w._m.motm&&pl(w._m.motm.player_id)?nm(w._m.motm.player_id):'',w.note||''];
        }));
    }
    HSP.download(new Blob(['\ufeff'+rows.map(r=>r.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'basketbol-'+name+'-'+HSS.today()+'.csv');
  },
  importBtn(){$('#impFile').click();},
  async logout(){await api('POST','/api/logout',{});location.reload();},
  async chgPass(){
    const o=$('#pwOld').value,n=$('#pwNew').value;
    if(!o||!n){toast('Eski ve yeni şifreyi yaz');return;}
    const r=await api('POST','/api/me/password',{old:o,new:n});
    if(r.status===200){$('#pwOld').value=$('#pwNew').value='';toast('Şifre değiştirildi');}else toast(errMsg(r));
  },
  /* --- onay akışı --- */
  async submitWeek(){
    await flush();const w=cur();
    const r=await api('POST','/api/weeks/'+w.id+'/submit');
    if(r.status===200)await afterFlow('Yönetici onayına gönderildi');else toast(errMsg(r));
  },
  async withdrawWeek(){const w=cur();const r=await api('POST','/api/weeks/'+w.id+'/withdraw');if(r.status===200)await afterFlow('Geri çekildi');else toast(errMsg(r));},
  async approveWeek(){
    await flush();const w=cur();
    const r=await api('POST','/api/weeks/'+w.id+'/approve',{rev:w._m.rev});
    if(r.status===200)await afterFlow('Yayınlandı — herkese açık bağlantıda görünüyor');
    else if(r.status===409){toast(errMsg(r));await reload(true);}else toast(errMsg(r));
  },
  async rejectWeek(){
    const note=prompt('Reddetme nedeni (isteğe bağlı):');if(note===null)return;
    const w=cur();const r=await api('POST','/api/weeks/'+w.id+'/reject',{note});
    if(r.status===200)await afterFlow('Reddedildi');else toast(errMsg(r));
  },
  /* --- puanlama --- */
  async finalizeRate(){
    const w=cur(),R=ui.rate[w.id];if(!R||!R.admin)return;
    const overrides={};
    for(const x of R.admin.players){
      const raw=R.over[x.player_id];if(raw===undefined||raw==='')continue;
      const v=parseFloat(String(raw).replace(',','.'));if(isNaN(v))continue;
      const c=adminAvg(R,x.player_id);
      if(!c||Math.abs(Math.round(c.avg*10)/10-v)>1e-9)overrides[x.player_id]=clamp(v,0,10);
    }
    if(!confirm('Puanlar onaylanıp kesinleştirilsin mi? Kesinleşince üyeler artık puan değiştiremez ve kadro kurmada kullanılır.'))return;
    const r=await api('POST','/api/weeks/'+w.id+'/ratings/finalize',{exclude:Array.from(R.excl),overrides});
    if(r.status===200)await afterFlow('Puanlar kesinleşti');else toast(errMsg(r));
  },
  async reopenRate(){
    const w=cur();if(!confirm('Kesinleşen puanlar silinip oylama yeniden açılsın mı?'))return;
    const r=await api('POST','/api/weeks/'+w.id+'/ratings/reopen',{});
    if(r.status===200)await afterFlow('Puanlama yeniden açıldı');else toast(errMsg(r));
  },
  async stat(el){
    const w=cur();if(w._m.rst==='final'&&!isAdmin())return;
    const id=el.dataset.id,k=el.dataset.k,d=+el.dataset.d;
    const st=w._m.stats[id]||(w._m.stats[id]={g:0,a:0});
    st[k]=clamp((st[k]||0)+d,0,30);
    const out={goals:st.g||0,assists:st.a||0};
    if(!out.goals&&!out.assists)delete w._m.stats[id];
    render();
    const r=await api('PUT','/api/weeks/'+w.id+'/result',{stats:{[id]:out}});
    if(r.status!==200){toast(errMsg(r));await reload(true);}
  },
  async motmPng(){try{HSP.download(await HSP.pngBlob($('#motmcard'),1080,1350),'haftanin-oyuncusu-'+cur().date+'.png');}catch(e){toast('Resim oluşturulamadı');}},
  async motmShare(){try{const d=motmData(cur()),r=await HSP.sharePNG($('#motmcard'),'haftanin-oyuncusu-'+cur().date+'.png','🏆 Haftanın oyuncusu: '+d.name,1080,1350);if(r==='downloaded')toast('Resim indirildi');}catch(e){toast('Resim oluşturulamadı');}},
  motmMsg(){const w=cur(),d=motmData(w);if(!d)return;const t='🏆 *Haftanın oyuncusu — '+HSP.dayName(w.date)+' '+fmtDate(w.date)+'*\n\n⭐ *'+d.name+'*'+(d.teamName?' ('+d.teamName+')':'')+'\nPuan: '+(d.value==null?'–':r1(d.value))+(d.goals?' · Gol: '+d.goals:'')+(d.assists?' · Asist: '+d.assists:'')+'\n\n🔗 '+location.origin+'/?hafta='+w.id;window.open(HSP.waLink(t),'_blank','noopener');},
  resultMsg(){window.open(HSP.waLink(resultText(cur())),'_blank','noopener');},
  async finalizeResult(){
    const w=cur();if(!confirm('Sonuç onaylansın mı? Üyeler artık değiştiremez; sezon istatistiklerine işlenir.'))return;
    const r=await api('POST','/api/weeks/'+w.id+'/result/finalize',{});
    if(r.status===200)await afterFlow('Sonuç onaylandı');else toast(errMsg(r));
  },
  async reopenResult(){
    const w=cur();const r=await api('POST','/api/weeks/'+w.id+'/result/reopen',{});
    if(r.status===200)await afterFlow('Sonuç yeniden açıldı');else toast(errMsg(r));
  },
  /* --- kullanıcılar --- */
  async addUser(){
    const username=($('#nuUser').value||'').trim();
    if(!username){toast('Kullanıcı adı gerekli');return;}
    const r=await api('POST','/api/users',{username,display_name:$('#nuName').value.trim(),password:$('#nuPass').value,role:$('#nuRole').value,player_id:$('#nuPlayer').value||null});
    if(r.status===201){ui.newPass={username:r.json.user.username,password:r.json.password};ui.users=null;render();}else toast(errMsg(r));
  },
  auditMore(){loadAudit(true);},
  async usrDelete(el){
    const u=(ui.users||[]).find(x=>x.id===el.dataset.id);if(!u)return;
    if(!confirm(u.display_name+' ('+u.username+') kalıcı olarak silinsin mi?\n\nOturumu, bildirim aboneliği, anket cevapları ve verdiği oylar silinir. Bu işlem geri alınamaz.'))return;
    const r=await api('DELETE','/api/users/'+u.id);
    if(r.status===200){ui.users=null;await afterFlow('Kullanıcı silindi');}else toast(errMsg(r));
  },
  // Toplu işlemler kullanıcı başına ayrı istekle yapılır (ücretsiz planda tek istekte çok sayıda şifre özeti hesaplanamaz)
  async bulkUsers(el){
    const v=el.dataset.v,ids=Array.from(ui.sel||[]).filter(id=>v==='pass'||id!==state.me.id);
    if(!ids.length){toast(v==='pass'?'Önce kullanıcı seç':'Kendi hesabın dışında kullanıcı seç');return;}
    const what={on:'etkinleştirilsin',off:'devre dışı bırakılsın',pass:'için yeni şifre üretilsin (eski şifreleri geçersiz olur)'}[v];
    if(!confirm(ids.length+' kullanıcı '+what+' mi?'))return;
    const out=[];let fail=0;
    for(const id of ids){
      const r=await api('PATCH','/api/users/'+id,v==='pass'?{generate:true}:{active:v==='on'});
      if(r.status!==200){fail++;continue;}
      if(v==='pass')out.push({username:r.json.user.username,display:r.json.user.display_name,password:r.json.password});
    }
    if(out.length)ui.passList=out;
    ui.sel=new Set();ui.users=null;ui.newPass=null;
    await afterFlow((ids.length-fail)+' kullanıcı güncellendi'+(fail?', '+fail+' hata':''));
  },
  async bulkCreate(){
    await flush();
    const ps=unlinkedPlayers();if(!ps.length)return;
    if(!confirm(ps.length+' oyuncu için kullanıcı açılsın mı?\n\n'+ps.map(p=>p.name).join(', ')+'\n\nKullanıcı adları addan türetilir, şifreler bir kez gösterilir.'))return;
    const taken=new Set((ui.users||[]).map(u=>u.username.toLowerCase())),out=[];let fail=0;
    for(const p of ps){
      const r=await api('POST','/api/users',{username:slugUser(p.name,taken),display_name:p.name,role:'member',player_id:p.id});
      if(r.status===201)out.push({username:r.json.user.username,display:p.name,password:r.json.password});else fail++;
      toast('Kullanıcılar açılıyor… '+out.length+'/'+ps.length);
    }
    ui.passList=out;ui.users=null;ui.newPass=null;
    await afterFlow(out.length+' kullanıcı açıldı'+(fail?', '+fail+' hata':''));
  },
  async copyPassList(){
    const t=(ui.passList||[]).map(x=>(x.display||x.username)+' — kullanıcı adı: '+x.username+' — şifre: '+x.password).join('\n');
    try{await navigator.clipboard.writeText(t);toast('Şifre listesi kopyalandı');}catch(e){toast('Kopyalanamadı; listeden elle seç');}
  },
  clearPassList(){ui.passList=null;render();},
  async usrReset(el){
    const r=await api('PATCH','/api/users/'+el.dataset.id,{generate:true});
    if(r.status===200){ui.newPass={username:r.json.user.username,password:r.json.password};ui.users=null;render();}else toast(errMsg(r));
  }
};
const C={
  usrSel(el){const s=ui.sel||(ui.sel=new Set());if(el.checked)s.add(el.dataset.id);else s.delete(el.dataset.id);render();},
  usrSelAll(el){ui.sel=new Set(el.checked?(ui.users||[]).map(u=>u.id):[]);render();},
  pushPref(el){NT.pref(el.dataset.k,el.checked);},
  style(el){state.settings.show.style=el.value;savePrefs();renderMain();},
  logoFile(el){const f=el.files[0];el.value='';if(f)setLogo(f,ui.logoT||0);},
  photoFile(el){const f=el.files[0];el.value='';if(f)openCrop(f,ui.photoId);},
  weekSel(el){state.cur=el.value;savePrefs();render();},
  weekDate(el){if(!el.value)return;cur().date=el.value;save();render();},
  teamSize(el){setTeamSize(+el.dataset.t,+el.value);save();render();},
  pattern(el){state.settings.teams[+el.dataset.t].pattern=el.value;save();render();},
  ratingMode(el){state.settings.ratingMode=el.value;savePrefs();render();},
  benchMode(el){state.settings.benchMode=el.value;savePrefs();},
  show(el){state.settings.show[el.dataset.k]=el.checked;savePrefs();renderMain();},
  slot(el){assignPlayer(+el.dataset.t,+el.dataset.i,el.value||null);renderMain();},
  async pollVote(el){
    const w=cur();const r=await api('PUT','/api/weeks/'+w.id+'/motm-vote',{player_id:el.value||null});
    if(r.status===200)await afterFlow(el.value?'Oyun kaydedildi':'Oyun geri alındı');else{toast(errMsg(r));await reload(true);}
  },
  async motmPick(el){
    const w=cur();const r=await api('PUT','/api/weeks/'+w.id+'/motm',{player_id:el.value||null});
    if(r.status===200)await afterFlow('Haftanın oyuncusu güncellendi');else toast(errMsg(r));
  },
  async resScore(el){
    const w=cur();w.score[el.dataset.k]=el.value.trim();
    const r=await api('PUT','/api/weeks/'+w.id+'/result',{score:{a:w.score.a,b:w.score.b}});
    if(r.status!==200){toast(errMsg(r));await reload(true);}else{renderHeader();}
  },
  async resNote(el){
    const w=cur();w.note=el.value;
    const r=await api('PUT','/api/weeks/'+w.id+'/result',{note:w.note});
    if(r.status!==200){toast(errMsg(r));await reload(true);}
  },
  plName(el){const p=pl(el.dataset.id),n=el.value.trim();if(n)p.name=n;else el.value=p.name;save();},
  plNum(el){pl(el.dataset.id).num=el.value.trim()||null;save();},
  plNick(el){pl(el.dataset.id).nick=el.value.trim();save();render();},
  plFoot(el){pl(el.dataset.id).foot=el.value;save();render();},
  plHeight(el){const v=parseInt(el.value,10);pl(el.dataset.id).height=(v>=120&&v<=230)?v:null;save();render();},
  plBio(el){pl(el.dataset.id).bio=el.value.trim().slice(0,200);save();render();},
  season(el){ui.season=el.value;render();},
  cmpSel(el){(ui.cmp=ui.cmp||{a:'',b:''})[el.dataset.k]=el.value;render();},
  plBase(el){const v=parseFloat(String(el.value).replace(',','.'));pl(el.dataset.id).base=isNaN(v)?null:clamp(v,0,10);save();},
  plActive(el){const p=pl(el.dataset.id);p.active=el.checked;if(el.checked&&p.guest){p.guest=false;save();render();return;}save();},
  setNum(el){
    if(!isAdmin())return;
    const v=parseFloat(el.value),k=el.dataset.k,S=state.settings;
    if(isNaN(v))return;
    if(k==='lastN')S.lastN=clamp(Math.round(v),1,20);
    if(k==='decay')S.decay=clamp(v,0.5,1);
    if(k==='fallback')S.fallback=clamp(v,0,10);
    save();render();
  },
  title(el){state.settings.title=el.value||'HAFTANIN KADROSU';save();},
  pubStyle(el){state.settings.publicStyle=el.value;save();},
  mVenue(el){state.settings.match.venue=el.value.trim()||'Spor salonu';save();},
  mDay(el){state.settings.match.weekday=+el.value;save();},
  mStart(el){if(el.value){state.settings.match.start=el.value;save();}},
  mEnd(el){if(el.value){state.settings.match.end=el.value;save();}},
  mMap(el){state.settings.match.mapUrl=el.value.trim();save();},
  selfRate(el){state.settings.allowSelfRating=el.checked;save();},
  async ballot(el){
    const w=cur(),R=ui.rate[w.id];if(!R||!R.ballot)return;
    const v=el.value===''?null:parseFloat(el.value);
    const r=await api('PUT','/api/weeks/'+w.id+'/ballot',{ratings:{[el.dataset.id]:v}});
    if(r.status===200){if(v===null)delete R.ballot.mine[el.dataset.id];else R.ballot.mine[el.dataset.id]=v;R.rev=API.rev;setTimeout(()=>{if(ui.tab==='puan'&&!uiBusy())render();},0);}
    else{toast(errMsg(r));R.rev=-1;render();}
  },
  excl(el){const R=ui.rate[cur().id];if(!R)return;if(el.checked)R.excl.delete(el.dataset.id);else R.excl.add(el.dataset.id);R.over={};render();},
  over(el){const R=ui.rate[cur().id];if(R)R.over[el.dataset.id]=el.value;},
  async usrRole(el){const r=await api('PATCH','/api/users/'+el.dataset.id,{role:el.value});if(r.status!==200)toast(errMsg(r));ui.users=null;render();},
  async usrPlayer(el){const r=await api('PATCH','/api/users/'+el.dataset.id,{player_id:el.value||null});if(r.status!==200)toast(errMsg(r));ui.users=null;render();},
  async usrActive(el){const r=await api('PATCH','/api/users/'+el.dataset.id,{active:el.checked});if(r.status!==200)toast(errMsg(r));ui.users=null;render();},
  importFile(el){
    const f=el.files[0];if(!f)return;
    const r=new FileReader();
    r.onload=async()=>{
      try{
        const s=JSON.parse(r.result);
        if(!s||!Array.isArray(s.players)||!Array.isArray(s.weeks))throw new Error('geçersiz');
        if(!confirm(s.players.length+' oyuncu ve '+s.weeks.length+' hafta içe aktarılsın mı? Mevcut kayıtlar değiştirilmez.'))return;
        const v2=s.v===2; // tam yedek: profil alanları, taslak/yayın ayrımı, sonuç, sayı/asist, haftanın oyuncusu
        const pay={v:v2?2:1,players:s.players.map(p=>Object.assign({id:p.id,name:p.name,num:p.num,pos:p.pos,base:p.base,active:p.active,photo:p.photo&&p.photo.length<=250000?p.photo:null},v2?{nick:p.nick,foot:p.foot,height:p.height,bio:p.bio,guest:p.guest}:{})),
          weeks:s.weeks.map(w=>Object.assign({id:w.id,date:w.date,attendees:w.attendees,cfg:w.cfg,slots:w.slots,custom:w.custom,score:w.score,note:w.note,ratings:w.ratings},v2?{draft:w.draft,published:w.published,result:w.result,result_status:w.result_status,rating_status:w.rating_status,rating_voters:w.rating_voters,stats:w.stats,motm:w.motm}:{})),settings:s.settings||null};
        let body=JSON.stringify(pay);
        if(body.length>1800000){pay.players.forEach(p=>p.photo=null);toast('Dosya büyük olduğu için fotoğraflar atlandı');}
        let res,np=0,nw=0;
        for(let i=0;i<30;i++){ // büyük yedek parça parça işlenir (ücretsiz plan sorgu sınırı); var olanlar atlanır
          res=await api('POST','/api/import',pay);
          if(res.status!==200)break;
          np+=res.json.players;nw+=res.json.weeks;
          if(!res.json.more)break;
          toast('İçe aktarılıyor… '+nw+' hafta');
        }
        if(res.status===200){await reload(true);toast('İçe aktarıldı: '+np+' oyuncu, '+nw+' hafta');}else toast(errMsg(res));
      }catch(e){toast('Dosya okunamadı: geçerli bir yedek değil');}
      el.value='';
    };
    r.readAsText(f);
  }
};
const I={
  teamName(el){if(!isAdmin())return;const t=+el.dataset.t;state.settings.teams[t].name=el.value||('Takım '+TK[t]);save();refreshTeamVisuals(t);renderMain();},
  teamColor(el){if(!isAdmin())return;const t=+el.dataset.t;state.settings.teams[t][el.dataset.k]=el.value;save();refreshTeamVisuals(t);renderMain();}
};

// Eylemi çalıştırır; eşzamansız eylem ağ hatasıyla reddedilirse (çevrimdışı vb.) kullanıcıya söyler.
function runAct(fn,el,e){
  try{const r=fn(el,e);if(r&&typeof r.catch==='function')r.catch(err=>{console.error(err);toast(navigator.onLine===false?'Çevrimdışısın — bağlantı gelince tekrar dene':'İşlem tamamlanamadı, tekrar dene');});}
  catch(err){console.error(err);toast('Beklenmeyen bir hata oluştu');}
}
document.addEventListener('click',e=>{
  const el=e.target.closest&&e.target.closest('[data-act]');
  if(el&&A[el.dataset.act]){runAct(A[el.dataset.act],el,e);return;}
  if(!e.target.closest('#pop')&&!e.target.closest('.tok'))closePop();
});
document.addEventListener('change',e=>{const el=e.target.closest&&e.target.closest('[data-chg]');if(el&&C[el.dataset.chg])runAct(C[el.dataset.chg],el,e);});
document.addEventListener('input',e=>{const el=e.target.closest&&e.target.closest('[data-inp]');if(el&&I[el.dataset.inp])runAct(I[el.dataset.inp],el,e);});
window.addEventListener('unhandledrejection',e=>{console.error(e.reason);});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){closePop();if(!$('#crop').hidden)closeCrop();}
  // düğme olmayan tıklanabilir öğeler (sıralama başlıkları) klavyeyle de çalışsın
  if((e.key==='Enter'||e.key===' ')&&e.target.matches&&e.target.matches('th[data-act]')&&A[e.target.dataset.act]){e.preventDefault();runAct(A[e.target.dataset.act],e.target,e);}
  if(e.key==='Enter'&&e.target.dataset&&e.target.dataset.enter&&A[e.target.dataset.enter]){e.preventDefault();A[e.target.dataset.enter](e.target);}
  if(e.key==='Enter'&&e.target.id&&(e.target.id==='lgUser'||e.target.id==='lgPass')){e.preventDefault();doLogin();}
});
document.addEventListener('toggle',e=>{const d=e.target;if(d&&d.tagName==='DETAILS'&&d.dataset.key)ui.open[d.dataset.key]=d.open;},true);
document.addEventListener('visibilitychange',()=>{if(document.hidden)return;if(!state&&init.offline)init();else poll();});
window.addEventListener('online',()=>{if(!state){if(init.offline)init();return;}if(API.dirty)push();else poll();});
window.addEventListener('hs-pwa',()=>{if(state&&ui.tab==='ayar')render();});
window.addEventListener('hashchange',()=>{if(state&&location.hash.length>1){openHash();render();}});
$('#lgBtn').onclick=doLogin;

window.__basketbol={get state(){return state;},get api(){return API;},reload,flush,render,computeScores,autoBuild};
init();
