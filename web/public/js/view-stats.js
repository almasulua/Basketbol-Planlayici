/* Basketbol Planlayıcı — Oyuncular, profil, sıralama, maç sonu (puanlama), geçmiş
   Derleme adımı yok: dosyalar app.html içinde sırayla <script> ile yüklenir ve aynı genel (global) kapsamı paylaşır.
   Sıra: core → lineup → view-saha → view-stats → view-admin → main. Çizim: pitch.js (HSP), istatistik: stats.js (HSS). */
'use strict';
/* --- Oyuncular --- */
function viewPlayers(){
  if(ui.profile)return viewProfile(ui.profile);
  const ws=weeksSorted(),a=isAdmin();
  const rows=state.players.slice().sort(byName).map(p=>{
    const st=statsFromArr(histArr(p.id,null,ws));
    return '<tr><td class="nm"><input class="cell" style="min-width:140px" aria-label="Oyuncu adı" value="'+esc(p.name)+'" data-chg="plName" data-id="'+p.id+'"> <button class="btn sm" data-act="profile" data-id="'+p.id+'" title="Profil ve istatistikler">Profil</button>'+(p.guest?' <span class="badge" title="Yalnızca eklendiği haftada görünür. Kalıcı yapmak için Geniş kadro kutusunu işaretle.">misafir</span>':'')+'</td>'
     +'<td style="white-space:nowrap"><button class="avatar" data-act="photoPick" data-id="'+p.id+'" title="Fotoğraf ekle / değiştir" aria-label="'+esc(p.name)+': fotoğraf ekle / değiştir">'+(p.photo?'<img src="'+esc(p.photo)+'" alt="">':'＋')+'</button>'+(p.photo?' <button class="btn sm dng" data-act="photoDel" data-id="'+p.id+'" title="Fotoğrafı kaldır">×</button>':'')+'</td>'
     +'<td><input class="cell s" aria-label="Forma numarası" value="'+esc(p.num==null?'':p.num)+'" data-chg="plNum" data-id="'+p.id+'"></td>'
     +'<td><span class="pos">'+['G','F','C'].map(r=>'<button class="pb p'+r+' '+((p.pos||[]).includes(r)?'on':'')+'" title="'+ROLE_NAMES[r]+'" data-act="togPos" data-id="'+p.id+'" data-r="'+r+'">'+r+'</button>').join('')+'</span></td>'
     +'<td><input class="cell s" aria-label="Başlangıç puanı" inputmode="decimal" value="'+(p.base==null?'':p.base)+'" placeholder="–" data-chg="plBase" data-id="'+p.id+'"></td>'
     +'<td><label class="ckl"><input type="checkbox" '+(p.active!==false?'checked':'')+' data-chg="plActive" data-id="'+p.id+'" title="Geniş kadroda mı?" aria-label="Geniş kadroda"></label></td>'
     +'<td>'+st.n+'</td><td><b>'+r1(st.avg)+'</b></td>'
     +'<td>'+(a?'<button class="btn sm dng" data-act="delPlayer" data-id="'+p.id+'">Sil</button>':'')+'</td></tr>';
  }).join('');
  return '<h2>Oyuncular — geniş kadro</h2><p class="sub">Düzenli gelen herkesi buraya ekle. Her hafta kimin geldiğini “Saha” sekmesinden seçersin. “Geniş kadro” kutusunu kaldırdığın oyuncu seçim listesinde görünmez (geçmiş puanları silinmez). Oyuncu silmek yalnızca yöneticidedir. Fotoğraflar herkese açık kadro sayfasında görünür; oyuncunun izniyle ekleyin.</p>'
   +'<div class="card"><div class="body" style="padding-top:14px"><div class="fld"><label>Ad<input id="npName" placeholder="Oyuncu adı" data-enter="addPlayer"></label><label>No<input id="npNum" style="min-width:50px;width:60px" data-enter="addPlayer"></label><label>Başlangıç puanı<input id="npBase" style="width:90px" placeholder="opsiyonel" data-enter="addPlayer"></label><button class="btn pri" data-act="addPlayer">+ Ekle</button></div>'
   +'<label class="lbl">Toplu ekle (her satıra bir isim)</label><textarea class="area" id="bulk" rows="3" placeholder="Ahmet&#10;Mehmet&#10;Ali"></textarea><div class="row2"><button class="btn" data-act="addBulk">Listeyi ekle</button></div></div></div>'
   +(state.players.length?'<div class="tblw"><table><thead><tr><th class="nm">Ad</th><th>Foto</th><th>No</th><th title="G: guard, F: forvet, C: pivot">Pozisyon tercihi</th><th title="Hiç puanı olmayan oyuncu için tahmini güç">Başl. puan</th><th>Geniş kadro</th><th>Hafta</th><th>Ort.</th><th></th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<div class="empty">Henüz oyuncu yok.</div>');
}


/* --- İstatistikler --- */
function statsWeeks(){
  return state.weeks.filter(w=>w._m.published).map(w=>({id:w.id,date:w.date,doc:w._m.published,score:w.score,final:w._m.rst==='final',ratings:w.ratings,stats:w._m.stats,motm:w._m.motm?w._m.motm.player_id:null}));
}
function seasonOpt(){
  const y=ui.season;
  return y==='all'?{}:{from:y+'-01-01',to:y+'-12-31'};
}
const PS=()=>HSS.allStats(state.players,statsWeeks(),seasonOpt());
function seasonYears(){
  const ys=new Set(statsWeeks().map(w=>w.date.slice(0,4)));ys.add(HSS.today().slice(0,4));
  return Array.from(ys).sort().reverse();
}
const pct=v=>v==null?'–':Math.round(v*100)+'%';
function seasonSelect(){
  return '<select data-chg="season" title="Sezon"><option value="all" '+(ui.season==='all'?'selected':'')+'>Tüm zamanlar</option>'+seasonYears().map(y=>'<option value="'+y+'" '+(ui.season===y?'selected':'')+'>'+y+'</option>').join('')+'</select>';
}
function ratingChart(rs){
  if(rs.length<2)return '<div class="hint">Puan grafiği için en az 2 puanlı hafta gerekir.</div>';
  const W=340,H=140,L=26,R=10,T=10,B=24,n=rs.length;
  const x=i=>L+(W-L-R)*(i/(n-1)),y=v=>T+(H-T-B)*(1-v/10);
  const avg=rs.reduce((a,b)=>a+b.value,0)/n;
  let g='';
  [0,5,10].forEach(v=>{g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="var(--line)"/><text x="'+(L-5)+'" y="'+(y(v)+4)+'" text-anchor="end" font-size="10" fill="var(--muted)">'+v+'</text>';});
  g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(avg)+'" y2="'+y(avg)+'" stroke="var(--accent)" stroke-dasharray="4 3" opacity=".6"/>';
  g+='<polyline fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round" points="'+rs.map((r,i)=>x(i).toFixed(1)+','+y(r.value).toFixed(1)).join(' ')+'"/>';
  rs.forEach((r,i)=>{g+='<circle cx="'+x(i).toFixed(1)+'" cy="'+y(r.value).toFixed(1)+'" r="3.4" fill="var(--accent)"><title>'+fmtDate(r.date)+': '+r1(r.value)+'</title></circle>';});
  g+='<text x="'+L+'" y="'+(H-6)+'" font-size="10" fill="var(--muted)">'+fmtShort(rs[0].date)+'</text><text x="'+(W-R)+'" y="'+(H-6)+'" text-anchor="end" font-size="10" fill="var(--muted)">'+fmtShort(rs[n-1].date)+'</text>';
  return '<svg class="rchart" viewBox="0 0 '+W+' '+H+'">'+g+'</svg><div class="hint">Kesin haftalık puanlar · kesikli çizgi ortalama ('+r1(avg)+')</div>';
}
/* Çok serili çizgi grafiği: series=[{name,color,dash,pts:[{date,value}]}]; x ekseni tarihlerin birleşimi */
function multiChart(series,ymax,ticks,fmt){
  const dates=Array.from(new Set(series.flatMap(s=>s.pts.map(p=>p.date)))).sort(),n=dates.length;
  if(n<2)return '';
  const W=340,H=150,L=26,R=10,T=10,B=24;
  const x=d=>L+(W-L-R)*(dates.indexOf(d)/(n-1)),y=v=>T+(H-T-B)*(1-v/ymax);
  let g='';
  ticks.forEach(v=>{g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="var(--line)"/><text x="'+(L-5)+'" y="'+(y(v)+4)+'" text-anchor="end" font-size="10" fill="var(--muted)">'+v+'</text>';});
  series.forEach(s=>{
    if(s.pts.length>1)g+='<polyline fill="none" stroke="'+s.color+'" stroke-width="2.2" stroke-linejoin="round"'+(s.dash?' stroke-dasharray="6 4"':'')+' points="'+s.pts.map(p=>x(p.date).toFixed(1)+','+y(p.value).toFixed(1)).join(' ')+'"/>';
    s.pts.forEach(p=>{g+='<circle cx="'+x(p.date).toFixed(1)+'" cy="'+y(p.value).toFixed(1)+'" r="3.2" fill="'+s.color+'"><title>'+esc(s.name)+' · '+fmtDate(p.date)+': '+(fmt?fmt(p.value):r1(p.value))+'</title></circle>';});
  });
  g+='<text x="'+L+'" y="'+(H-6)+'" font-size="10" fill="var(--muted)">'+fmtShort(dates[0])+'</text><text x="'+(W-R)+'" y="'+(H-6)+'" text-anchor="end" font-size="10" fill="var(--muted)">'+fmtShort(dates[n-1])+'</text>';
  const lg=series.length>1?'<div class="lgd">'+series.map(s=>'<span><svg width="26" height="8" aria-hidden="true"><line x1="0" x2="26" y1="4" y2="4" stroke="'+s.color+'" stroke-width="3"'+(s.dash?' stroke-dasharray="6 4"':'')+'/></svg> '+esc(s.name)+'</span>').join('')+'</div>':'';
  return '<svg class="rchart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(series.map(s=>s.name).join(' ve '))+' grafiği">'+g+'</svg>'+lg;
}
function formChart(form){
  const fs=HSS.formSeries(form,5);
  if(fs.length<3)return '<div class="hint">Form grafiği için en az 3 onaylı maç sonucu gerekir.</div>';
  return multiChart([{name:'Form',color:'var(--accent)',pts:fs.slice(-20)}],3,[0,1,2,3],v=>v.toFixed(2))+'<div class="hint">Son 5 sonuçlu maçta maç başına puan (galibiyet 3, beraberlik 1). Yukarı çıkıyorsa form yükseliyor.</div>';
}
function seasonTable(pid){
  const se=HSS.seasons(state.players,statsWeeks()).filter(s=>s.stats[pid]&&s.stats[pid].played);
  if(!se.length)return '<div class="hint">Henüz oynanmış maç yok.</div>';
  return '<div class="tblw"><table><thead><tr><th>Sezon</th><th>Maç</th><th>G-B-M</th><th>Gal. %</th><th>Sayı</th><th>Asist</th><th>Ort. puan</th><th>🏆</th></tr></thead><tbody>'
    +se.map(s=>{const x=s.stats[pid];return '<tr><td><b>'+s.year+'</b></td><td>'+x.played+'/'+x.total+'</td><td>'+x.wins+'-'+x.draws+'-'+x.losses+'</td><td>'+pct(x.winRate)+'</td><td>'+x.goals+'</td><td>'+x.assists+'</td><td>'+r1(x.avg)+'</td><td>'+(x.motm||'')+'</td></tr>';}).join('')+'</tbody></table></div>';
}
function viewProfile(pid){
  const p=pl(pid);if(!p){ui.profile=null;return viewPlayers();}
  const S=PS()[pid];
  const tile=(v,l)=>'<div class="tile"><b>'+v+'</b><small>'+l+'</small></div>';
  const form=S.form.slice(-8).map(f=>'<span class="fm f'+f.res+'" title="'+fmtDate(f.date)+'">'+({W:'G',D:'B',L:'M'})[f.res]+'</span>').join('')||'<span class="hint">Henüz onaylı maç sonucu yok.</span>';
  const foot={R:'Sağ',L:'Sol',B:'Her iki'};
  let h='<div class="row2" style="margin:0 0 10px"><button class="btn" data-act="profileBack">← Oyuncular</button><span style="margin-left:auto">'+seasonSelect()+'</span></div>'
   +'<div class="card"><div class="body" style="padding-top:14px"><div class="prof-h"><button class="avatar big" data-act="photoPick" data-id="'+p.id+'" title="Fotoğraf ekle / değiştir">'+(p.photo?'<img src="'+esc(p.photo)+'" alt="">':'＋')+'</button>'
   +'<div style="flex:1;min-width:0"><div class="pname">'+esc(p.name)+(p.nick?' <small class="hint">“'+esc(p.nick)+'”</small>':'')+'</div>'
   +'<div class="hint" style="margin:0">'+(p.num!=null&&p.num!==''?'#'+esc(p.num)+' · ':'')+(p.pos||[]).map(r=>ROLE_NAMES[r]).join(', ')+(p.foot?' · '+foot[p.foot]+' el':'')+(p.height?' · '+p.height+' cm':'')+'</div>'
   +(p.bio?'<div style="margin-top:6px">'+esc(p.bio)+'</div>':'')+'</div></div></div></div>';
  h+='<div class="tiles">'+tile(S.played+'/'+S.total,'Maç')+tile(pct(S.att),'Katılım')+tile(S.wins+'-'+S.draws+'-'+S.losses,'G-B-M')+tile(pct(S.winRate),'Galibiyet')
   +tile(S.goals,'Sayı')+tile(S.assists,'Asist')+tile(S.gaPer==null?'–':r1(S.gaPer),'S+A / maç')+tile(r1(S.avg),'Ort. puan')+tile(r1(S.last),'Son puan')+tile(r1(S.best),'En yüksek')+tile(S.motm,'Haftanın oyuncusu')+tile(S.streak,'Üst üste maç')+'</div>';
  {const bd=HSS.badges(S),n=bd.filter(b=>b.earned).length;
   h+='<div class="card"><div class="ch" style="cursor:default">🎖️ Rozetler <span class="badge">'+n+'/'+bd.length+'</span></div><div class="body"><div class="bdg">'+bd.map(b=>'<div class="bd'+(b.earned?' on':'')+'" title="'+esc(b.desc)+'"><span class="bi">'+b.icon+'</span><b>'+esc(b.name)+'</b><small>'+(b.earned?esc(b.detail):esc(b.desc))+'</small></div>').join('')+'</div></div></div>';}
  h+='<div class="grid2"><div class="card"><div class="ch" style="cursor:default">📈 Puan grafiği</div><div class="body">'+ratingChart(S.ratings)+'</div></div>'
   +'<div class="card"><div class="ch" style="cursor:default">Son maçlar</div><div class="body"><div class="forms">'+form+'</div><div class="hint">G: galibiyet · B: beraberlik · M: mağlubiyet (onaylı sonuçlar)</div></div></div></div>';
  h+='<div class="grid2"><div class="card"><div class="ch" style="cursor:default">📊 Form grafiği</div><div class="body">'+formChart(S.form)+'</div></div>'
   +'<div class="card"><div class="ch" style="cursor:default">🗓 Sezon karşılaştırması</div><div class="body">'+seasonTable(pid)+'<div class="row2"><button class="btn" data-act="cmpOpen" data-id="'+p.id+'">⚖️ Başka oyuncuyla karşılaştır</button></div></div></div></div>';
  h+='<div class="card"><div class="ch" style="cursor:default">Profil bilgileri</div><div class="body"><div class="fld"><label>Ad<input value="'+esc(p.name)+'" data-chg="plName" data-id="'+p.id+'"></label><label>Takma ad<input value="'+esc(p.nick||'')+'" maxlength="30" data-chg="plNick" data-id="'+p.id+'"></label>'
   +'<label>Forma no<input class="cell s" value="'+esc(p.num==null?'':p.num)+'" data-chg="plNum" data-id="'+p.id+'" style="width:70px"></label>'
   +'<label>Güçlü el<select data-chg="plFoot" data-id="'+p.id+'"><option value="">—</option><option value="R" '+(p.foot==='R'?'selected':'')+'>Sağ</option><option value="L" '+(p.foot==='L'?'selected':'')+'>Sol</option><option value="B" '+(p.foot==='B'?'selected':'')+'>Her ikisi</option></select></label>'
   +'<label>Boy (cm)<input type="number" min="120" max="230" value="'+(p.height||'')+'" data-chg="plHeight" data-id="'+p.id+'" style="width:90px"></label></div>'
   +'<div class="lbl">Pozisyon tercihi</div><span class="pos">'+['G','F','C'].map(r=>'<button class="pb p'+r+' '+((p.pos||[]).includes(r)?'on':'')+'" title="'+ROLE_NAMES[r]+'" data-act="togPos" data-id="'+p.id+'" data-r="'+r+'">'+r+'</button>').join('')+'</span>'
   +'<label class="lbl">Kısa not (en fazla 200 karakter)</label><textarea class="area" rows="2" maxlength="200" data-chg="plBio" data-id="'+p.id+'" placeholder="Kendini tanıt: mevki, favori takım, hedefin…">'+esc(p.bio||'')+'</textarea>'
   +'<div class="row2"><button class="btn sm" data-act="profileLink" data-id="'+p.id+'">🔗 Profil bağlantısını kopyala</button>'+(p.photo?'<button class="btn dng sm" data-act="photoDel" data-id="'+p.id+'">Fotoğrafı kaldır</button>':'')+'</div></div></div>';
  return h;
}


/* --- Sıralama --- */
function viewRank(){
  const st=PS(),rows=HSS.rankRows(state.players,st,{key:ui.rkey,dir:ui.rdir}),kg=HSS.kings(state.players,st,{withRatings:true});
  const th=(k,l,t)=>'<th class="srt" tabindex="0" role="button" data-act="rsort" data-k="'+k+'"'+(t?' title="'+t+'"':'')+'>'+l+(ui.rkey===k?(ui.rdir>0?' ▲':' ▼'):'')+'</th>';
  const medal=i=>i===0?'🥇':i===1?'🥈':i===2?'🥉':(i+1);
  let h='<div class="row2" style="margin:0 0 6px;align-items:center"><h2 style="margin:0">Sıralama</h2><span style="margin-left:auto">'+seasonSelect()+'</span></div><p class="sub">Puan: galibiyet 3, beraberlik 1 (yalnızca yönetici onaylı sonuçlar). Başlığa tıklayarak sıralayabilirsin.</p>';
  if(kg.length)h+='<div class="tiles">'+kg.map(k=>'<div class="tile"><small>'+k.label+'</small><b style="font-size:15px;margin:4px 0">'+k.names.map(esc).join(', ')+'</b><small>'+k.value+'</small></div>').join('')+'</div>';
  h+=rows.length?'<div class="tblw"><table><thead><tr><th>#</th>'+th('name','Oyuncu')+th('played','Maç')+th('points','Puan','Galibiyet 3, beraberlik 1')+th('wins','G')+th('draws','B')+th('losses','M')+th('winRate','Gal. %')+th('goals','Sayı')+th('assists','Asist')+th('ga','G+A')+th('avg','Ort. puan')+th('att','Katılım')+th('motm','🏆')+'</tr></thead><tbody>'
    +rows.map((r,i)=>{const s=r.s;return '<tr><td>'+medal(i)+'</td><td class="nm"><a href="#" data-act="profile" data-id="'+r.p.id+'" data-go="1">'+esc(r.p.name)+'</a></td><td>'+s.played+'/'+s.total+'</td><td><b>'+s.points+'</b></td><td>'+s.wins+'</td><td>'+s.draws+'</td><td>'+s.losses+'</td><td>'+pct(s.winRate)+'</td><td>'+s.goals+'</td><td>'+s.assists+'</td><td>'+s.ga+'</td><td>'+r1(s.avg)+'</td><td>'+pct(s.att)+'</td><td>'+(s.motm||'')+'</td></tr>';}).join('')+'</tbody></table></div>'
    :'<div class="empty">Bu dönemde yayınlanmış ve oynanmış maç yok.</div>';
  return h+seasonsSection()+recordsSection()+balanceSection()+compareSection();
}
function seasonsSection(){
  const se=HSS.seasons(state.players,statsWeeks());
  if(!se.length)return '';
  return '<h2 style="margin-top:22px">🗓 Sezonlar</h2><p class="sub">Takvim yılına göre grup özeti (toplam sayılar onaylı skorlardan).</p><div class="tblw"><table><thead><tr><th>Sezon</th><th>Maç</th><th>Sonuçlu</th><th>Sayı</th><th>Maç başı gol</th><th class="nm">Gol kralı</th></tr></thead><tbody>'
    +se.map(s=>'<tr><td><b>'+s.year+'</b></td><td>'+s.matches+'</td><td>'+s.decided+'</td><td>'+s.goals+'</td><td>'+(s.gpm==null?'–':r1(s.gpm))+'</td><td class="nm">'+(s.top?s.top.names.map(esc).join(', ')+' ('+s.top.value+')':'–')+'</td></tr>').join('')+'</tbody></table></div>';
}
function recordsSection(){
  const rc=HSS.records(state.players,statsWeeks(),seasonOpt());
  if(!rc.length)return '';
  const val=r=>r.k==='rating'?r1(r.value):r.value+(r.k==='goals'?' sayı':r.k==='assists'?' asist':' maç');
  return '<h2 style="margin-top:22px">🏅 Rekorlar</h2><p class="sub">Seçili dönemdeki en uzun seriler ve tek maç rekorları.</p><div class="tiles rec">'
    +rc.map(r=>'<div class="tile"><small>'+r.label+'</small><b>'+val(r)+'</b><small>'+r.holders.slice(0,3).map(x=>pl(x.id)?esc(pl(x.id).name):'?').join(', ')+(r.holders.length>3?' +'+(r.holders.length-3):'')+(r.holders.length===1?' · '+fmtShort(r.holders[0].date):'')+'</small></div>').join('')+'</div>';
}
function compareSection(){
  const ps=state.players.filter(p=>!p.guest).sort(byName),C=ui.cmp||(ui.cmp={a:'',b:''});
  if(ps.length<2)return '';
  const sel=k=>'<select class="sel" data-chg="cmpSel" data-k="'+k+'" aria-label="'+(k==='a'?'Birinci':'İkinci')+' oyuncu"><option value="">— oyuncu seç —</option>'+ps.map(p=>'<option value="'+p.id+'" '+(C[k]===p.id?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select>';
  let h='<h2 style="margin-top:22px" id="cmp">⚖️ Oyuncu karşılaştırma</h2><p class="sub">İki oyuncuyu seç: seçili dönemdeki istatistikleri yan yana, birlikte ve karşı karşıya sonuçlarıyla.</p><div class="cmpsel">'+sel('a')+sel('b')+'</div>';
  const A=pl(C.a),B=pl(C.b);
  if(!A||!B||A.id===B.id)return h+'<div class="hint">'+(A&&B?'İki farklı oyuncu seç.':'Karşılaştırmak için iki oyuncu seç.')+'</div>';
  const st=PS(),a=st[A.id],b=st[B.id],hh=HSS.headToHead(statsWeeks(),A.id,B.id,seasonOpt());
  // [etiket, a değeri, b değeri, a gösterim, b gösterim, küçük olan iyi mi]
  const R=[['Maç',a.played,b.played],['Katılım',a.att,b.att,pct(a.att),pct(b.att)],['Sıralama puanı',a.points,b.points],['Galibiyet',a.wins,b.wins],['Beraberlik',a.draws,b.draws,null,null,null],['Mağlubiyet',a.losses,b.losses,null,null,true],
    ['Galibiyet %',a.winRate,b.winRate,pct(a.winRate),pct(b.winRate)],['Sayı',a.goals,b.goals],['Asist',a.assists,b.assists],['S+A / maç',a.gaPer,b.gaPer,a.gaPer==null?'–':r1(a.gaPer),b.gaPer==null?'–':r1(b.gaPer)],
    ['Ort. puan',a.avg,b.avg,r1(a.avg),r1(b.avg)],['En yüksek puan',a.best,b.best,r1(a.best),r1(b.best)],['Haftanın oyuncusu',a.motm,b.motm],['En uzun katılım serisi',a.bestStreak,b.bestStreak]];
  const win=(x,y,low)=>low===null||x==null||y==null||x===y?0:((low?x<y:x>y)?1:2);
  h+='<div class="tblw"><table class="cmp"><thead><tr><th class="nm">'+esc(A.name)+'</th><th></th><th class="nm">'+esc(B.name)+'</th></tr></thead><tbody>'
    +R.map(([l,x,y,xs,ys,low])=>{const w=win(x,y,low===undefined?false:low);return '<tr><td class="'+(w===1?'best':'')+'">'+(xs==null?x:xs)+(w===1?' ✓':'')+'</td><td class="lb">'+l+'</td><td class="'+(w===2?'best':'')+'">'+(ys==null?y:ys)+(w===2?' ✓':'')+'</td></tr>';}).join('')+'</tbody></table></div>';
  h+='<div class="tiles" style="margin-top:12px"><div class="tile"><small>Aynı takımda</small><b>'+hh.together.n+' maç</b><small>'+hh.together.W+' G · '+hh.together.D+' B · '+hh.together.L+' M</small></div>'
    +'<div class="tile"><small>Karşı karşıya</small><b>'+hh.against.n+' maç</b><small>'+esc(A.name)+' '+hh.against.W+' · B '+hh.against.D+' · '+esc(B.name)+' '+hh.against.L+'</small></div>'
    +'<div class="tile"><small>Aynı maçta</small><b>'+hh.both+'</b><small>birlikte kadroda</small></div></div>';
  const ch=multiChart([{name:A.name,color:'var(--accent)',pts:a.ratings},{name:B.name,color:'var(--accent2)',dash:true,pts:b.ratings}],10,[0,5,10]);
  h+='<div class="card"><div class="ch" style="cursor:default">📈 Haftalık puanlar</div><div class="body">'+(ch||'<div class="hint">Grafik için en az 2 puanlı hafta gerekir.</div>')+'</div></div>';
  return h;
}
function balanceSection(){
  const T=state.settings.teams,wk=statsWeeks(),opt=seasonOpt();
  const bl=HSS.balance(state.players,wk,opt,state.settings.fallback).reverse();
  const pr=HSS.pairs(wk,opt,2).sort((x,y)=>y.ppm-x.ppm||y.together-x.together);
  if(!bl.length&&!pr.length)return '';
  let h='<h2 style="margin-top:22px">⚖️ Takım dengesi</h2><p class="sub">Güç: oyuncuların maç öncesi puan ortalamalarının takım ortalaması. Fark küçükse maç dengeliydi. “Sürpriz”: ortalaması düşük takımın kazandığı maç.</p>';
  if(bl.length){
    const fw=bl.filter(b=>b.favWon!==null),ok=fw.filter(b=>b.favWon).length;
    if(fw.length)h+='<div class="hint">Güçlü görünen takım '+fw.length+' maçın '+ok+'’ini kazandı; ortalama güç farkı '+r1(fw.reduce((a,b)=>a+Math.abs(b.diff),0)/fw.length)+'.</div>';
    h+='<div class="tblw"><table><thead><tr><th>Tarih</th><th>'+esc(T[0].name)+'</th><th>'+esc(T[1].name)+'</th><th>Fark</th><th>Skor</th><th></th></tr></thead><tbody>'
     +bl.map(b=>'<tr><td>'+fmtShort(b.date)+'</td><td>'+r1(b.a)+'</td><td>'+r1(b.b)+'</td><td>'+(b.diff>0?'+':'')+r1(b.diff)+'</td><td>'+(b.score&&b.score.a!==''&&b.score.b!==''?esc(b.score.a)+'–'+esc(b.score.b):'')+'</td><td>'+(b.upset?'😮 Sürpriz':'')+'</td></tr>').join('')+'</tbody></table></div>';
  }
  if(pr.length){
    const nm=id=>pl(id)?esc(pl(id).name):'?';
    const bw=HSS.bestWorstPairs(wk,opt,3),pt=(l,e)=>'<div class="tile"><small>'+l+'</small><b style="font-size:15px;margin:4px 0">'+nm(e.a)+' + '+nm(e.b)+'</b><small>'+e.together+' maç · '+e.wins+'G '+e.draws+'B '+e.losses+'M · maç başı '+r1(e.ppm)+'</small></div>';
    if(bw.best)h+='<div class="tiles" style="margin-top:14px">'+pt('🤝 En iyi ikili',bw.best)+(bw.worst?pt('🥶 En kötü ikili',bw.worst):'')+'</div><div class="hint">En az 3 maç aynı takımda oynayanlar arasından.</div>';
    h+='<h3 style="margin:16px 0 6px">🤝 İkililer</h3><p class="sub">Aynı takımda en az 2 kez oynayanlar (maç başına puana göre).</p><div class="tblw"><table><thead><tr><th>İkili</th><th>Birlikte</th><th>G</th><th>B</th><th>M</th><th>Gal. %</th><th>Maç başı puan</th></tr></thead><tbody>'
     +pr.slice(0,10).map(e=>'<tr><td class="nm">'+nm(e.a)+' + '+nm(e.b)+'</td><td>'+e.together+'</td><td>'+e.wins+'</td><td>'+e.draws+'</td><td>'+e.losses+'</td><td>'+pct(e.winRate)+'</td><td><b>'+r1(e.ppm)+'</b></td></tr>').join('')+'</tbody></table></div>';
  }
  return h;
}

/* --- Puanlama --- */
const pubIds=doc=>{const o=[];const add=x=>{if(x&&!o.includes(x))o.push(x);};((doc&&doc.slots&&doc.slots.A)||[]).forEach(add);if(doc&&doc.cfg&&doc.cfg.teams!==1)((doc.slots&&doc.slots.B)||[]).forEach(add);((doc&&doc.attendees)||[]).forEach(add);return o;};
function resultCard(w){
  const m=w._m,fin=m.rst==='final',can=!fin||isAdmin(),dsb=can?'':' disabled',doc=m.published||{};
  const T=state.settings.teams,ids=pubIds(doc).filter(pl),inA=new Set(doc.slots&&doc.slots.A||[]),inB=new Set(doc.cfg&&doc.cfg.teams===2?(doc.slots&&doc.slots.B||[]):[]);
  const st=m.stats||{};
  const goalsOf=set=>ids.filter(id=>set.has(id)).reduce((a,id)=>a+((st[id]||{}).g||0),0);
  const stp=(id,k,n)=>'<span class="stp"><button class="btn sm" aria-label="'+(k==='g'?'Sayı':'Asist')+' azalt" data-act="stat" data-id="'+id+'" data-k="'+k+'" data-d="-1"'+dsb+'>−</button><b>'+n+'</b><button class="btn sm" aria-label="'+(k==='g'?'Sayı':'Asist')+' artır" data-act="stat" data-id="'+id+'" data-k="'+k+'" data-d="1"'+dsb+'>+</button></span>';
  const rows=ids.sort((x,y)=>byName(pl(x),pl(y))).map(id=>{
    const p=pl(id),s=st[id]||{g:0,a:0},col=inA.has(id)?T[0].color:inB.has(id)?T[1].color:'transparent';
    return '<div class="srow"><span class="tdot" style="background:'+col+'"></span><span class="nmcol">'+esc(p.name)+'</span><span class="stc"><small>Sayı</small>'+stp(id,'g',s.g||0)+'</span><span class="stc"><small>Asist</small>'+stp(id,'a',s.a||0)+'</span></div>';
  }).join('');
  const hint=(w.score.a!==''&&w.score.b!=='')?'Kayıtlı sayılar: '+esc(T[0].name)+' '+goalsOf(inA)+' · '+esc(T[1].name)+' '+goalsOf(inB)+' (skorla birebir tutması şart değil).':'';
  return '<div class="card"><div class="ch" style="cursor:default">🏀 Maç sonucu '+(fin?'<span class="badge ok">Onaylandı</span>':'<span class="badge">Açık</span>')+'</div><div class="body">'
   +'<div class="fld"><label>'+esc(T[0].name)+'<input class="cell s" style="width:70px" inputmode="numeric" value="'+esc(w.score.a)+'" data-chg="resScore" data-k="a"'+dsb+'></label><label>'+esc(T[1].name)+'<input class="cell s" style="width:70px" inputmode="numeric" value="'+esc(w.score.b)+'" data-chg="resScore" data-k="b"'+dsb+'></label>'
   +'<label style="flex:1;min-width:200px">Maç notu<input value="'+esc(w.note)+'" data-chg="resNote" placeholder="Opsiyonel"'+dsb+'></label></div>'
   +(rows||'<div class="hint">Kadroda oyuncu yok.</div>')+'<div class="hint">'+hint+'</div>'
   +'<div class="row2"><button class="btn" data-act="resultMsg">💬 Sonuç mesajı</button>'+(isAdmin()?(fin?'<button class="btn dng" data-act="reopenResult">Sonucu yeniden aç</button>':'<button class="btn pri" data-act="finalizeResult">✔ Sonucu onayla</button>'):'')+'</div>'
   +(isAdmin()||fin?'':'<div class="hint">Skor ve sayı/asist bilgilerini herkes girebilir; yönetici onaylayınca sezon sıralamasına işlenir.</div>')+'</div></div>';
}

/* --- Haftanın oyuncusu --- */
function motmData(w){
  const m=w._m.motm;if(!m||!pl(m.player_id))return null;
  const p=pl(m.player_id),doc=w._m.published||{},T=state.settings.teams;
  const t=(doc.slots&&(doc.slots.A||[]).includes(p.id))?0:((doc.cfg&&doc.cfg.teams===2&&(doc.slots.B||[]).includes(p.id))?1:null);
  const st=(w._m.stats||{})[p.id];
  const ts=t==null?null:T[t];
  return {name:p.name,photo:p.photo,teamColor:ts?ts.color:null,color2:ts?ts.color2:null,pattern:ts?ts.pattern:'solid',teamName:ts?ts.name:'',value:m.value,
    goals:st?st.g||0:0,assists:st?st.a||0:0,date:fmtDate(w.date),title:state.settings.title,group:state.groupName};
}
/* Üye oylaması: açıkken üyeler yalnızca kaç kişinin oy verdiğini görür; dağılım yöneticiye ve kapanınca herkese açılır */
function pollBlock(w,lineup){
  const P=w._m.poll||{status:'off'},a=isAdmin(),me=state.me;
  if(P.status==='off')return a?'<div class="lbl">Üye oylaması</div><div class="row2" style="margin-top:0"><button class="btn" data-act="pollSet" data-v="open">🗳 Oylamayı aç</button></div><div class="hint">İsteğe bağlı: üyeler kadrodan bir oyuncuya oy verir, kapatınca birinci haftanın oyuncusu olur (senin seçimin her zaman önceliklidir).</div>':'';
  let h='<div class="lbl">Üye oylaması <span class="badge'+(P.status==='closed'?' ok':'')+'">'+(P.status==='open'?'açık':'kapandı')+' · '+P.voters+' oy</span></div>';
  if(P.status==='open'){
    const self=!state.settings.allowSelfRating&&me.player_id;
    h+='<select class="sel" data-chg="pollVote" aria-label="Haftanın oyuncusu oyun"><option value="">— oyunu seç —</option>'+lineup.filter(p=>p.id!==self).map(p=>'<option value="'+p.id+'" '+(P.mine===p.id?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select>'
      +'<div class="hint">'+(P.mine&&pl(P.mine)?'Oyun: <b>'+esc(pl(P.mine).name)+'</b>. Oylama kapanana kadar değiştirebilirsin.':'Bir oyuncu seç; oylama kapanana kadar değiştirebilirsin.')+' Sonuç oylama kapanınca açıklanır.</div>';
  }
  if(P.counts){
    const rows=Object.entries(P.counts).filter(([id])=>pl(id)).sort((x,y)=>y[1]-x[1]||byName(pl(x[0]),pl(y[0]))),mx=rows.length?rows[0][1]:1;
    h+=rows.length?'<div class="pollres">'+rows.map(([id,n])=>'<div class="srow"><span class="nmcol">'+esc(pl(id).name)+'</span><span class="pbar" aria-hidden="true"><i style="width:'+Math.round(n/mx*100)+'%"></i></span><b>'+n+'</b></div>').join('')+'</div>':'<div class="hint">Henüz oy yok.</div>';
  }
  if(a)h+='<div class="row2">'+(P.status==='open'?'<button class="btn pri" data-act="pollSet" data-v="close">Oylamayı kapat ve sonucu açıkla</button>':'<button class="btn" data-act="pollSet" data-v="open">Yeniden aç</button>')+'<button class="btn dng" data-act="pollSet" data-v="reset">İptal et</button></div>';
  return h;
}
function motmCard(w){
  const m=w._m.motm,d=motmData(w),P=w._m.poll||{status:'off'};
  if(!d&&!isAdmin()&&P.status==='off')return '';
  const lineup=pubIds(w._m.published||{}).filter(pl).sort((x,y)=>byName(pl(x),pl(y)));
  let h='<div class="card"><div class="ch" style="cursor:default">🏆 Haftanın oyuncusu'+(m?' <span class="badge">'+(m.auto?'otomatik':m.poll?'üye oylaması':'yönetici seçti')+'</span>':'')+'</div><div class="body">';
  if(d)h+='<div class="motm">'+HSP.motmCardSVG(d)+'</div><div class="row2"><button class="btn" data-act="motmPng">🖼 PNG</button><button class="btn" data-act="motmShare">📤 Paylaş</button><button class="btn" data-act="motmMsg">💬 WhatsApp</button></div>';
  else h+='<div class="hint" style="margin:0">Puanlar kesinleşince en yüksek puanlı oyuncu otomatik seçilir (eşitlikte sayı+asist).'+(isAdmin()?' İstersen aşağıdan sen seç ya da üye oylaması aç.':'')+'</div>';
  h+=pollBlock(w,lineup.map(pl));
  if(isAdmin())h+='<label class="lbl">Yönetici seçimi</label><select class="sel" data-chg="motmPick"><option value="">Otomatik (oylama birincisi / en yüksek puan)</option>'+lineup.map(p=>'<option value="'+p.id+'" '+(m&&!m.auto&&m.player_id===p.id?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select><div class="hint">Gelecek haftanın kadrosunda bu oyuncunun yanında ⭐ ödül simgesi görünür.</div>';
  return h+'</div></div>';
}

function resultText(w){
  const T=state.settings.teams,doc=w._m.published||{},st=w._m.stats||{};
  const ids=pubIds(doc).filter(pl);
  const list=k=>ids.filter(id=>(st[id]||{})[k]>0).sort((x,y)=>st[y][k]-st[x][k]).map(id=>pl(id).name+(st[id][k]>1?' ('+st[id][k]+')':''));
  let t='🏀 *Maç sonucu — '+HSP.dayName(w.date)+' '+fmtDate(w.date)+'*\n';
  if(w.score.a!==''&&w.score.b!=='')t+='\n'+T[0].name+' *'+w.score.a+' – '+w.score.b+'* '+T[1].name+'\n';
  const g=list('g'),a=list('a');
  if(g.length)t+='\n🏀 Sayılar: '+g.join(', ');
  if(a.length)t+='\n🅰 Asistler: '+a.join(', ');
  if(w.note)t+='\n\n'+w.note;
  return t+'\n\n🔗 '+location.origin+'/?hafta='+w.id;
}
async function loadRate(id){
  const R=ui.rate[id]||(ui.rate[id]={});
  if(R.loading)return;
  R.loading=true;
  try{
    const b=await api('GET','/api/weeks/'+id+'/ballot');
    if(b.status===200)R.ballot=b.json;else R.err=errMsg(b);
    if(b.status===200&&isAdmin()){const a=await api('GET','/api/weeks/'+id+'/ratings');if(a.status===200){R.admin=a.json;R.excl=R.excl||new Set();R.over=R.over||{};}}
  }catch(e){R.err='Bağlantı hatası';}
  R.rev=API.rev;R.loading=false;
  if(state&&ui.tab==='puan'&&cur().id===id)render();
}
const rateOpts=sel=>'<option value="">–</option>'+Array.from({length:21},(_,i)=>i/2).map(v=>'<option value="'+v+'"'+(sel===v?' selected':'')+'>'+v+'</option>').join('');
function adminAvg(R,pid){
  const p=R.admin.players.find(x=>x.player_id===pid);if(!p)return null;
  const v=p.ballots.filter(b=>!R.excl.has(b.rater_id)).map(b=>b.value);
  return v.length?{avg:v.reduce((a,b)=>a+b,0)/v.length,n:v.length}:null;
}
function viewRate(){
  const w=cur(),m=w._m;
  let h='<h2>Maç sonu — '+fmtDate(w.date)+'</h2><p class="sub">Yönetici kadroyu yayınlayınca o haftanın kadrosundaki herkese puan verebilirsin. Üyelerin verdiği puanların ortalaması alınır, yönetici onaylayınca kesinleşir ve otomatik kadro kurmada kullanılır.</p>';
  if(!m.published){
    const pubs=weeksSorted().filter(x=>x._m.published).reverse();
    return h+'<div class="card"><div class="empty"><h3>Bu haftanın kadrosu henüz yayınlanmadı</h3>Puanlama, yönetici kadroyu yayınladıktan sonra açılır.'+(pubs.length?'<div class="row2" style="justify-content:center;margin-top:12px"><button class="btn pri" data-act="gotoWeek" data-id="'+pubs[0].id+'">Son yayınlanan haftaya git ('+fmtDate(pubs[0].date)+')</button></div>':'')+'</div></div>';
  }
  const R=ui.rate[w.id];
  if(!R||(R.rev!==API.rev&&!R.loading)){loadRate(w.id);return h+'<div class="empty">Yükleniyor…</div>';}
  if(R.loading)return h+'<div class="empty">Yükleniyor…</div>';
  if(R.err)return h+'<div class="empty">Puanlama bilgisi alınamadı: '+esc(R.err)+'</div>';
  const B=R.ballot,fin=B.status==='final',stt=fin?'<span class="badge ok">Kesinleşti</span>':'<span class="badge">Oylama açık</span>';
  h+=resultCard(w)+motmCard(w);
  const ids=B.rateable.filter(id=>pl(id)&&!( !B.allow_self&&id===B.self_player_id)).map(pl).sort(byName);
  if(fin){
    const o=m.official;
    h+='<div class="card"><div class="ch" style="cursor:default">Kesinleşen puanlar '+stt+'</div><div class="body"><div class="tblw"><table><thead><tr><th class="nm">Oyuncu</th><th>Puan</th><th>Oy</th></tr></thead><tbody>'
      +B.rateable.map(pl).filter(Boolean).sort(byName).map(p=>{const x=o[p.id];return '<tr><td class="nm">'+esc(p.name)+'</td><td>'+(x?'<b>'+r1(x.value)+'</b>'+(x.overridden?' <span class="hint" title="Yönetici düzeltti">✎</span>':''):'–')+'</td><td>'+(x?x.voters:'')+'</td></tr>';}).join('')+'</tbody></table></div></div></div>';
  }else{
    const done=ids.filter(p=>typeof B.mine[p.id]==='number').length;
    h+='<div class="card"><div class="ch" style="cursor:default">Senin puanların '+stt+'<span class="meta">'+done+'/'+ids.length+' oyuncu</span></div><div class="body">'
      +(B.self_player_id&&!B.allow_self?'<div class="hint" style="margin:0 0 6px">Kendine puan veremezsin; listede yoksun.</div>':'')
      +(ids.length?ids.map(p=>'<div class="srow"><span class="nmcol">'+esc(p.name)+(p.num!=null&&p.num!==''?' <small class="hint">#'+esc(p.num)+'</small>':'')+'</span><select class="rsel" aria-label="'+esc(p.name)+' puanı" data-chg="ballot" data-id="'+p.id+'">'+rateOpts(B.mine[p.id])+'</select></div>').join(''):'<div class="hint">Puanlanacak oyuncu yok.</div>')
      +'<div class="hint">0–10 arası, 0,5 adımlarla. Seçimin otomatik kaydedilir; oylama kapanana kadar değiştirebilirsin.</div></div></div>';
  }
  if(isAdmin()&&R.admin)h+=adminRatePanel(w,R,fin);
  return h;
}
function adminRatePanel(w,R,fin){
  const A=R.admin;
  const raters=A.raters.map(r=>'<label class="chk"><input type="checkbox" data-chg="excl" data-id="'+r.id+'" '+(R.excl.has(r.id)?'':'checked')+(fin?' disabled':'')+'> '+esc(r.name)+' <small class="hint">('+r.count+' puan)</small></label>').join('')||'<div class="hint">Henüz kimse puan vermedi.</div>';
  const rows=A.players.map(x=>pl(x.player_id)?x:null).filter(Boolean).sort((a,b)=>byName(pl(a.player_id),pl(b.player_id))).map(x=>{
    const p=pl(x.player_id),calc=adminAvg(R,p.id),of=A.official[p.id];
    const shown=fin?(of?of.value:''):(R.over[p.id]!==undefined?R.over[p.id]:(calc?Math.round(calc.avg*10)/10:(of&&of.overridden?of.value:'')));
    return '<tr><td class="nm">'+esc(p.name)+'</td><td>'+(calc?calc.n:0)+'</td><td>'+(calc?r1(calc.avg):'–')+'</td><td><input class="rate" type="number" min="0" max="10" step="0.1" aria-label="'+esc(p.name)+' kesin puanı" value="'+esc(shown)+'" data-chg="over" data-id="'+p.id+'"'+(fin?' disabled':'')+'></td></tr>';
  }).join('');
  return '<div class="card"><div class="ch" style="cursor:default">🛡 Yönetici: puanları onayla</div><div class="body">'
    +'<div class="lbl">Hesaba katılacak üyeler</div>'+raters
    +'<div class="tblw" style="margin-top:8px"><table><thead><tr><th class="nm">Oyuncu</th><th>Oy</th><th>Ortalama</th><th>Kesin puan</th></tr></thead><tbody>'+rows+'</tbody></table></div>'
    +'<div class="hint">“Kesin puan” kutusu ortalamayla doldurulur; değiştirirsen yönetici düzeltmesi olarak kaydedilir.</div>'
    +'<div class="row2">'+(fin?'<button class="btn dng" data-act="reopenRate">Puanlamayı yeniden aç</button>':'<button class="btn pri" data-act="finalizeRate">✔ Puanları onayla ve kesinleştir</button>')+'</div></div></div>';
}
function heat(v){if(typeof v!=='number')return '';const h=clamp((v-3)/6,0,1)*120;return 'background:hsl('+h+' 65% 48% / .28)';}
function spark(arr){
  if(arr.length<2)return '';
  const a=arr.slice(-10),W=84,H=22,p=3;
  const pts=a.map((v,i)=>[p+i*(W-2*p)/(a.length-1),H-p-clamp(v/10,0,1)*(H-2*p)]);
  return '<svg class="spark" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'"><polyline fill="none" stroke="currentColor" stroke-width="1.6" points="'+pts.map(q=>q.map(n=>n.toFixed(1)).join(',')).join(' ')+'"/><circle cx="'+pts[pts.length-1][0].toFixed(1)+'" cy="'+pts[pts.length-1][1].toFixed(1)+'" r="2.2" fill="currentColor"/></svg>';
}
function viewHist(){
  const wsAll=weeksSorted(),HN=16;
  const ws=ui.histAll||wsAll.length<=HN?wsAll:wsAll.slice(-HN); // sütunlar: varsayılan son 16 hafta (ortalamalar yine tüm haftalardan)
  let rows=state.players.map(p=>{
    const arr=wsAll.filter(w=>typeof w.ratings[p.id]==='number').map(w=>w.ratings[p.id]);
    return {p,arr,st:statsFromArr(arr),att:wsAll.filter(w=>w.attendees.includes(p.id)).length};
  });
  const k=ui.sort.key,d=ui.sort.dir;
  rows.sort((a,b)=>{
    if(k==='name')return d*a.p.name.localeCompare(b.p.name,'tr');
    const va=k==='att'?a.att:(a.st[k]==null?-1:a.st[k]),vb=k==='att'?b.att:(b.st[k]==null?-1:b.st[k]);
    return d*(va-vb)||a.p.name.localeCompare(b.p.name,'tr');
  });
  const th=(key,label,cls)=>'<th class="srt '+(cls||'')+'" tabindex="0" role="button" data-act="sort" data-k="'+key+'">'+label+(ui.sort.key===key?(ui.sort.dir>0?' ▲':' ▼'):'')+'</th>';
  const head='<tr>'+th('name','Oyuncu','nm')+ws.map(w=>'<th title="'+fmtDate(w.date)+(w.note?' — '+esc(w.note):'')+'">'+fmtShort(w.date)+(w.score.a!==''&&w.score.b!==''?'<br><small>'+esc(w.score.a)+'-'+esc(w.score.b)+'</small>':'')+'</th>').join('')+th('att','Katılım')+th('avg','Ort.')+th('last','Son '+state.settings.lastN)+th('weighted','Ağırlıklı')+'<th>Trend</th></tr>';
  const body=rows.map(r=>'<tr><td class="nm">'+esc(r.p.name)+(r.p.active===false?' <span class="hint">(pasif)</span>':'')+'</td>'
    +ws.map(w=>{const v=w.ratings[r.p.id],at=w.attendees.includes(r.p.id);return '<td style="'+heat(v)+'">'+(typeof v==='number'?r1(v):(at?'•':''))+'</td>';}).join('')
    +'<td>'+r.att+'/'+wsAll.length+'</td><td><b>'+r1(r.st.avg)+'</b></td><td>'+r1(r.st.last)+'</td><td>'+r1(r.st.weighted)+'</td><td style="color:var(--accent)">'+spark(r.arr)+'</td></tr>').join('');
  return '<h2>Geçmiş puanlar</h2><p class="sub">Haftalara göre puanlar. • işareti geldi ama puanlanmadı demek. Başlığa tıklayarak sıralayabilirsin.</p>'
   +(wsAll.length>HN?'<div class="row2" style="margin:0 0 8px"><button class="btn sm" data-act="histAll">'+(ui.histAll?'Yalnızca son '+HN+' haftayı göster':'Tüm haftaları göster ('+wsAll.length+')')+'</button></div>':'')
   +(state.players.length?'<div class="tblw"><table><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div>':'<div class="empty">Henüz oyuncu yok.</div>');
}
