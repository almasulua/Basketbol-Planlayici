/* Basketbol Planlayıcı — Bildirimler, Ayarlar, Yönetim
   Derleme adımı yok: dosyalar app.html içinde sırayla <script> ile yüklenir ve aynı genel (global) kapsamı paylaşır.
   Sıra: core → lineup → view-saha → view-stats → view-admin → main. Çizim: pitch.js (HSP), istatistik: stats.js (HSS). */
'use strict';
/* --- Bildirimler (Web Push) --- */
const NT={
  supported:()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window,
  ios:()=>/iphone|ipad|ipod/i.test(navigator.userAgent)&&!(window.navigator.standalone||matchMedia('(display-mode: standalone)').matches),
  u8(b64){const p='='.repeat((4-b64.length%4)%4),s=(b64+p).replace(/-/g,'+').replace(/_/g,'/'),r=atob(s),o=new Uint8Array(r.length);for(let i=0;i<r.length;i++)o[i]=r.charCodeAt(i);return o;},
  async load(){
    const o={supported:NT.supported(),enabled:false,subscribed:false,prefs:null,perm:NT.supported()?Notification.permission:'denied',busy:false,ios:NT.ios()};
    try{
      const k=await api('GET','/api/push/key');o.enabled=!!(k.json&&k.json.enabled);o.key=k.json&&k.json.key;
      if(o.supported&&o.enabled){
        const reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription();
        if(sub){const st=await api('GET','/api/push/status?endpoint='+encodeURIComponent(sub.endpoint));o.subscribed=!!(st.json&&st.json.subscribed);o.prefs=st.json&&st.json.prefs;}
      }
    }catch(e){}
    ui.push=o;if(ui.tab==='ayar')render();
  },
  async on(){
    const o=ui.push;if(!o||o.busy)return;o.busy=true;render();
    try{
      const perm=await Notification.requestPermission();
      if(perm!=='granted'){toast('Bildirim izni verilmedi');o.perm=perm;return;}
      const reg=await navigator.serviceWorker.ready;
      let sub=await reg.pushManager.getSubscription();
      if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:NT.u8(o.key)});
      const r=await api('POST','/api/push/subscribe',{subscription:sub.toJSON(),prefs:o.prefs||{}});
      if(r.status!==200){toast(errMsg(r));return;}
      o.subscribed=true;o.prefs=r.json.prefs;toast('Bildirimler açıldı');
    }catch(e){toast('Bildirim açılamadı: '+(e.message||e));}
    finally{o.busy=false;render();}
  },
  async off(){
    const o=ui.push;if(!o)return;
    try{const reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription();
      if(sub){await api('POST','/api/push/unsubscribe',{endpoint:sub.endpoint});await sub.unsubscribe();}
      o.subscribed=false;toast('Bildirimler kapatıldı');}catch(e){toast('Kapatılamadı');}
    render();
  },
  async pref(k,v){
    const o=ui.push;if(!o||!o.prefs)return;o.prefs[k]=v;
    const reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription();if(!sub)return;
    const r=await api('POST','/api/push/subscribe',{subscription:sub.toJSON(),prefs:o.prefs});if(r.status===200)o.prefs=r.json.prefs;else toast(errMsg(r));
  },
  async test(){const r=await api('POST','/api/push/test');toast(r.status===200?(r.json.sent?'Deneme bildirimi gönderildi':'Bu hesaba kayıtlı cihaz bulunamadı'):errMsg(r));},
  card(){
    const o=ui.push;
    if(!o)return '<div class="card"><div class="ch" style="cursor:default">🔔 Bildirimler</div><div class="body"><div class="hint">Yükleniyor…</div></div></div>';
    let b;
    if(!o.enabled)b='<div class="hint">Bildirimler henüz sunucuda etkinleştirilmemiş (yönetici: KURULUM.md → Bildirimler).</div>';
    else if(!o.supported)b='<div class="hint">Bu tarayıcı bildirimleri desteklemiyor.'+(o.ios?' iPhone’da uygulamayı önce Paylaş → Ana Ekrana Ekle ile ana ekrana ekle, sonra oradan aç.':'')+'</div>';
    else if(o.ios)b='<div class="hint">iPhone’da bildirim için uygulamayı önce Paylaş → <b>Ana Ekrana Ekle</b> ile ana ekrana eklemen, sonra oradan açman gerekir.</div>';
    else if(o.perm==='denied')b='<div class="hint">Bildirim izni engellenmiş. Tarayıcı/site ayarlarından izin vermelisin.</div>';
    else if(!o.subscribed)b='<div class="hint" style="margin:0 0 8px">Kadro yayınlandığında, sonuç ve puanlar açıklandığında, maça yakın da hatırlatma alırsın.</div><div class="row2"><button class="btn pri" data-act="pushOn"'+(o.busy?' disabled':'')+'>🔔 Bu cihazda bildirimleri aç</button></div>';
    else{
      const P=o.prefs||{},ck=(k,l)=>'<label class="chk"><input type="checkbox" data-chg="pushPref" data-k="'+k+'"'+(P[k]!==false?' checked':'')+'> '+l+'</label>';
      b='<div class="hint" style="margin:0 0 6px">Bu cihazda bildirimler açık.</div>'+ck('lineup','Kadro yayınlandı')+ck('result','Maç sonucu')+ck('ratings','Puanlar kesinleşti')+ck('remind','Maç öncesi hatırlatma (katılım anketi / maç günü)')+ck('waitlist','Bekleme listesinden kadroya geçtim')+ck('motmpoll','Haftanın oyuncusu oylaması açıldı')
       +'<div class="row2"><button class="btn" data-act="pushTest">Deneme gönder</button><button class="btn dng" data-act="pushOff">Kapat</button></div>';
    }
    return '<div class="card"><div class="ch" style="cursor:default">🔔 Bildirimler</div><div class="body">'+b+'</div></div>';
  }
};

/* --- Uygulama (telefona yükleme) --- */
function appCard(){
  const P=window.HSPWA;if(!P)return '';
  let b;
  if(P.standalone())b='<div>✅ Uygulama olarak açık.</div><div class="hint">Yeni sürümler kendiliğinden gelir; hazır olunca altta “Yeni sürüm var” çubuğu çıkar.</div>';
  else if(P.canInstall())b='<div class="hint" style="margin-top:0">Ana ekranına ekle: tam ekran açılır, tek dokunuşla girersin.</div><div class="row2"><button class="btn pri" data-act="installApp">📲 Telefona yükle</button></div>';
  else if(P.ios())b='<div class="hint" style="margin-top:0"><b>iPhone / iPad:</b> Safari’de <b>Paylaş</b> düğmesine, sonra <b>Ana Ekrana Ekle</b>’ye dokun. Bildirimler yalnızca ana ekrandan açılan uygulamada çalışır.</div>';
  else b='<div class="hint" style="margin-top:0">Tarayıcı menüsünden <b>Uygulamayı yükle</b> ya da <b>Ana ekrana ekle</b>’yi seç; tam ekran açılır.</div>';
  return '<div class="card"><div class="ch" style="cursor:default">📱 Uygulama</div><div class="body">'+b+'<div class="hint"><a href="/gizlilik.html" target="_blank" rel="noopener">Gizlilik politikası</a></div></div></div>';
}

/* --- Ayarlar --- */
function viewSettings(){
  const S=state.settings,m=state.me,a=isAdmin();
  const pubUrl=location.origin+'/';
  return '<h2>Ayarlar</h2><div class="grid2">'
   +'<div class="card"><div class="ch" style="cursor:default">Hesabım</div><div class="body"><div><b>'+esc(m.display_name)+'</b> <span class="badge">'+(a?'Yönetici':'Üye')+'</span></div><div class="hint">Kullanıcı adı: '+esc(m.username)+'</div>'
   +(m.player_id&&pl(m.player_id)?'<div class="row2"><button class="btn pri" data-act="myProfile">👤 Profilim ('+esc(pl(m.player_id).name)+')</button></div>':'<div style="margin-top:10px">'+claimCard('ayar')+'</div>')+'<label class="lbl">Şifreyi değiştir</label><input class="txt" type="password" id="pwOld" placeholder="Eski şifre" aria-label="Eski şifre" autocomplete="current-password"><input class="txt" style="margin-top:6px" type="password" id="pwNew" placeholder="Yeni şifre (en az 8 karakter)" aria-label="Yeni şifre" autocomplete="new-password">'
   +'<div class="row2"><button class="btn pri" data-act="chgPass">Şifreyi değiştir</button><button class="btn" data-act="logout">Çıkış yap</button></div></div></div>'
   +NT.card()
   +appCard()
   +'<div class="card"><div class="ch" style="cursor:default">Herkese açık bağlantı</div><div class="body"><div class="hint" style="margin:0 0 6px">Bu adres giriş istemeden yalnızca yönetici onaylı son kadroyu gösterir. WhatsApp grubuna atabilirsin.</div><input class="txt" readonly aria-label="Herkese açık bağlantı" value="'+esc(pubUrl)+'" data-act="selAll"><div class="row2"><button class="btn pri" data-act="copyPub">🔗 Kopyala</button><a class="btn" href="/" target="_blank" rel="noopener">Aç</a></div></div></div>'
   +'<div class="card"><div class="ch" style="cursor:default">Puan hesaplama'+(a?'':' <span class="hint">(yönetici değiştirir)</span>')+'</div><div class="body"><div class="fld"><label>“Son N hafta” için N<input type="number" min="1" max="20" value="'+S.lastN+'" data-chg="setNum" data-k="lastN"'+dis()+'></label>'
   +'<label>Ağırlık katsayısı (0.5–1)<input type="number" min="0.5" max="1" step="0.05" value="'+S.decay+'" data-chg="setNum" data-k="decay"'+dis()+'></label>'
   +'<label>Verisi olmayanlar için varsayılan<input type="number" min="0" max="10" step="0.5" value="'+S.fallback+'" data-chg="setNum" data-k="fallback"'+dis()+'></label></div>'
   +'<div class="hint">Ağırlıklı ölçüt: en son hafta 1, bir önceki katsayı kadar, ondan önceki katsayının karesi kadar sayılır. Kadro kurarken yalnızca seçili haftadan ÖNCEKİ kesinleşmiş puanlar kullanılır.</div></div></div>'
   +'<div class="card"><div class="ch" style="cursor:default">Yedek</div><div class="body">'+(a?'<div class="row2" style="margin-top:0"><button class="btn pri" data-act="exportFull" data-p="0">⬇ Tam yedek (.json)</button><button class="btn" data-act="exportFull" data-p="1">⬇ Fotoğraflarla</button></div><div class="hint">Oyuncular (profil alanlarıyla), taslak ve yayınlanan kadrolar, sonuçlar, gol/asist, kesin puanlar, haftanın oyuncuları, ayarlar ve kullanıcı listesi. Şifreler, ham oylar ve anket cevapları yedeğe girmez. Geri yüklemek için: Yönetim → Yedekten geri yükle.</div>':'<div class="row2" style="margin-top:0"><button class="btn" data-act="exportJSON">⬇ Yedek indir (.json)</button></div><div class="hint">Oyuncular, haftalar ve kesinleşen puanları içerir.</div>')
   +'<div class="lbl">Excel için (.csv)</div><div class="row2" style="margin-top:0"><button class="btn" data-act="exportCSV" data-v="stats">📊 Sezon istatistikleri</button><button class="btn" data-act="exportCSV" data-v="matches">📅 Maç listesi</button></div><div class="hint">İstatistikler Sıralama sekmesinde seçili döneme göredir ('+(ui.season==='all'?'tüm zamanlar':ui.season)+').</div></div></div>'
   +'</div>';
}

/* --- Yönetim --- */
async function loadUsers(){
  const r=await api('GET','/api/users');
  if(r.status===200){ui.users=r.json.users;if(ui.tab==='yonet')render();}
}
async function loadAudit(more){
  const A0=ui.audit||{items:[],more:false};
  if(A0.loading)return;A0.loading=true;ui.audit=A0;
  try{
    const last=more&&A0.items.length?A0.items[A0.items.length-1].id:null;
    const r=await api('GET','/api/audit?limit=40'+(last?'&before='+last:''));
    if(r.status===200)ui.audit={items:(more?A0.items:[]).concat(r.json.items),more:r.json.more,rev:API.rev,loaded:true};
    else ui.audit={items:A0.items,more:false,rev:API.rev,loaded:true,err:errMsg(r)};
  }catch(e){ui.audit={items:A0.items,more:false,rev:API.rev,loaded:true,err:'Bağlantı hatası'};}
  if(ui.tab==='yonet')render();
}
// Geçen süre: "az önce", "5 dk önce", "3 saat önce", "dün", "12 gün önce", sonra tarih
function ago(ms){
  if(!ms)return 'hiç';
  const d=Date.now()-ms,m=Math.floor(d/60000);
  if(m<2)return 'az önce';if(m<60)return m+' dk önce';
  const h=Math.floor(m/60);if(h<24)return h+' saat önce';
  const g=Math.floor(h/24);if(g===1)return 'dün';if(g<30)return g+' gün önce';
  return fmtDate(new Date(ms+3*3600e3).toISOString().slice(0,10));
}
const stamp=ms=>{const s=new Date(ms+3*3600e3).toISOString();return s.slice(8,10)+'.'+s.slice(5,7)+' '+s.slice(11,16);};
const AUDIT_TXT={login:'Giriş yaptı','password.change':'Şifresini değiştirdi','user.create':'Kullanıcı ekledi','user.update':'Kullanıcıyı güncelledi','user.delete':'Kullanıcıyı sildi',
  'claim.approve':'Eşleştirmeyi onayladı','claim.reject':'Eşleştirmeyi reddetti','settings.update':'Ayarları değiştirdi','player.delete':'Oyuncuyu sildi','photo.set':'Fotoğraf yükledi','photo.delete':'Fotoğrafı kaldırdı',
  'week.submit':'Kadroyu onaya gönderdi','week.withdraw':'Kadroyu onaydan geri çekti','week.publish':'Kadroyu yayınladı','week.reject':'Kadroyu reddetti','week.delete':'Haftayı sildi',
  'ratings.finalize':'Puanları kesinleştirdi','ratings.reopen':'Puanlamayı yeniden açtı','result.finalize':'Maç sonucunu onayladı','result.reopen':'Maç sonucunu yeniden açtı',
  'motm.set':'Haftanın oyuncusunu seçti','poll.open':'Oylamayı açtı','poll.close':'Oylamayı kapattı','poll.reset':'Oylamayı iptal etti',import:'Yedek içe aktardı',export:'Yedek indirdi'};
function auditCard(){
  const L=ui.audit;
  if(!L||(!L.loading&&L.rev!==API.rev)){loadAudit(false);}
  let h='<div class="card"><div class="ch" style="cursor:default">🧾 Denetim kaydı</div><div class="body">';
  if(!L||!L.loaded)h+='<div class="hint">Yükleniyor…</div>';
  else if(L.err)h+='<div class="hint">Kayıt alınamadı: '+esc(L.err)+'</div>';
  else if(!L.items.length)h+='<div class="hint">Henüz kayıt yok.</div>';
  else h+='<ul class="audit">'+L.items.map(x=>'<li><span class="at" title="'+esc(new Date(x.at).toLocaleString('tr-TR'))+'">'+stamp(x.at)+'</span><span><b>'+esc(x.actor)+'</b> — '+esc(AUDIT_TXT[x.action]||x.action)+(x.target?': <b>'+esc(x.target)+'</b>':'')+(x.detail?' <span class="hint">('+esc(x.detail)+')</span>':'')+'</span></li>').join('')+'</ul>'
    +(L.more?'<div class="row2"><button class="btn" data-act="auditMore">Daha eski kayıtlar</button></div>':'');
  return h+'<div class="hint">Yayın, onay, silme, kesinleştirme, kullanıcı ve ayar işlemleri kaydedilir (taslak düzenleme, oy ve anket cevabı kaydedilmez). En çok 2000 kayıt / 1 yıl saklanır. Saatler Türkiye saatidir.</div></div></div>';
}
// "Ahmet Yılmaz" → "ahmet.yilmaz" (kullanılanlarla çakışırsa sonuna sayı)
function slugUser(name,taken){
  const tr={'ç':'c','ğ':'g','ı':'i','ö':'o','ş':'s','ü':'u','â':'a','î':'i','û':'u'};
  let s=name.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g,ch=>tr[ch]).replace(/[^a-z0-9]+/g,'.').replace(/^\.+|\.+$/g,'').slice(0,30);
  if(s.length<3)s=(s+'.oyuncu').replace(/^\./,'');
  let out=s,i=2;while(taken.has(out))out=s+i++;
  taken.add(out);return out;
}
const unlinkedPlayers=()=>state.players.filter(p=>!p.guest&&p.active!==false&&!(ui.users||[]).some(u=>u.player_id===p.id)).sort(byName);
function viewAdmin(){
  if(!isAdmin())return '<div class="empty">Bu sayfa yalnızca yöneticiler içindir.</div>';
  if(!ui.users){loadUsers();}
  const S=state.settings;
  const pend=weeksSorted().filter(w=>w._m.status==='pending').reverse();
  const open=weeksSorted().filter(w=>w._m.published&&w._m.rstatus==='open').reverse();
  let h='<h2>Yönetim</h2>';
  h+='<div class="grid2"><div class="card"><div class="ch" style="cursor:default">Onay bekleyenler <span class="badge">'+pend.length+'</span></div><div class="body">'
    +(pend.length?pend.map(w=>'<div class="srow"><span class="nmcol">'+fmtDate(w.date)+' <small class="hint">'+esc(personName(w._m.by))+'</small></span><button class="btn sm pri" data-act="gotoWeek" data-id="'+w.id+'" data-tab="saha">İncele</button></div>').join(''):'<div class="hint">Onay bekleyen kadro yok.</div>')+'</div></div>'
    +'<div class="card"><div class="ch" style="cursor:default">Puanlaması açık haftalar <span class="badge">'+open.length+'</span></div><div class="body">'
    +(open.length?open.map(w=>'<div class="srow"><span class="nmcol">'+fmtDate(w.date)+'</span><button class="btn sm pri" data-act="gotoWeek" data-id="'+w.id+'" data-tab="puan">Puanlar</button></div>').join(''):'<div class="hint">Açık puanlama yok.</div>')+'</div></div></div>';
  h+=claimsAdminCard();
  h+='<div class="card"><div class="ch" style="cursor:default">Grup ayarları</div><div class="body"><div class="fld"><label>Görsel başlığı<input value="'+esc(S.title)+'" data-chg="title" style="min-width:240px"></label>'
    +'<label>Herkese açık sayfa görünümü<select data-chg="pubStyle">'+[['card-blue','Fotoğraf kartı (mavi)'],['card-green','Fotoğraf kartı (parke)'],['jersey','Forma (parke)']].map(([v,l])=>'<option value="'+v+'" '+(S.publicStyle===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label></div>'
    +'<label class="chk"><input type="checkbox" data-chg="selfRate" '+(S.allowSelfRating?'checked':'')+'> Üyeler kendilerine de puan verebilsin</label></div></div>';
  const M=S.match;
  h+='<div class="card"><div class="ch" style="cursor:default">Maç bilgisi</div><div class="body"><div class="fld"><label>Salon adı<input value="'+esc(M.venue)+'" data-chg="mVenue" style="min-width:220px"></label>'
    +'<label>Gün<select data-chg="mDay">'+HSP.DAYS.map((d,i)=>'<option value="'+i+'" '+(M.weekday===i?'selected':'')+'>'+d+'</option>').join('')+'</select></label>'
    +'<label>Başlangıç<input type="time" value="'+M.start+'" data-chg="mStart"></label><label>Bitiş<input type="time" value="'+M.end+'" data-chg="mEnd"></label></div>'
    +'<label class="lbl">Harita bağlantısı</label><input class="txt" value="'+esc(M.mapUrl)+'" data-chg="mMap" placeholder="https://maps.app.goo.gl/..."><div class="hint">Saat Türkiye saatidir. Bu bilgi geri sayımda, herkese açık sayfada ve WhatsApp mesajında kullanılır.</div></div></div>';
  h+='<div class="card"><div class="ch" style="cursor:default">Kullanıcılar</div><div class="body">';
  if(ui.newPass)h+='<div class="newpass"><b>'+esc(ui.newPass.username)+'</b> için şifre: <code id="npVal">'+esc(ui.newPass.password)+'</code> <button class="btn sm" data-act="copyPass">Kopyala</button><div class="hint">Bu şifre bir daha gösterilmez; kullanıcıya ilet. Kullanıcı kendi şifresini Ayarlar’dan değiştirebilir.</div></div>';
  h+='<div class="fld"><label>Kullanıcı adı<input id="nuUser" placeholder="ahmet" autocapitalize="none"></label><label>Görünen ad<input id="nuName" placeholder="Ahmet Y."></label><label>Şifre (boş = üret)<input id="nuPass" placeholder="otomatik"></label>'
    +'<label>Rol<select id="nuRole"><option value="member">Üye</option><option value="admin">Yönetici</option></select></label>'
    +'<label>Oyuncu<select id="nuPlayer"><option value="">—</option>'+state.players.slice().sort(byName).map(p=>'<option value="'+p.id+'">'+esc(p.name)+'</option>').join('')+'</select></label><button class="btn pri" data-act="addUser">+ Kullanıcı ekle</button></div>';
  if(ui.passList&&ui.passList.length)h+='<div class="newpass"><b>'+ui.passList.length+' kullanıcının şifresi</b> <button class="btn sm" data-act="copyPassList">Hepsini kopyala</button> <button class="btn sm" data-act="clearPassList">Kapat</button><ul class="plist" id="plist">'+ui.passList.map(x=>'<li><span>'+esc(x.display||x.username)+'</span> <code>'+esc(x.username)+'</code> <code>'+esc(x.password)+'</code></li>').join('')+'</ul><div class="hint">Bu şifreler bir daha gösterilmez; kopyalayıp kişilere ilet.</div></div>';
  if(ui.users){
    const sel=ui.sel||(ui.sel=new Set());
    Array.from(sel).forEach(id=>{if(!ui.users.some(u=>u.id===id))sel.delete(id);});
    const free=unlinkedPlayers();
    h+='<div class="bulk"><span class="hint" style="margin:0">Toplu işlem — <b>'+sel.size+'</b> seçili:</span><button class="btn sm" data-act="bulkUsers" data-v="on"'+(sel.size?'':' disabled')+'>Etkinleştir</button><button class="btn sm" data-act="bulkUsers" data-v="off"'+(sel.size?'':' disabled')+'>Devre dışı bırak</button><button class="btn sm" data-act="bulkUsers" data-v="pass"'+(sel.size?'':' disabled')+'>Şifre üret</button>'
      +(free.length?'<button class="btn sm pri" data-act="bulkCreate" title="'+esc(free.map(p=>p.name).join(', '))+'">+ Kullanıcısı olmayan '+free.length+' oyuncuya kullanıcı aç</button>':'')+'</div>';
    h+='<div class="tblw"><table><thead><tr><th><label class="ckl"><input type="checkbox" aria-label="Hepsini seç" data-chg="usrSelAll" '+(sel.size&&sel.size===ui.users.length?'checked':'')+'></label></th><th class="nm">Kullanıcı</th><th>Rol</th><th>Oyuncu</th><th>Aktif</th><th></th></tr></thead><tbody>'
      +ui.users.map(u=>'<tr><td><label class="ckl"><input type="checkbox" aria-label="'+esc(u.display_name)+' seç" data-chg="usrSel" data-id="'+u.id+'" '+(sel.has(u.id)?'checked':'')+'></label></td><td class="nm"><b>'+esc(u.display_name)+'</b><br><small class="hint">'+esc(u.username)+' · giriş: '+ago(u.last_login)+' · görülme: '+ago(u.last_seen)+'</small></td>'
        +'<td><select aria-label="Rol" data-chg="usrRole" data-id="'+u.id+'"><option value="member" '+(u.role==='member'?'selected':'')+'>Üye</option><option value="admin" '+(u.role==='admin'?'selected':'')+'>Yönetici</option></select></td>'
        +'<td><select aria-label="Eşleşen oyuncu" data-chg="usrPlayer" data-id="'+u.id+'"><option value="">—</option>'+state.players.slice().sort(byName).map(p=>'<option value="'+p.id+'" '+(u.player_id===p.id?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></td>'
        +'<td><label class="ckl"><input type="checkbox" aria-label="Aktif" data-chg="usrActive" data-id="'+u.id+'" '+(u.active?'checked':'')+'></label></td>'
        +'<td style="white-space:nowrap"><button class="btn sm" data-act="usrReset" data-id="'+u.id+'">Şifre üret</button>'+(u.id===state.me.id?'':' <button class="btn sm dng" data-act="usrDelete" data-id="'+u.id+'" aria-label="'+esc(u.display_name)+' kullanıcısını sil">Sil</button>')+'</td></tr>').join('')+'</tbody></table></div>';
  }else h+='<div class="hint">Yükleniyor…</div>';
  h+='<div class="hint">Kullanıcı eklenen kişi giriş yapıp kadro düzenleyebilir ve puan verebilir; kadroyu yayınlama ve puanları onaylama yalnızca yöneticidedir. “Oyuncu” alanı, kullanıcıyı kendi oyuncusuyla eşleştirir (kendine puan vermesini engeller). “Sil” kullanıcıyı ve kişisel kayıtlarını (oturum, bildirim aboneliği, anket cevapları, verdiği oylar) kalıcı siler; kesinleşmiş puanlar kalır. Geçici olarak kapatmak için “Aktif” kutusunu kaldırman yeterli.</div></div></div>';
  h+=auditCard();
  h+='<div class="card"><div class="ch" style="cursor:default">Yedekten geri yükle / içe aktar</div><div class="body"><div class="hint" style="margin:0 0 6px">Buradan indirdiğin tam yedeği ya da bilgisayar sürümünün yedeğini (.json) seç. <b>Yalnızca eksikler eklenir:</b> var olan oyuncu ve haftalar değiştirilmez, hiçbir şey silinmez. Boş bir kuruluma yüklenirse yedeğin kopyası oluşur. Kullanıcılar ve şifreler geri yüklenmez (Kullanıcılar bölümünden yeniden açılır). Bilgisayar sürümü yedeğinde haftalar yayında ve puanları kesinleşmiş sayılır.</div><div class="row2" style="margin-top:0"><button class="btn" data-act="importBtn">⬆ Yedek dosyası seç</button><button class="btn" data-act="exportFull" data-p="0">⬇ Önce yedek al</button></div></div></div>';
  return h;
}
