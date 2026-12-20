/* Basketbol Planlayıcı — Saha sekmesi: başlık, yan panel, katılım anketi, onay çubuğu
   Derleme adımı yok: dosyalar app.html içinde sırayla <script> ile yüklenir ve aynı genel (global) kapsamı paylaşır.
   Sıra: core → lineup → view-saha → view-stats → view-admin → main. Çizim: pitch.js (HSP), istatistik: stats.js (HSS). */
'use strict';
/* ================= Görünümler ================= */
function activePlayers(){return state.players.filter(p=>p.active!==false).sort(byName);}
function poolForWeek(w){
  const ids=new Set(activePlayers().map(p=>p.id));
  w.attendees.forEach(id=>ids.add(id));
  return Array.from(ids).map(pl).filter(Boolean).sort(byName);
}
const TABS=()=>[['saha','🏀','Saha'],['oyuncu','👥','Oyuncular'],['puan','⭐','Maç sonu'],['sira','🏆','Sıralama'],['gecmis','📈','Geçmiş'],['ayar','⚙️','Ayarlar']].concat(isAdmin()?[['yonet','🛡','Yönetim']]:[]);
function renderHeader(){
  $('#tabs').innerHTML=TABS().map(([k,i,l])=>'<button class="'+(ui.tab===k?'on':'')+'"'+(ui.tab===k?' aria-current="page"':'')+' data-act="tab" data-v="'+k+'"><span class="ti">'+i+'</span><span class="tl">'+l+'</span></button>').join('');
  const w=cur();
  $('#weekbar').innerHTML='<select data-chg="weekSel" title="Hafta" aria-label="Hafta">'+weeksSorted().reverse().map(x=>'<option value="'+x.id+'" '+(x.id===w.id?'selected':'')+'>'+fmtDate(x.date)+(x._m.status==='published'?' ✓':(x._m.status==='pending'?' ⏳':''))+(x.score.a!==''&&x.score.b!==''?' · '+esc(x.score.a)+'-'+esc(x.score.b):'')+'</option>').join('')+'</select>'
    +'<input type="date" value="'+w.date+'" data-chg="weekDate" aria-label="Haftanın tarihi" title="'+(w._m.published&&!isAdmin()?'Yayınlanmış haftanın tarihini yalnızca yönetici değiştirebilir':'Haftanın tarihi')+'"'+(w._m.published&&!isAdmin()?' disabled':'')+'>'
    +'<button class="btn pri" data-act="newWeek">+ Yeni hafta</button>'
    +(isAdmin()?'<button class="btn dng" data-act="delWeek" title="Bu haftayı sil" aria-label="Bu haftayı sil">🗑</button>':'');
  const who=$('#who');who.textContent=state.me.display_name+(isAdmin()?' 🛡':'');who.title=state.me.player_id&&pl(state.me.player_id)?'Profilim':'Hesabım';
}
function refreshChrome(){
  if(!state)return;
  const bar=$('#apvBar');if(bar&&ui.tab==='saha')bar.innerHTML=approvalBar(cur());
}
function details(key,title,body,extra){
  const open=ui.open[key]!==false;
  return '<details class="card" data-key="'+key+'" '+(open?'open':'')+'><summary>'+title+(extra||'')+'</summary><div class="body">'+body+'</div></details>';
}
function teamBlock(t){
  const w=cur(),ts=state.settings.teams[t],size=w.cfg.sizes[t],f=w.cfg.formations[t];
  const list=FORMATIONS[size],note=(list.find(x=>x[0]===f)||[])[1]||'';
  return '<div class="tblock"><div class="trow"><span class="tdot" data-t="'+t+'" style="background:'+ts.color+'"></span><input class="txt" value="'+esc(ts.name)+'" data-inp="teamName" data-t="'+t+'"'+dis()+'></div>'
   +'<label class="lbl">Sahadaki oyuncu sayısı</label><select class="sel" data-chg="teamSize" data-t="'+t+'">'+SIZES.map(n=>'<option '+(n===size?'selected':'')+'>'+n+'</option>').join('')+'</select>'
   +'<div class="lbl">Önerilen dizilişler (guard-forvet-pivot)</div><div class="chips">'
   +list.map((x,i)=>'<button class="chip '+(x[0]===f?'on':'')+'" data-act="setFormation" data-t="'+t+'" data-f="'+x[0]+'" title="'+esc(x[1])+'">'+x[0]+(i===0?' ★':'')+'</button>').join('')
   +'</div><div class="hint">'+esc(f)+' — '+esc(note)+'</div></div>';
}
function colorBlock(t){
  const s=state.settings.teams[t];
  return '<div class="tblock"><div class="trow"><span class="tdot" data-t="'+t+'" style="background:'+s.color+'"></span><b data-lbl="'+t+'">'+esc(s.name)+'</b><span class="jprev" data-t="'+t+'">'+jerseyIcon(s.color,s.color2,s.pattern,34)+'</span></div>'
   +'<div class="lbl">Hazır formalar</div><div class="presets">'+PRESETS.map((p,i)=>'<button class="pst" data-act="preset" data-t="'+t+'" data-i="'+i+'" title="'+esc(p.n)+'">'+jerseyIcon(p.c,p.c2,p.p,28)+'</button>').join('')+'</div>'
   +'<div class="colors">'+[['color','Forma'],['color2','2. renk'],['num','Numara'],].map(([k,l])=>'<label>'+l+'<input type="color" value="'+s[k]+'" data-inp="teamColor" data-t="'+t+'" data-k="'+k+'"></label>').join('')+'</div>'
   +'<label class="lbl">Desen</label><select class="sel" data-chg="pattern" data-t="'+t+'">'+PATTERNS.map(([v,l])=>'<option value="'+v+'" '+(s.pattern===v?'selected':'')+'>'+l+'</option>').join('')+'</select>'
   +'<div class="lbl">Takım logosu</div><div class="logorow"><span class="logoprev">'+(s.logo?'<img src="'+s.logo+'" alt="">':'—')+'</span><button class="btn sm" data-act="logoPick" data-t="'+t+'">Logo yükle</button>'+(s.logo?'<button class="btn sm dng" data-act="logoDel" data-t="'+t+'">Kaldır</button>':'')+'</div></div>';
}
function renderSide(){
  const w=cur(),S=state.settings,n=w.cfg.teams,act=poolForWeek(w);
  let h=details('teams','Takımlar ve diziliş',
    '<div class="seg"><button class="'+(n===1?'on':'')+'" data-act="setTeams" data-v="1">1 takım</button><button class="'+(n===2?'on':'')+'" data-act="setTeams" data-v="2">2 takım</button></div>'
    +teamBlock(0)+(n===2?teamBlock(1):''));
  h+=details('att','Bu hafta gelenler (geniş kadro)',
    (act.length?'<div class="chips">'+act.map(p=>'<button class="chip '+(w.attendees.includes(p.id)?'on':'off')+'" aria-pressed="'+w.attendees.includes(p.id)+'" data-act="toggleAtt" data-id="'+p.id+'">'+esc(p.name)+'</button>').join('')+'</div>':'<div class="hint">Henüz oyuncu yok. “Oyuncular” sekmesinden ekleyin.</div>')
    +'<div class="row2"><button class="btn sm" data-act="attAll">Herkes geldi</button><button class="btn sm" data-act="attNone">Hiç kimse</button></div>'
    +'<div class="addrow"><input class="txt" id="guestName" aria-label="Misafir oyuncu adı" placeholder="Misafir oyuncu adı" data-enter="addGuest"><button class="btn" data-act="addGuest">Ekle</button></div>'
    +'<div class="hint">Gelmeyenleri soluk, gelenleri dolu gösterir. Sadece gelenler kadroya girer. Misafir oyuncu yalnızca bu haftada görünür; kalıcı olsun istersen Oyuncular sekmesinde “Geniş kadro” kutusunu işaretle.</div>',
    ' <span class="badge">'+w.attendees.length+'/'+act.length+'</span>');
  h+=details('auto','Otomatik kadro (geçmiş puanlara göre)',
    '<label class="lbl">Puan ölçütü</label><select class="sel" data-chg="ratingMode">'
    +[['weighted','Ağırlıklı (son haftalar daha önemli)'],['last','Son '+S.lastN+' hafta ortalaması'],['avg','Tüm zamanlar ortalaması']].map(([v,l])=>'<option value="'+v+'" '+(S.ratingMode===v?'selected':'')+'>'+l+'</option>').join('')+'</select>'
    +'<label class="lbl">Gelenler kadrodan fazlaysa</label><select class="sel" data-chg="benchMode">'
    +[['auto','Otomatik (1 takım: en iyiler, 2 takım: rastgele)'],['best','En yüksek puanlılar oynasın'],['random','Rastgele seç']].map(([v,l])=>'<option value="'+v+'" '+(S.benchMode===v?'selected':'')+'>'+l+'</option>').join('')+'</select>'
    +'<div class="row2"><button class="btn pri" data-act="autoBalance">⚖️ Puana göre kur</button><button class="btn" data-act="autoRandom">🎲 Rastgele</button><button class="btn dng" data-act="clearLineup">Temizle</button></div>'
    +'<div class="hint">'+(n===2?'İki takım, ortalama puanları birbirine en yakın olacak şekilde ve guard/forvet/pivot tercihleri dengelenerek kurulur. Tekrar basarsan farklı bir dengeli ihtimal çıkar.':'En yüksek puanlı oyuncular seçilip pozisyon tercihlerine göre yerleştirilir.')+' Sonrasında tokenları sürükleyebilir veya tıklayıp oyuncu değiştirebilirsin. Puanlar yöneticinin onayladığı haftalık ortalamalardan gelir.</div>');
  if(isAdmin())h+=details('colors','Forma renkleri ve logo (yönetici)',colorBlock(0)+(n===2?colorBlock(1):''));
  h+=details('view','Görünüm (sadece bu cihazda)',
    '<label class="lbl" style="margin-top:0">Saha görünümü</label><select class="sel" data-chg="style">'
    +[['jersey','Forma (parke saha)'],['card-blue','Fotoğraf kartı (mavi saha)'],['card-green','Fotoğraf kartı (parke saha)']].map(([v,l])=>'<option value="'+v+'" '+((S.show.style||'jersey')===v?'selected':'')+'>'+l+'</option>').join('')+'</select>'
    +'<div class="hint" style="margin-bottom:6px">Fotoğraf eklemek için Oyuncular sekmesinde oyuncunun yuvarlağına tıkla. Herkese açık sayfadaki görünümü yönetici “Yönetim” sekmesinden seçer.</div>'
    +[['names','İsimleri göster'],['nums','Forma numaralarını göster'],['ratings','Puan rozetini göster']].map(([k,l])=>'<label class="chk"><input type="checkbox" data-chg="show" data-k="'+k+'" '+(S.show[k]?'checked':'')+'> '+l+'</label>').join(''));
  $('#side').innerHTML=h;
}
function teamCard(t,w,scores,loc){
  if(t>=w.cfg.teams)return '';
  const ts=state.settings.teams[t],lay=wLayout(w,t),ids=w.slots[tk(t)];
  const placed=ids.filter(Boolean),avg=placed.length?placed.reduce((s,id)=>s+scores[id].v,0)/placed.length:null;
  const cands=w.attendees.map(pl).filter(Boolean).sort(byName);
  let rows='';
  lay.forEach((sl,i)=>{
    const opts='<option value="">— boş —</option>'+cands.map(p=>{
      const l=loc[p.id];let tag='';
      if(l&&!(l.t===t&&l.i===i))tag=' ↔ '+esc(w.cfg.teams===2?state.settings.teams[l.t].name:'sahada');
      return '<option value="'+p.id+'" '+(ids[i]===p.id?'selected':'')+'>'+esc(p.name)+tag+'</option>';
    }).join('');
    rows+='<div class="srow"><span class="role r'+sl.role+'" title="'+ROLE_NAMES[sl.role]+'">'+sl.role+'</span><select data-chg="slot" data-t="'+t+'" data-i="'+i+'">'+opts+'</select><span class="rt">'+(ids[i]?r1(scores[ids[i]].v):'')+'</span></div>';
  });
  return '<div class="card"><div class="ch" style="cursor:default"><span class="tdot" style="background:'+ts.color+'"></span>'+esc(ts.name)+' <span class="badge">'+w.cfg.formations[t]+'</span><span class="meta">'+placed.length+'/'+lay.length+' oyuncu · ort. '+r1(avg)+'</span></div><div class="body">'+rows+'</div></div>';
}


/* --- Katılım anketi --- */
const RS=[['yes','✅','Geliyorum'],['maybe','🤔','Belki'],['no','❌','Gelmiyorum']];
function rsvpOf(w){return (state.rsvp||{})[w.id]||{};}
const weekCap=w=>w.cfg.teams===1?w.cfg.sizes[0]:w.cfg.sizes[0]+w.cfg.sizes[1];
/* "Geliyorum" diyenler cevap sırasına göre kontenjana girer; sığmayan ilk kişiden sonrası bekler (sunucudaki rsvpQueue ile aynı kural). */
function rsvpQueue(w){
  const R=rsvpOf(w),M=(state.rsvpMeta||{})[w.id]||{},cap=weekCap(w);
  const yes=(state.people||[]).filter(p=>R[p.id]==='yes').map(p=>({id:p.id,at:(M[p.id]||{}).at||0,g:(M[p.id]||{}).g||0})).sort((x,y)=>x.at-y.at||(x.id<y.id?-1:1));
  const inn=[],wait=[];let used=0,full=false,guests=0;
  for(const r of yes){if(!full&&used+1+r.g<=cap){inn.push(r.id);used+=1+r.g;guests+=r.g;}else{full=true;wait.push(r.id);}}
  return {in:inn,wait,used,cap,guests,g:id=>(M[id]||{}).g||0};
}
function rsvpCard(w){
  const R=rsvpOf(w),me=state.me.id,ppl=state.people||[],my=R[me]||null,a=isAdmin(),Q=rsvpQueue(w);
  const by=s=>ppl.filter(p=>R[p.id]===s),none=ppl.filter(p=>!R[p.id]);
  const gtag=p=>Q.g(p.id)?' +'+Q.g(p.id):'';
  const nm=l=>l.length?l.map(p=>esc(p.display_name)+(R[p.id]==='yes'?gtag(p):'')).join(', '):'–';
  const inL=Q.in.map(id=>ppl.find(p=>p.id===id)),waitL=Q.wait.map(id=>ppl.find(p=>p.id===id));
  let h='<div class="row2" style="margin-top:0">'+RS.map(([k,i,l])=>'<button class="btn '+(my===k?'pri':'')+'" aria-pressed="'+(my===k)+'" data-act="rsvp" data-s="'+k+'">'+i+' '+l+'</button>').join('')+'</div>';
  if(my==='yes'){
    const wp=Q.wait.indexOf(me);
    h+='<div class="approve '+(wp>=0?'wait':'ok')+'" style="margin-top:10px"><span>'+(wp>=0?'⏳ Kontenjan dolu — bekleme listesinde <b>'+(wp+1)+'.</b> sıradasın. Yer açılınca haber veririz.':'✅ Kadrodasın.')+'</span></div>'
      +'<div class="srow" style="margin-top:6px"><span class="nmcol">Misafir getiriyorum</span>'+[0,1,2,3].map(n=>'<button class="chip '+(Q.g(me)===n?'on':'')+'" aria-pressed="'+(Q.g(me)===n)+'" aria-label="'+n+' misafir" data-act="rsvpGuests" data-n="'+n+'">'+(n?'+'+n:'Yok')+'</button>').join('')+'</div>';
  }
  if(a){
    h+='<div style="margin-top:10px">'+ppl.map(p=>'<div class="srow"><span class="nmcol">'+esc(p.display_name)+(R[p.id]==='yes'?(gtag(p)?' <span class="badge">'+gtag(p).trim()+' misafir</span>':'')+(Q.wait.includes(p.id)?' <span class="badge">bekleme '+(Q.wait.indexOf(p.id)+1)+'</span>':''):'')+'</span>'+RS.map(([k,i,l])=>'<button class="chip '+(R[p.id]===k?'on':'')+'" title="'+l+'" aria-label="'+esc(p.display_name)+': '+l+'" aria-pressed="'+(R[p.id]===k)+'" data-act="rsvp" data-s="'+k+'" data-u="'+p.id+'">'+i+'</button>').join('')+'</div>').join('')+'</div>';
  }else{
    h+='<div class="hint" style="margin-top:10px">✅ <b>'+inL.length+'</b> kadroda: '+nm(inL)+(waitL.length?'<br>⏳ <b>'+waitL.length+'</b> bekleme listesinde: '+waitL.map((p,i)=>(i+1)+'. '+esc(p.display_name)+gtag(p)).join(', '):'')+'<br>🤔 <b>'+by('maybe').length+'</b> belki: '+nm(by('maybe'))+'<br>❌ <b>'+by('no').length+'</b> gelmiyor: '+nm(by('no'))+'<br>❔ <b>'+none.length+'</b> cevap yok: '+nm(none)+'</div>';
  }
  h+='<div class="row2"><button class="btn" data-act="rsvpApply" title="Geliyorum diyenleri yoklamaya ekler, Gelmiyorum diyenleri çıkarır">⬇ Yoklamaya aktar</button><button class="btn" data-act="rsvpInvite">💬 Davet mesajı</button></div>'
    +'<div class="hint">Cevabını istediğin zaman değiştirebilirsin; aynı düğmeye tekrar basarsan cevabın silinir. Kontenjan ('+Q.cap+' kişi) dizilişteki oyuncu sayısıdır; dolunca sonraki “Geliyorum”lar cevap sırasıyla bekleme listesine girer, biri vazgeçince sıradaki otomatik yükselir. “Yoklamaya aktar” yalnızca kontenjana giren ve kullanıcısı bir oyuncuyla eşleşmiş kişileri ekler; misafirleri “Bu hafta gelenler”den “Misafir oyuncu” olarak ekle.</div>';
  return details('rsvp','🗳 Katılım anketi',h,' <span class="badge">'+Q.used+'/'+Q.cap+(Q.wait.length?' · '+Q.wait.length+' bekliyor':'')+'</span>');
}
function inviteText(w){
  const m=state.settings.match,R=rsvpOf(w),ppl=state.people||[];
  const by=s=>ppl.filter(p=>R[p.id]===s).map(p=>p.display_name);
  let t='🏀 *Basketbol — '+HSP.dayName(w.date)+' '+fmtDate(w.date)+'*\n';
  if(m){t+='🕖 '+m.start+'–'+m.end+'\n📍 '+m.venue+'\n';if(m.mapUrl)t+=m.mapUrl+'\n';}
  t+='\nGeliyor musun? Uygulamadan cevapla: '+location.origin+'/app.html\n';
  const y=by('yes'),mb=by('maybe'),no=by('no'),none=ppl.filter(p=>!R[p.id]).length;
  const Q=rsvpQueue(w),nmOf=id=>personName(id)+(Q.g(id)?' +'+Q.g(id):'');
  t+='\n✅ '+Q.used+'/'+Q.cap+(Q.in.length?': '+Q.in.map(nmOf).join(', '):'')+(Q.wait.length?'\n⏳ Bekleme listesi: '+Q.wait.map((id,i)=>(i+1)+'. '+nmOf(id)).join(', '):'')+'\n🤔 '+mb.length+(mb.length?': '+mb.join(', '):'')+'\n❌ '+no.length+'\n⏳ '+none+' kişi cevap vermedi';
  return t;
}

/* --- Kullanıcı–oyuncu eşleştirme --- */
const freePlayers=()=>state.players.filter(p=>!p.guest&&!(state.people||[]).some(u=>u.player_id===p.id)).sort(byName);
// where: 'saha' (ilk girişte üstte, "Sonra" ile kapatılabilir) | 'ayar' (her zaman görünür)
function claimCard(where){
  const me=state.me;
  if(me.player_id&&pl(me.player_id))return '';
  if(me.claim&&pl(me.claim))return '<div class="approve wait"><span>⏳ <b>'+esc(pl(me.claim).name)+'</b> için eşleştirme isteğin yönetici onayı bekliyor.</span><span class="abtn"><button class="btn sm" data-act="claimCancel">Vazgeç</button></span></div>';
  if(where==='saha'&&lsGet('hs_claim_later')==='1')return '';
  const free=freePlayers();
  if(!free.length)return where==='ayar'?'<div class="hint">Eşleşecek boş oyuncu yok. Önce Oyuncular sekmesinden kendini ekle, sonra buradan seç.</div>':'';
  return '<div class="card claim"><div class="ch" style="cursor:default">👤 Sen hangi oyuncusun?</div><div class="body">'
    +'<div class="hint" style="margin:0 0 8px">Kendi oyuncunu seç'+(isAdmin()?'.':'; yönetici onaylayınca')+' profil sayfan açılır, katılım cevabın yoklamaya işlenir ve kendine puan vermen engellenir.</div>'
    +'<div class="addrow"><select class="sel" id="claimSel" aria-label="Oyuncun"><option value="">— seç —</option>'+free.map(p=>'<option value="'+p.id+'">'+esc(p.name)+(p.num!=null&&p.num!==''?' #'+esc(p.num):'')+'</option>').join('')+'</select><button class="btn pri" data-act="claimSend">Bu benim</button></div>'
    +(where==='saha'?'<div class="row2"><button class="btn sm" data-act="claimLater">Sonra</button></div><div class="hint">Listede yoksan Oyuncular sekmesinden kendini ekleyip tekrar gel. Bu kartı Ayarlar → Hesabım’da da bulursun.</div>':'')
    +'</div></div>';
}
function claimsBar(){
  const n=isAdmin()?(state.claims||[]).length:0;
  return n?'<div class="approve wait"><span>👤 <b>'+n+'</b> eşleştirme isteği onay bekliyor</span><span class="abtn"><button class="btn sm pri" data-act="tab" data-v="yonet">Yönetim’e git</button></span></div>':'';
}
function claimsAdminCard(){
  const cl=state.claims||[];
  return '<div class="card"><div class="ch" style="cursor:default">Eşleştirme istekleri <span class="badge">'+cl.length+'</span></div><div class="body">'
    +(cl.length?cl.map(x=>'<div class="srow"><span class="nmcol"><b>'+esc(personName(x.user_id))+'</b> → '+esc((pl(x.player_id)||{name:'(silinmiş oyuncu)'}).name)+'</span><button class="btn sm pri" data-act="claimApprove" data-u="'+x.user_id+'">Onayla</button><button class="btn sm dng" data-act="claimReject" data-u="'+x.user_id+'">Reddet</button></div>').join('')
      :'<div class="hint">Bekleyen istek yok. Oyuncusu olmayan üyeler girişte kendi oyuncularını seçer; istek buraya düşer.</div>')
    +'</div></div>';
}

/* --- Onay durumu çubuğu --- */
function statusInfo(w){
  const m=w._m,pub=!!m.published;
  if(m.status==='published')return {cls:'ok',txt:'✅ Yayında — bağlantıyı bilen herkes görebilir'};
  if(m.status==='pending')return {cls:'wait',txt:'⏳ Yönetici onayı bekliyor'+(m.by?' (gönderen: '+esc(personName(m.by))+')':'')};
  if(m.status==='rejected')return {cls:'bad',txt:'↩️ Reddedildi'+(m.note?': '+esc(m.note):'')+' — düzeltip tekrar gönderebilirsin'};
  return {cls:'draft',txt:pub?'✏️ Yayındakinden farklı taslak (yayındaki kadro hâlâ görünür)':'✏️ Taslak — henüz yayınlanmadı'};
}
function approvalBar(w){
  const m=w._m,a=isAdmin(),mine=m.by===state.me.id,s=statusInfo(w);
  let b='';
  if(m.status!=='published'){
    if(a){b+='<button class="btn pri sm" data-act="approveWeek">Yayınla</button>';if(m.status==='pending')b+='<button class="btn sm dng" data-act="rejectWeek">Reddet</button>';}
    else if(m.status==='pending'){if(mine)b+='<button class="btn sm" data-act="withdrawWeek">Geri çek</button>';}
    else b+='<button class="btn pri sm" data-act="submitWeek">Onaya gönder</button>';
  }
  if(m.published)b+='<button class="btn sm" data-act="copyLink" title="Herkese açık bağlantıyı kopyala">🔗 Bağlantı</button>';
  return '<div class="approve '+s.cls+'"><span>'+s.txt+'</span><span class="abtn">'+b+'</span></div>';
}
function prevMotm(w){
  const ws=weeksSorted(),i=ws.findIndex(x=>x.id===w.id);
  for(let k=i-1;k>=0;k--)if(ws[k]._m.motm&&pl(ws[k]._m.motm.player_id))return {pid:ws[k]._m.motm.player_id,week:ws[k]};
  return null;
}
function awardLine(w){
  const a=prevMotm(w);if(!a)return '';
  return '<div class="approve matchbar" style="margin-bottom:12px"><span>🏆 <b>Geçen haftanın oyuncusu:</b> '+esc(pl(a.pid).name)+' <small class="hint">('+fmtDate(a.week.date)+')</small></span></div>';
}
function pitchSVG(w,scores){
  const a=prevMotm(w);
  return HSP.pitchSVG(w,{award:a?a.pid:null,teams:state.settings.teams,title:state.settings.title,show:state.settings.show,scores,player:id=>pl(id)||{id,name:'?',num:null,photo:null}});
}
function matchInfo(){
  const m=state.settings.match;if(!m)return '';
  return '<div class="approve matchbar"><span><b>'+esc(HSP.matchLine(m))+'</b> · 📍 '+(m.mapUrl?'<a href="'+esc(m.mapUrl)+'" target="_blank" rel="noopener">'+esc(m.venue)+'</a>':esc(m.venue))+'</span><span class="cd" id="cd">'+esc(HSP.countdownText(m))+'</span></div>';
}
setInterval(()=>{const c=document.getElementById('cd');if(c&&state&&state.settings.match)c.textContent=HSP.countdownText(state.settings.match);},30000);
function renderMain(){
  closePop();
  const w=cur(),scores=computeScores(w.attendees,w.id),loc=locMap(w);
  let h=matchInfo()+claimsBar()+claimCard('saha')+awardLine(w)+'<div id="apvBar">'+approvalBar(w)+'</div>'+rsvpCard(w);
  if(!state.players.length){
    h+='<div class="card"><div class="empty"><h3>Henüz oyuncu yok</h3>Oyuncular sekmesinden ekleyebilirsin.<div class="row2" style="justify-content:center;margin-top:12px"><button class="btn pri" data-act="tab" data-v="oyuncu">Oyuncu ekle</button></div></div></div>';
  }
  h+='<div class="pitch-card"><div class="pitch-wrap">'+pitchSVG(w,scores)+'</div><div class="tools"><button class="btn" data-act="resetPos">↺ Konumlar</button><button class="btn" data-act="png">🖼 PNG</button><button class="btn" data-act="share">📤 Paylaş</button><button class="btn" data-act="copyText">📋 Kopyala</button><button class="btn" data-act="whatsapp">💬 WhatsApp</button>'
    +(w.cfg.teams===2?'<span class="meta" style="margin-left:auto;align-self:center">'+balanceText(w,scores)+'</span>':'')+'</div></div>';
  h+='<div class="lineups">'+teamCard(0,w,scores,loc)+teamCard(1,w,scores,loc)+'</div>';
  const bench=w.attendees.map(pl).filter(p=>p&&!loc[p.id]).sort(byName);
  h+='<div class="card"><div class="ch" style="cursor:default">Yedekler <span class="badge">'+bench.length+'</span></div><div class="body">'
    +(bench.length?'<div class="chips">'+bench.map(p=>'<button class="chip" data-act="benchPick" data-id="'+p.id+'" title="Boş bir yere yerleştir">'+esc(p.name)+' · '+r1(scores[p.id].v)+'</button>').join('')+'</div><div class="hint">Yedeğe tıklarsan ilk boş yere yerleşir.</div>':'<div class="hint">Yedek oyuncu yok.</div>')+'</div></div>';
  $('#mainCol').innerHTML=h;
}
function balanceText(w,scores){
  const av=t=>{const p=w.slots[tk(t)].filter(Boolean);return p.length?p.reduce((s,id)=>s+scores[id].v,0)/p.length:null;};
  const a=av(0),b=av(1);
  if(a==null||b==null)return '';
  return 'Güç ort.: '+r1(a)+' vs '+r1(b)+' (fark '+r1(Math.abs(a-b))+')';
}
