/* İstatistik hesapları (saf fonksiyonlar). Tarayıcıda: HSS, Node'da: require.
   Hafta girdisi: {id,date,doc(yayınlanan kadro),score:{a,b},final(sonuç onaylı mı),ratings:{pid:değer},stats:{pid:{g,a}},motm:pid|null} */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.HSS=factory();})(typeof self!=='undefined'?self:this,function(){
'use strict';
const today=()=>new Date(Date.now()+3*3600e3).toISOString().slice(0,10);
function lineupIds(doc){
  const o=[],add=x=>{if(x&&!o.includes(x))o.push(x);};
  if(!doc)return o;
  (doc.slots&&doc.slots.A||[]).forEach(add);
  if(!doc.cfg||doc.cfg.teams!==1)(doc.slots&&doc.slots.B||[]).forEach(add);
  (doc.attendees||[]).forEach(add);
  return o;
}
function teamOf(doc,pid){
  if(doc&&doc.slots&&(doc.slots.A||[]).includes(pid))return 0;
  if(doc&&doc.cfg&&doc.cfg.teams===2&&doc.slots&&(doc.slots.B||[]).includes(pid))return 1;
  return null;
}
const hasScore=w=>!!(w&&w.score&&w.score.a!==''&&w.score.b!==''&&w.score.a!=null&&w.score.b!=null);
// takımın maç sonucu: 'W' | 'D' | 'L' | null
function resultFor(w,t){
  if(!w.final||!hasScore(w)||t==null||!w.doc.cfg||w.doc.cfg.teams!==2)return null;
  const a=+w.score.a,b=+w.score.b;
  if(!(a>=0&&b>=0))return null;
  const mine=t===0?a:b,opp=t===0?b:a;
  return mine>opp?'W':mine<opp?'L':'D';
}
function matches(weeks,opt){
  opt=opt||{};
  const td=opt.today||today();
  return weeks.filter(w=>w.doc&&w.date<=td&&(!opt.from||w.date>=opt.from)&&(!opt.to||w.date<=opt.to))
    .sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id)));
}
function blank(){return {played:0,total:0,att:null,wins:0,draws:0,losses:0,decided:0,winRate:null,points:0,goals:0,assists:0,ga:0,gaPer:null,
  avg:null,last:null,best:null,ratings:[],form:[],motm:0,streak:0,bestStreak:0,lastDate:null,hatTricks:0,cleanSheets:0};}
function allStats(players,weeks,opt){
  const ms=matches(weeks,opt),out={};
  players.forEach(p=>out[p.id]=blank());
  const run={};
  ms.forEach(w=>{
    const ids=new Set(lineupIds(w.doc));
    players.forEach(p=>{
      const s=out[p.id];s.total++;
      if(!ids.has(p.id)){run[p.id]=0;return;}
      s.played++;s.lastDate=w.date;
      run[p.id]=(run[p.id]||0)+1;if(run[p.id]>s.bestStreak)s.bestStreak=run[p.id];
      const t=teamOf(w.doc,p.id),r=resultFor(w,t);
      if(r){s.decided++;s.form.push({date:w.date,res:r});if(r==='W'){s.wins++;s.points+=3;}else if(r==='D'){s.draws++;s.points+=1;}else s.losses++;}
      const st=w.final&&w.stats&&w.stats[p.id];
      if(st){s.goals+=st.g||0;s.assists+=st.a||0;if((st.g||0)>=20)s.hatTricks++;}
      const v=w.ratings&&w.ratings[p.id];
      if(typeof v==='number')s.ratings.push({date:w.date,value:v});
      if(w.motm&&w.motm===p.id)s.motm++;
    });
  });
  players.forEach(p=>{
    const s=out[p.id];
    s.streak=run[p.id]||0;
    s.att=s.total?s.played/s.total:null;
    s.winRate=s.decided?s.wins/s.decided:null;
    s.ga=s.goals+s.assists;s.gaPer=s.played?s.ga/s.played:null;
    if(s.ratings.length){
      const v=s.ratings.map(x=>x.value);
      s.avg=v.reduce((a,b)=>a+b,0)/v.length;s.last=v[v.length-1];s.best=Math.max.apply(null,v);
    }
  });
  return out;
}
/* Sıralama: oynamayanlar (0 maç) listelenmez */
function rankRows(players,stats,o){
  o=o||{};const key=o.key||'points',dir=o.dir||-1;
  const val=(s,p)=>key==='name'?p.name:(key==='winRate'||key==='att'||key==='avg'||key==='gaPer'?(s[key]==null?-1:s[key]):s[key]);
  return players.filter(p=>stats[p.id]&&stats[p.id].played>0).map(p=>({p,s:stats[p.id]})).sort((a,b)=>{
    const x=val(a.s,a.p),y=val(b.s,b.p);
    if(key==='name')return dir*String(x).localeCompare(String(y),'tr');
    return dir*(x-y)||b.s.points-a.s.points||b.s.ga-a.s.ga||a.p.name.localeCompare(b.p.name,'tr');
  });
}
/* Krallar: [{k,label,names:[],value}] */
function kings(players,stats,o){
  o=o||{};const minM=o.minMatches||3;
  const pick=(k,label,filter,fmt)=>{
    let best=null,names=[];
    players.forEach(p=>{const s=stats[p.id];if(!s||!s.played||(filter&&!filter(s)))return;const v=s[k];if(v==null||!(v>0))return;
      if(best==null||v>best+1e-9){best=v;names=[p.name];}else if(Math.abs(v-best)<=1e-9)names.push(p.name);});
    return best==null?null:{k,label,names,value:fmt?fmt(best):best};
  };
  return [pick('goals','Sayı kralı'),pick('assists','Asist kralı'),pick('played','En çok oynayan'),pick('motm','Haftanın oyuncusu'),
    o.withRatings?pick('avg','En yüksek ort. puan',s=>s.ratings.length>=minM,v=>Math.round(v*10)/10):null].filter(Boolean);
}
/* İkililer: aynı takımda oynayan (kadroda yer alan) oyuncu çiftlerinin sonuçları. Yalnızca onaylı sonuçlu 2 takımlı maçlar. */
function pairs(weeks,opt,minTogether){
  const ms=matches(weeks,opt),map={};
  minTogether=minTogether||1;
  ms.forEach(w=>{
    if(!w.final||!hasScore(w)||!w.doc.cfg||w.doc.cfg.teams!==2)return;
    [0,1].forEach(t=>{
      const r=resultFor(w,t);if(!r)return;
      const team=(w.doc.slots&&w.doc.slots[t?'B':'A']||[]).filter(Boolean).slice().sort();
      for(let i=0;i<team.length;i++)for(let j=i+1;j<team.length;j++){
        const k=team[i]+'|'+team[j],e=map[k]||(map[k]={a:team[i],b:team[j],together:0,W:0,D:0,L:0});
        e.together++;e[r]++;
      }
    });
  });
  return Object.values(map).filter(e=>e.together>=minTogether).map(e=>({a:e.a,b:e.b,together:e.together,wins:e.W,draws:e.D,losses:e.L,winRate:e.W/e.together,ppm:(3*e.W+e.D)/e.together}));
}
/* Takım dengesi: her maç için iki takımın maç ÖNCESİ ortalama gücü (oyuncunun önceki haftalardaki puan ortalaması; yoksa fallback). */
function balance(players,weeks,opt,fallback){
  const ms=matches(weeks,opt),hist={},out=[];
  fallback=typeof fallback==='number'?fallback:6;
  const strength=id=>{const h=hist[id];return h&&h.length?h.reduce((a,b)=>a+b,0)/h.length:fallback;};
  ms.forEach(w=>{
    if(w.doc&&w.doc.cfg&&w.doc.cfg.teams===2&&w.doc.slots){
      const A=(w.doc.slots.A||[]).filter(Boolean),B=(w.doc.slots.B||[]).filter(Boolean);
      if(A.length&&B.length){
        const avg=ids=>ids.reduce((a,id)=>a+strength(id),0)/ids.length,a=avg(A),b=avg(B);
        const ra=w.final&&hasScore(w)?resultFor(w,0):null;
        out.push({id:w.id,date:w.date,a,b,diff:a-b,na:A.length,nb:B.length,score:w.score||null,result:ra,
          upset:ra&&Math.abs(a-b)>=0.3?((a>b&&ra==='L')||(a<b&&ra==='W')):false,
          favWon:ra&&Math.abs(a-b)>=0.3?((a>b&&ra==='W')||(a<b&&ra==='L')):null});
      }
    }
    Object.keys(w.ratings||{}).forEach(id=>{if(typeof w.ratings[id]==='number')(hist[id]=hist[id]||[]).push(w.ratings[id]);});
  });
  return out;
}
/* Rozetler: istatistiklerden hesaplanır. Her rozet {id,icon,name,desc,earned,detail}. */
const BADGES=[
  {id:'veteran',icon:'🎖️',name:'Veteran',desc:'10 maç oyna',test:s=>s.played>=10,detail:s=>s.played+' maç'},
  {id:'sadik',icon:'🔥',name:'Sadık',desc:'Üst üste 4 maça katıl',test:s=>s.bestStreak>=4,detail:s=>'en uzun seri '+s.bestStreak},
  {id:'devamli',icon:'💯',name:'Hiç kaçırmadı',desc:'En az 4 maçta %100 katılım',test:s=>s.total>=4&&s.played===s.total,detail:s=>s.played+'/'+s.total},
  {id:'hattrick',icon:'🔥',name:'Sayı patlaması',desc:'Bir maçta 20+ sayı at',test:s=>s.hatTricks>=1,detail:s=>s.hatTricks+' kez'},
  {id:'golcu',icon:'🏀',name:'Sayı makinesi',desc:'Toplam 100 sayı',test:s=>s.goals>=100,detail:s=>s.goals+' sayı'},
  {id:'asist',icon:'🎯',name:'Asist ustası',desc:'Toplam 25 asist',test:s=>s.assists>=25,detail:s=>s.assists+' asist'},
  {id:'yildiz',icon:'⭐',name:'Haftanın oyuncusu',desc:'En az 1 kez haftanın oyuncusu ol',test:s=>s.motm>=1,detail:s=>s.motm+' kez'},
  {id:'efsane',icon:'🏆',name:'Efsane',desc:'3 kez haftanın oyuncusu ol',test:s=>s.motm>=3,detail:s=>s.motm+' kez'},
  {id:'duvar',icon:'🧱',name:'Kazanmayı bilir',desc:'Toplam 10 galibiyet',test:s=>s.wins>=10,detail:s=>s.wins+' galibiyet'},
  {id:'galip',icon:'🥇',name:'Galibiyet abonesi',desc:'En az 5 sonuçlu maçta %70+ galibiyet',test:s=>s.decided>=5&&s.winRate>=0.7,detail:s=>Math.round(s.winRate*100)+'%'}
];
function badges(s){return BADGES.map(b=>({id:b.id,icon:b.icon,name:b.name,desc:b.desc,earned:!!b.test(s),detail:b.detail(s)}));}
/* Sezon (takvim yılı) özeti: [{year,matches,decided,goals,gpm,top:{names,value}|null,stats}] — yeni yıl önce */
function seasons(players,weeks,opt){
  const td=(opt&&opt.today)||today(),ms=matches(weeks,{today:td}),years=[];
  ms.forEach(w=>{const y=w.date.slice(0,4);if(!years.includes(y))years.push(y);});
  return years.sort().reverse().map(y=>{
    const o={today:td,from:y+'-01-01',to:y+'-12-31'},st=allStats(players,weeks,o),m=matches(weeks,o);
    let goals=0,decided=0;
    m.forEach(w=>{if(w.final&&hasScore(w)){decided++;goals+=(+w.score.a||0)+(+w.score.b||0);}});
    const kg=kings(players,st).find(k=>k.k==='goals')||null;
    return {year:y,matches:m.length,decided,goals,gpm:decided?goals/decided:null,top:kg?{names:kg.names,value:kg.value}:null,stats:st};
  });
}
/* İki oyuncu: aynı takımda ve karşı karşıya sonuçları (yalnızca onaylı sonuçlu 2 takımlı maçlar). against.W: a'nın galibiyeti */
function headToHead(weeks,a,b,opt){
  const o={together:{n:0,W:0,D:0,L:0},against:{n:0,W:0,D:0,L:0},both:0};
  matches(weeks,opt).forEach(w=>{
    const ids=lineupIds(w.doc);if(!ids.includes(a)||!ids.includes(b))return;
    o.both++;
    const ta=teamOf(w.doc,a),tb=teamOf(w.doc,b),r=resultFor(w,ta);
    if(!r||ta==null||tb==null)return;
    const e=ta===tb?o.together:o.against;e.n++;e[r]++;
  });
  return o;
}
/* Form çizgisi: sonuçlu maçlarda kayan n maçlık maç başı puan (G=3, B=1). form: allStats().form */
function formSeries(form,n){
  n=n||5;const pts={W:3,D:1,L:0},out=[];
  for(let i=0;i<form.length;i++){
    const win=form.slice(Math.max(0,i-n+1),i+1);
    out.push({date:form[i].date,value:win.reduce((s,f)=>s+pts[f.res],0)/win.length,n:win.length});
  }
  return out;
}
/* Seri ve maç rekorları: [{k,label,value,holders:[{id,date}]}] (değeri 0 olanlar listelenmez; eşitlikte hepsi) */
function records(players,weeks,opt){
  const ms=matches(weeks,opt),best={};
  const put=(k,v,id,date)=>{if(!(v>0))return;const b=best[k];if(!b||v>b.value+1e-9)best[k]={value:v,holders:[{id,date}]};else if(Math.abs(v-b.value)<=1e-9&&!b.holders.some(h=>h.id===id))b.holders.push({id,date});};
  players.forEach(p=>{
    let win=0,unb=0,loss=0,att=0,sc=0;
    ms.forEach(w=>{
      if(!lineupIds(w.doc).includes(p.id)){att=0;return;}
      att++;put('att',att,p.id,w.date);
      const r=resultFor(w,teamOf(w.doc,p.id));
      if(r){
        win=r==='W'?win+1:0;unb=r!=='L'?unb+1:0;loss=r==='L'?loss+1:0;
        put('win',win,p.id,w.date);put('unbeaten',unb,p.id,w.date);put('loss',loss,p.id,w.date);
      }
      if(w.final){
        const g=(w.stats&&w.stats[p.id]&&w.stats[p.id].g)||0,a=(w.stats&&w.stats[p.id]&&w.stats[p.id].a)||0;
        sc=g>0?sc+1:0;put('scoring',sc,p.id,w.date);put('goals',g,p.id,w.date);put('assists',a,p.id,w.date);
      }
      const v=w.ratings&&w.ratings[p.id];
      if(typeof v==='number')put('rating',v,p.id,w.date);
    });
  });
  const L=[['win','En uzun galibiyet serisi'],['unbeaten','En uzun yenilmezlik serisi'],['loss','En uzun mağlubiyet serisi'],['att','En uzun katılım serisi'],['scoring','Üst üste sayı attığı maç'],['goals','Bir maçta en çok sayı'],['assists','Bir maçta en çok asist'],['rating','En yüksek haftalık puan']];
  return L.filter(x=>best[x[0]]).map(x=>({k:x[0],label:x[1],value:best[x[0]].value,holders:best[x[0]].holders}));
}
/* En iyi / en kötü ikili: en az min maç birlikte oynayanlardan (maç başı puan; eşitlikte daha çok maç) */
function bestWorstPairs(weeks,opt,min){
  const pr=pairs(weeks,opt,min||3);
  if(!pr.length)return {best:null,worst:null};
  const s=pr.slice().sort((x,y)=>y.ppm-x.ppm||y.together-x.together||(x.a+x.b<y.a+y.b?-1:1));
  const w=pr.slice().sort((x,y)=>x.ppm-y.ppm||y.together-x.together||(x.a+x.b<y.a+y.b?-1:1));
  return {best:s[0],worst:pr.length>1&&w[0]!==s[0]?w[0]:null};
}
return {today,lineupIds,teamOf,hasScore,resultFor,matches,allStats,rankRows,kings,pairs,balance,badges,seasons,headToHead,formSeries,records,bestWorstPairs};
});
