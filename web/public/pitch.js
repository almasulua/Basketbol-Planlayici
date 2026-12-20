/* Ortak çizim modülü: sahada diziliş, forma/kart, PNG dışa aktarma. Global: HSP */
(function(global){
'use strict';
let C=null;
const tk=t=>TK[t];
const ROLE_NAMES={G:'Guard',F:'Forvet',C:'Pivot'};
const PATTERNS=[['solid','Düz'],['vstripe','Dikey çizgili'],['hstripe','Yatay çizgili'],['half','Yarım'],['sleeves','Farklı kol'],['sash','Çapraz şerit']];
const PRESETS=[
  {n:'Kırmızı',c:'#d62828',c2:'#ffffff',p:'solid',num:'#ffffff'},
  {n:'Mavi',c:'#1d4ed8',c2:'#ffffff',p:'solid',num:'#ffffff'},
  {n:'Beyaz',c:'#f4f4f4',c2:'#1d4ed8',p:'solid',num:'#111111'},
  {n:'Siyah',c:'#1f2328',c2:'#ffffff',p:'solid',num:'#ffffff'},
  {n:'Sarı',c:'#f6c90e',c2:'#111111',p:'solid',num:'#111111'},
  {n:'Turuncu',c:'#ea580c',c2:'#ffffff',p:'solid',num:'#ffffff'},
  {n:'Mor',c:'#7c3aed',c2:'#ffffff',p:'solid',num:'#ffffff'},
  {n:'Koyu yeşil',c:'#0f6b3a',c2:'#ffffff',p:'solid',num:'#ffffff'},
  {n:'Kırmızı-Beyaz çizgili',c:'#d62828',c2:'#ffffff',p:'vstripe',num:'#111111'},
  {n:'Mavi-Beyaz çizgili',c:'#1d4ed8',c2:'#ffffff',p:'vstripe',num:'#111111'},
  {n:'Siyah-Beyaz çizgili',c:'#1f2328',c2:'#ffffff',p:'vstripe',num:'#d62828'},
  {n:'Sarı-Lacivert yarım',c:'#f6c90e',c2:'#0b2a5b',p:'half',num:'#ffffff'},
  {n:'Sarı-Kırmızı farklı kol',c:'#f6c90e',c2:'#d62828',p:'sleeves',num:'#111111'},
  {n:'Beyaz-Mavi şerit',c:'#f4f4f4',c2:'#1d4ed8',p:'sash',num:'#111111'}
];
// [diziliş, not]; ilk eleman önerilen (★)
const FORMATIONS={
  3:[['1-1-1','Dengeli: guard, forvet, pivot'],['2-1','2 guard + 1 forvet, hızlı oyun'],['1-2','1 guard + 2 uzun, ribaund ağırlıklı']],
  4:[['2-1-1','Dengeli: 2 guard, forvet, pivot'],['1-2-1','Elmas: 2 forvet'],['2-2','2 guard + 2 uzun'],['1-1-2','Çift pivotlu, iç oyun']],
  5:[['2-2-1','Klasik: 2 guard, 2 forvet, pivot'],['1-2-2','Çift pivotlu, iç oyun ağırlıklı'],['2-1-2','2 guard + forvet + 2 pivot'],['1-3-1','Kanat ağırlıklı, hızlı oyun'],['3-1-1','Üç guard, dışarıdan şut']]
};
const SIZES=[3,4,5];
const TK=['A','B'];

const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const pad=n=>String(n).padStart(2,'0');
const fmtDate=iso=>{const [y,m,d]=iso.split('-');return d+'.'+m+'.'+y;};
const r1=v=>v==null||isNaN(v)?'–':(Math.round(v*10)/10).toFixed(1);
function lum(hex){const h=(hex||'#000').replace('#','');const n=parseInt(h.length===3?h.split('').map(c=>c+c).join(''):h,16);const r=n>>16&255,g=n>>8&255,b=n&255;return (0.299*r+0.587*g+0.114*b)/255;}
const contrast=hex=>lum(hex)>0.62?'#111111':'#ffffff';

// Rol: 1. hat guard (G), son hat pivot (C), aradakiler forvet (F). İki hatlıda: guard + forvet.
function roleOf(li,k){return li===0?'G':(li===k-1?(k===2?'F':'C'):'F');}
function layout(size,f,t,nTeams){
  const parts=f.split('-').map(Number),k=parts.length,half=nTeams===2;
  // 2 takım: her takım kendi yarı sahasını savunur (guard orta çizgiye yakın, pivot kendi potasına yakın).
  // 1 takım: tüm saha, karşı potaya hücum (pivot pota altında).
  const gX=half?0.42:0.5,cX=half?0.17:0.86;
  const out=[];
  parts.forEach((n,li)=>{
    const x=k===1?(gX+cX)/2:gX+(cX-gX)*li/(k-1);
    const role=roleOf(li,k);
    for(let j=0;j<n;j++)out.push({role,x,y:n===1?0.5:0.14+0.72*(j+0.5)/n,line:li});
  });
  return t===1?out.map(o=>Object.assign({},o,{x:1-o.x,y:1-o.y})):out;
}
const wLayout=(w,t)=>layout(w.cfg.sizes[t],w.cfg.formations[t],t,w.cfg.teams);
function posOf(w,t,i){const c=w.custom[tk(t)][i];if(c)return c;const l=wLayout(w,t)[i];return {x:l.x,y:l.y};}
const SHIRT='M10 6 L2 12 L7 20 L11 17 L11 36 L29 36 L29 17 L33 20 L38 12 L30 6 C27 9.5 13 9.5 10 6 Z';
function jerseyInner(c1,c2,pat,clip){
  let g='<path d="'+SHIRT+'" fill="'+c1+'"/><g clip-path="url(#'+clip+')" fill="'+c2+'">';
  if(pat==='vstripe'){for(let i=1;i<8;i+=2)g+='<rect x="'+i*5+'" y="0" width="5" height="40"/>';}
  else if(pat==='hstripe'){for(const y of [10,22,34])g+='<rect x="0" y="'+y+'" width="40" height="6"/>';}
  else if(pat==='half'){g+='<rect x="20" y="0" width="20" height="40"/>';}
  else if(pat==='sleeves'){g+='<rect x="0" y="0" width="11" height="40"/><rect x="29" y="0" width="11" height="40"/>';}
  else if(pat==='sash'){g+='<polygon points="7,4 17,4 33,38 23,38"/>';}
  g+='</g><path d="'+SHIRT+'" fill="none" stroke="rgba(0,0,0,.55)" stroke-width="1.2" stroke-linejoin="round"/>';
  g+='<path d="M15 6.6 C17 10.5 23 10.5 25 6.6" fill="none" stroke="rgba(0,0,0,.4)" stroke-width="1.2"/>';
  return g;
}
function jerseyIcon(c1,c2,pat,size){
  return '<svg viewBox="0 0 40 40" width="'+(size||30)+'" height="'+(size||30)+'">'+jerseyInner(c1,c2,pat,'jcg')+'</svg>';
}
const PX=25,PY=55,PW=1000,PH=536,VH=616; // saha 28x15 m, 1000x536 birim; VH: SVG yüksekliği
const pxy=(x,y)=>[PX+x*PW,PY+y*PH];

const THEMES={green:{line:'#ffffff',lo:.9},blue:{line:'#9db9ff',lo:.8}};
// FIBA ölçüleri (m → birim): saha 28x15, bumerang/boya 4.9x5.8, serbest atış çemberi r1.8, üçlük r6.75 (köşede 0.9 m içeride)
function pitchLines(th){
  const m=PW/28,cx=PX+PW/2,cy=PY+PH/2;
  const L='stroke="'+th.line+'" stroke-opacity="'+th.lo+'" stroke-width="3" fill="none"';
  const F='fill="'+th.line+'" fill-opacity="'+th.lo+'"';
  let s='<rect x="'+PX+'" y="'+PY+'" width="'+PW+'" height="'+PH+'" '+L+'/>';
  s+='<line x1="'+cx+'" y1="'+PY+'" x2="'+cx+'" y2="'+(PY+PH)+'" '+L+'/>';
  s+='<circle cx="'+cx+'" cy="'+cy+'" r="'+(1.8*m).toFixed(1)+'" '+L+'/>';
  const keyL=5.8*m,keyW=4.9*m,rr=1.8*m,bx=1.575*m,r3=6.75*m,cy3=(7.5-0.9)*m,dx3=Math.sqrt(6.75*6.75-6.6*6.6)*m;
  for(const side of [0,1]){
    const sg=side?-1:1,x0=side?PX+PW:PX,at=d=>(x0+sg*d).toFixed(1);
    // boya
    s+='<rect x="'+Math.min(+at(0),+at(keyL)).toFixed(1)+'" y="'+(cy-keyW/2).toFixed(1)+'" width="'+keyL.toFixed(1)+'" height="'+keyW.toFixed(1)+'" '+L+'/>';
    // serbest atış çemberi: boya içi yarısı düz, dışı kesikli
    const ex=at(keyL);
    s+='<path d="M'+ex+' '+(cy-rr).toFixed(1)+' A'+rr.toFixed(1)+' '+rr.toFixed(1)+' 0 0 '+(side?0:1)+' '+ex+' '+(cy+rr).toFixed(1)+'" '+L+'/>';
    s+='<path d="M'+ex+' '+(cy-rr).toFixed(1)+' A'+rr.toFixed(1)+' '+rr.toFixed(1)+' 0 0 '+(side?1:0)+' '+ex+' '+(cy+rr).toFixed(1)+'" '+L+' stroke-dasharray="9 8"/>';
    // pota tahtası ve çember
    s+='<line x1="'+at(1.2*m)+'" y1="'+(cy-0.9*m).toFixed(1)+'" x2="'+at(1.2*m)+'" y2="'+(cy+0.9*m).toFixed(1)+'" stroke="'+th.line+'" stroke-width="5"/>';
    s+='<circle cx="'+at(bx)+'" cy="'+cy+'" r="'+(0.23*m).toFixed(1)+'" stroke="#ff7a1a" stroke-width="3.5" fill="none"/>';
    // darbe yasağı yarım çemberi (r 1.25 m)
    s+='<path d="M'+at(bx)+' '+(cy-1.25*m).toFixed(1)+' A'+(1.25*m).toFixed(1)+' '+(1.25*m).toFixed(1)+' 0 0 '+(side?0:1)+' '+at(bx)+' '+(cy+1.25*m).toFixed(1)+'" '+L+'/>';
    // üçlük çizgisi: köşelerde düz, ortada r6.75 yay
    const ax=at(bx+dx3),y1=(cy-cy3).toFixed(1),y2=(cy+cy3).toFixed(1);
    s+='<path d="M'+at(0)+' '+y1+' L'+ax+' '+y1+' A'+r3.toFixed(1)+' '+r3.toFixed(1)+' 0 0 '+(side?0:1)+' '+ax+' '+y2+' L'+at(0)+' '+y2+'" '+L+'/>';
  }
  return s;
}

const STAR='M0 -8 L2.4 -2.6 L8.2 -2.1 L3.8 1.8 L5.1 7.5 L0 4.5 L-5.1 7.5 L-3.8 1.8 L-8.2 -2.1 L-2.4 -2.6 Z';
function awardBadge(x,y){return '<g transform="translate('+x+' '+y+')"><circle r="13" fill="#f5c518" stroke="#fff" stroke-width="2"/><path d="'+STAR+'" fill="#0b1635"/></g>';}
function tokenSVG(w,t,i,sl,pos,pid,scores){
  const ts=C.teams[t],sh=C.show;
  const [sx,sy]=pxy(pos.x,pos.y);
  let inner='<circle r="34" fill="transparent"/>';
  if(pid){
    const p=C.player(pid),gk=false;
    const c1=gk?ts.gk:ts.color,c2=gk?ts.gk:ts.color2,pat=gk?'solid':ts.pattern,nc=gk?contrast(ts.gk):ts.num;
    inner+='<ellipse cx="0" cy="26" rx="26" ry="6" fill="rgba(0,0,0,.25)"/>';
    inner+='<g transform="translate(-30,-32) scale(1.5)">'+jerseyInner(c1,c2,pat,'jc')+'</g>';
    if(sh.nums&&p.num!==''&&p.num!=null){
      const so=lum(nc)>0.6?'rgba(0,0,0,.55)':'rgba(255,255,255,.75)';
      inner+='<text x="0" y="11" text-anchor="middle" font-size="22" font-weight="800" fill="'+nc+'" stroke="'+so+'" stroke-width="2.5" paint-order="stroke">'+esc(p.num)+'</text>';
    }
    if(sh.names){
      let nm=p.name;if(nm.length>13)nm=nm.slice(0,12)+'…';
      const wd=clamp(nm.length*9.6+20,44,160);
      inner+='<rect x="'+(-wd/2)+'" y="30" width="'+wd+'" height="25" rx="12.5" fill="rgba(0,0,0,.66)"/>';
      inner+='<text x="0" y="48" text-anchor="middle" font-size="17" font-weight="700" fill="#fff">'+esc(nm)+'</text>';
    }
    if(sh.ratings){
      inner+='<circle cx="27" cy="-27" r="14" fill="#111" stroke="#fff" stroke-width="2"/><text x="27" y="-21.5" text-anchor="middle" font-size="13" font-weight="800" fill="#fff">'+r1(((scores&&scores[pid])||{}).v)+'</text>';
    }
    if(C.award&&C.award===pid)inner+=awardBadge(-27,-27);
  }else{
    inner+='<circle r="26" fill="rgba(0,0,0,.18)" stroke="#fff" stroke-opacity=".8" stroke-width="2.5" stroke-dasharray="6 5"/>';
    inner+='<text x="0" y="8" text-anchor="middle" font-size="26" font-weight="700" fill="#fff" fill-opacity=".9">+</text>';
    inner+='<text x="0" y="46" text-anchor="middle" font-size="15" font-weight="700" fill="#fff" fill-opacity=".85">'+ROLE_NAMES[sl.role]+'</text>';
  }
  return '<g class="tok" data-t="'+t+'" data-i="'+i+'" transform="translate('+sx+' '+sy+')">'+inner+'</g>';
}
const HEX_O='M0 -45 L39 -22.5 L39 22.5 L0 45 L-39 22.5 L-39 -22.5 Z',HEX_I='M0 -40 L34.6 -20 L34.6 20 L0 40 L-34.6 20 L-34.6 -20 Z';
function teamBadge(ts,cx,cy,r){
  if(ts.logo)return '<g transform="translate('+cx+' '+cy+')"><circle r="'+(r+2)+'" fill="#fff"/><g clip-path="url(#lg'+r+')"><image href="'+ts.logo+'" x="'+(-r)+'" y="'+(-r)+'" width="'+(2*r)+'" height="'+(2*r)+'" preserveAspectRatio="xMidYMid meet"/></g></g>';
  return '<circle cx="'+cx+'" cy="'+cy+'" r="'+Math.round(r/2)+'" fill="'+ts.color+'" stroke="#fff" stroke-width="2"/>';
}
function cardScale(w){
  let mn=1;
  for(let t=0;t<w.cfg.teams;t++){
    const parts=w.cfg.formations[t].split('-').map(Number),half=w.cfg.teams===2;
    const spacing=PH*0.74/Math.max(...parts),dx=(half?0.26:0.66)*PW/Math.max(parts.length-1,1);
    mn=Math.min(mn,spacing/118,dx/100);
  }
  return clamp(mn,0.55,1);
}
function cardSVG(w,t,i,sl,pos,pid,scores,k){
  const ts=C.teams[t],sh=C.show,[sx,sy]=pxy(pos.x,pos.y);
  const gk=false,ring=ts.color;
  let g='<circle r="48" fill="transparent"/>';
  if(pid){
    const p=C.player(pid);
    g+='<ellipse cx="0" cy="50" rx="34" ry="6" fill="rgba(0,0,0,.28)"/>';
    g+='<path d="'+HEX_O+'" fill="'+ring+'" stroke="#fff" stroke-opacity=".9" stroke-width="2"/><path d="'+HEX_I+'" fill="#12224f"/>';
    if(p.photo)g+='<image href="'+p.photo+'" x="-36" y="-40" width="72" height="80" preserveAspectRatio="xMidYMid slice" clip-path="url(#hexc)"/>';
    else{
      const c1=gk?ts.gk:ts.color,c2=gk?ts.gk:ts.color2,pat=gk?'solid':ts.pattern;
      g+='<g clip-path="url(#hexc)"><g transform="translate(-34 -34) scale(1.7)">'+jerseyInner(c1,c2,pat,'jc')+'</g></g>';
    }
    if(sh.names){
      let nm=p.name.toLocaleUpperCase('tr');if(nm.length>12)nm=nm.slice(0,11)+'…';
      const wd=clamp(nm.length*10.6+24,72,176);
      g+='<rect x="'+(-wd/2)+'" y="31" width="'+wd+'" height="26" rx="5" fill="#fff" stroke="rgba(0,0,0,.25)"/><text x="0" y="50" text-anchor="middle" font-size="16" font-weight="800" fill="#0b1635">'+esc(nm)+'</text>';
    }
    g+='<g transform="translate(-38 -34)"><circle r="16" fill="#fff" stroke="'+ring+'" stroke-width="3"/>'
      +(ts.logo?'<g clip-path="url(#lg14)"><image href="'+ts.logo+'" x="-14" y="-14" width="28" height="28" preserveAspectRatio="xMidYMid meet"/></g>'
               :'<g transform="translate(-10 -10) scale(.5)">'+jerseyInner(ts.color,ts.color2,ts.pattern,'jc')+'</g>')+'</g>';
    if(sh.nums&&p.num!=null&&p.num!==''){
      g+='<circle cx="38" cy="-34" r="14" fill="#0b1635" stroke="#fff" stroke-width="2"/><text x="38" y="-28.5" text-anchor="middle" font-size="15" font-weight="800" fill="#fff">'+esc(p.num)+'</text>';
    }
    if(sh.ratings){
      g+='<circle cx="40" cy="22" r="14" fill="#111" stroke="#fff" stroke-width="2"/><text x="40" y="27" text-anchor="middle" font-size="13" font-weight="800" fill="#fff">'+r1(((scores&&scores[pid])||{}).v)+'</text>';
    }
    if(C.award&&C.award===pid)g+=awardBadge(-40,22);
  }else{
    g+='<path d="'+HEX_O+'" fill="rgba(0,0,0,.18)" stroke="#fff" stroke-opacity=".8" stroke-width="2.5" stroke-dasharray="6 5"/>';
    g+='<text x="0" y="9" text-anchor="middle" font-size="28" font-weight="700" fill="#fff" fill-opacity=".9">+</text>';
    g+='<text x="0" y="62" text-anchor="middle" font-size="15" font-weight="700" fill="#fff" fill-opacity=".85">'+ROLE_NAMES[sl.role]+'</text>';
  }
  return '<g class="tok" data-t="'+t+'" data-i="'+i+'" data-k="'+k+'" transform="translate('+sx+' '+sy+') scale('+k+')">'+g+'</g>';
}
function headerSVG(w,card){
  const T=C.teams,f=t=>w.cfg.formations[t];
  let s='';
  if(card){
    s+='<text x="525" y="31" text-anchor="middle" font-size="25" font-weight="800" letter-spacing="2" fill="#fff">'+esc(String(C.title||'').toLocaleUpperCase('tr'))+'</text>';
    s+='<text x="525" y="49" text-anchor="middle" font-size="14" font-weight="600" fill="#fff" fill-opacity=".75">'+fmtDate(w.date)+'</text>';
  }else s+='<text x="525" y="35" text-anchor="middle" font-size="19" font-weight="600" fill="#fff" fill-opacity=".8">'+fmtDate(w.date)+'</text>';
  s+=teamBadge(T[0],38,29,19)+'<text x="66" y="37" font-size="22" font-weight="800" fill="#fff">'+esc(T[0].name)+' · '+f(0)+'</text>';
  if(w.cfg.teams===2){
    s+=teamBadge(T[1],1012,29,19)+'<text x="984" y="37" text-anchor="end" font-size="22" font-weight="800" fill="#fff">'+esc(T[1].name)+' · '+f(1)+'</text>';
    if(w.score.a!==''&&w.score.b!=='')s+='<text x="525" y="'+(PY+PH+22)+'" text-anchor="middle" font-size="18" font-weight="700" fill="#fff" fill-opacity=".9">'+esc(w.score.a)+' – '+esc(w.score.b)+'</text>';
  }
  return s;
}
function pitchSVG(w,ctx){
  C=ctx;const scores=ctx.scores||null;
  const sty=C.show.style||'jersey',card=sty!=='jersey',blue=sty==='card-blue';
  const th=blue?THEMES.blue:THEMES.green;
  let s='<svg id="pitch" viewBox="0 0 1050 616" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,\'Segoe UI\',Roboto,Arial,sans-serif">';
  s+='<defs><clipPath id="jc"><path d="'+SHIRT+'"/></clipPath><clipPath id="hexc"><path d="'+HEX_I+'"/></clipPath><clipPath id="lg19"><circle r="19"/></clipPath><clipPath id="lg14"><circle r="14"/></clipPath>';
  if(blue)s+='<linearGradient id="bgb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e48cf"/><stop offset="1" stop-color="#071650"/></linearGradient>';
  s+='</defs>';
  if(blue){
    s+='<rect width="1050" height="616" fill="url(#bgb)"/>';
    for(let i=0;i<10;i++)s+='<rect x="'+(PX+i*100)+'" y="'+PY+'" width="100" height="'+PH+'" fill="'+(i%2?'rgba(255,255,255,.05)':'rgba(0,0,0,.06)')+'"/>';
  }else{
    s+='<rect width="1050" height="616" fill="#5a3418"/>';
    for(let i=0;i<10;i++)s+='<rect x="'+(PX+i*100)+'" y="'+PY+'" width="100" height="'+PH+'" fill="'+(i%2?'#c98b4e':'#c2834a')+'"/>';
    s+='<rect x="'+(PX+PW/2-1.8*PW/28)+'" y="'+(PY+PH/2-1.8*PW/28)+'" width="'+(3.6*PW/28)+'" height="'+(3.6*PW/28)+'" fill="none"/>';
    s+='<rect x="'+PX+'" y="'+(PY+PH/2-2.45*PW/28)+'" width="'+(5.8*PW/28)+'" height="'+(4.9*PW/28)+'" fill="#a8532a" fill-opacity=".55"/><rect x="'+(PX+PW-5.8*PW/28)+'" y="'+(PY+PH/2-2.45*PW/28)+'" width="'+(5.8*PW/28)+'" height="'+(4.9*PW/28)+'" fill="#a8532a" fill-opacity=".55"/>';
  }
  s+=pitchLines(th)+headerSVG(w,card);
  const k=card?cardScale(w):1;
  for(let t=0;t<w.cfg.teams;t++){
    wLayout(w,t).forEach((sl,i)=>{
      const pos=posOf(w,t,i),pid=w.slots[tk(t)][i];
      s+=card?cardSVG(w,t,i,sl,pos,pid,scores,k):tokenSVG(w,t,i,sl,pos,pid,scores);
    });
  }
  return s+'</svg>';
}

/* ---- "Haftanın oyuncusu" kartı (1080x1350, paylaşım için) ---- */
function motmCardSVG(o){
  const W=1080,H=1350,cx=540,cy=600,k=5.2;
  const col=o.teamColor||'#f5c518';
  let s='<svg id="motmcard" viewBox="0 0 '+W+' '+H+'" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,\'Segoe UI\',Roboto,Arial,sans-serif">';
  s+='<defs><linearGradient id="mg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b3fd0"/><stop offset=".55" stop-color="#0b1c73"/><stop offset="1" stop-color="#050b33"/></linearGradient>'
    +'<radialGradient id="mglow" cx=".5" cy=".42" r=".55"><stop offset="0" stop-color="#5f86ff" stop-opacity=".55"/><stop offset="1" stop-color="#5f86ff" stop-opacity="0"/></radialGradient>'
    +'<clipPath id="hexc"><path d="'+HEX_I+'"/></clipPath><clipPath id="jc"><path d="'+SHIRT+'"/></clipPath></defs>';
  s+='<rect width="'+W+'" height="'+H+'" fill="url(#mg)"/><rect width="'+W+'" height="'+H+'" fill="url(#mglow)"/>';
  // dağınık yıldızlar
  let seed=7;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
  for(let i=0;i<46;i++){const x=rnd()*W,y=rnd()*H,sc=.35+rnd()*.9;s+='<g transform="translate('+x.toFixed(0)+' '+y.toFixed(0)+') scale('+sc.toFixed(2)+')" opacity="'+(.12+rnd()*.3).toFixed(2)+'"><path d="'+STAR+'" fill="#fff"/></g>';}
  s+='<text x="'+cx+'" y="130" text-anchor="middle" font-size="30" font-weight="700" letter-spacing="8" fill="#fff" fill-opacity=".75">'+esc(String(o.title||'').toLocaleUpperCase('tr'))+'</text>';
  s+='<text x="'+cx+'" y="215" text-anchor="middle" font-size="64" font-weight="900" letter-spacing="6" fill="#f5c518">HAFTANIN OYUNCUSU</text>';
  s+='<g transform="translate('+cx+' 288) scale(2.2)"><path d="'+STAR+'" fill="#f5c518" stroke="#fff" stroke-width="1"/></g>';
  s+='<text x="'+cx+'" y="352" text-anchor="middle" font-size="30" font-weight="600" fill="#fff" fill-opacity=".8">'+esc(o.date||'')+'</text>';
  s+='<ellipse cx="'+cx+'" cy="'+(cy+270)+'" rx="190" ry="26" fill="rgba(0,0,0,.35)"/>';
  s+='<g transform="translate('+cx+' '+cy+') scale('+k+')"><path d="'+HEX_O+'" fill="#f5c518" stroke="#fff" stroke-width="1.6"/><path d="'+HEX_I+'" fill="#12224f"/>';
  if(o.photo)s+='<image href="'+o.photo+'" x="-36" y="-40" width="72" height="80" preserveAspectRatio="xMidYMid slice" clip-path="url(#hexc)"/>';
  else s+='<g clip-path="url(#hexc)"><g transform="translate(-34 -34) scale(1.7)">'+jerseyInner(col,o.color2||'#fff',o.pattern||'solid','jc')+'</g></g>';
  s+='</g>';
  const nm=String(o.name||'').toLocaleUpperCase('tr');
  s+='<rect x="'+(cx-330)+'" y="'+(cy+250)+'" width="660" height="96" rx="14" fill="#fff"/><text x="'+cx+'" y="'+(cy+318)+'" text-anchor="middle" font-size="'+(nm.length>14?50:64)+'" font-weight="900" fill="#0b1635">'+esc(nm)+'</text>';
  if(o.teamName)s+='<text x="'+cx+'" y="'+(cy+398)+'" text-anchor="middle" font-size="30" font-weight="700" fill="#fff" fill-opacity=".85">'+esc(o.teamName)+'</text>';
  const pills=[['PUAN',o.value==null?'–':r1(o.value)]];
  if(o.goals!=null)pills.push(['SAYI',String(o.goals)]);
  if(o.assists!=null)pills.push(['ASİST',String(o.assists)]);
  const pw=210,gap=30,tot=pills.length*pw+(pills.length-1)*gap,x0=cx-tot/2,py=cy+440;
  pills.forEach((p,i)=>{const x=x0+i*(pw+gap);
    s+='<rect x="'+x+'" y="'+py+'" width="'+pw+'" height="130" rx="20" fill="rgba(255,255,255,.1)" stroke="rgba(255,255,255,.35)" stroke-width="2"/>'
      +'<text x="'+(x+pw/2)+'" y="'+(py+78)+'" text-anchor="middle" font-size="64" font-weight="900" fill="#fff">'+esc(p[1])+'</text>'
      +'<text x="'+(x+pw/2)+'" y="'+(py+112)+'" text-anchor="middle" font-size="22" font-weight="700" letter-spacing="3" fill="#f5c518">'+p[0]+'</text>';});
  if(o.group)s+='<text x="'+cx+'" y="'+(H-40)+'" text-anchor="middle" font-size="24" font-weight="600" fill="#fff" fill-opacity=".55">'+esc(o.group)+'</text>';
  return s+'</svg>';
}

/* ---- Görselleri (foto/logo) data URL'ye çevirip SVG'yi PNG yapar ---- */
async function toDataURL(url){
  if(!url||url.startsWith('data:'))return url;
  const r=await fetch(url,{credentials:'same-origin'});
  const b=await r.blob();
  return await new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(fr.result);fr.onerror=rej;fr.readAsDataURL(b);});
}
async function inlineImages(svgText){
  const urls=new Set();
  svgText.replace(/href="([^"#][^"]*)"/g,(m,u)=>{if(!u.startsWith('data:'))urls.add(u);return m;});
  const map={};
  for(const u of urls){try{map[u]=await toDataURL(u.replace(/&amp;/g,'&'));}catch(e){map[u]='';}}
  return svgText.replace(/href="([^"#][^"]*)"/g,(m,u)=>map[u]!==undefined?'href="'+map[u]+'"':m);
}
async function pngBlob(svgEl,w,h){
  w=w||2100;h=h||1232;
  const c=svgEl.cloneNode(true);c.setAttribute('width',w);c.setAttribute('height',h);
  let xml=new XMLSerializer().serializeToString(c);
  xml=await inlineImages(xml);
  const img=new Image();
  await new Promise((res,rej)=>{img.onload=res;img.onerror=()=>rej(new Error('svg'));img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml);});
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;
  cv.getContext('2d').drawImage(img,0,0);
  return await new Promise(r=>cv.toBlob(r,'image/png'));
}
function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},500);
}
async function sharePNG(svgEl,name,text,w,h){
  const blob=await pngBlob(svgEl,w,h);
  const file=new File([blob],name,{type:'image/png'});
  if(navigator.canShare&&navigator.canShare({files:[file]})){
    try{await navigator.share({files:[file],text:text||''});return 'shared';}catch(e){if(e&&e.name==='AbortError')return 'cancel';}
  }
  download(blob,name);return 'downloaded';
}


/* ---- Maç zamanı (Europe/Istanbul = UTC+3 sabit) ---- */
const DAYS=['Pazar','Pazartesi','Salı','Çarşamba','Perşembe','Cuma','Cumartesi'];
const TR=3*3600e3;
function nextMatch(m,now){
  now=now||Date.now();
  const [sh,sm]=m.start.split(':').map(Number),[eh,em]=m.end.split(':').map(Number);
  const loc=new Date(now+TR);
  for(let i=0;i<9;i++){
    const d=new Date(Date.UTC(loc.getUTCFullYear(),loc.getUTCMonth(),loc.getUTCDate()+i));
    if(d.getUTCDay()!==m.weekday)continue;
    const y=d.getUTCFullYear(),mo=d.getUTCMonth(),da=d.getUTCDate();
    const start=Date.UTC(y,mo,da,sh,sm)-TR,end=Date.UTC(y,mo,da,eh,em)-TR;
    if(end>now)return {start,end,live:now>=start,iso:y+'-'+pad(mo+1)+'-'+pad(da)};
  }
  return null;
}
function countdownText(m,now){
  const n=nextMatch(m,now);if(!n)return '';
  now=now||Date.now();
  if(n.live)return 'Maç şu an oynanıyor 🏀';
  const diff=n.start-now,min=Math.floor(diff/60000),d=Math.floor(min/1440),h=Math.floor(min%1440/60),mi=min%60;
  if(d>0)return d+' gün '+h+' saat '+mi+' dk kaldı';
  if(h>0)return h+' saat '+mi+' dk kaldı';
  return mi+' dakika kaldı';
}
const dayName=iso=>{const [y,m,d]=iso.split('-').map(Number);return DAYS[new Date(Date.UTC(y,m-1,d)).getUTCDay()];};
const matchLine=m=>DAYS[m.weekday]+' '+m.start+'–'+m.end;

/* ---- WhatsApp metni ---- */
function lineupText(w,o){
  const m=o.match,teams=o.teams;
  let s='🏀 *Basketbol — '+dayName(w.date)+' '+fmtDate(w.date)+'*\n';
  if(m){s+='🕖 '+m.start+'–'+m.end+'\n📍 '+m.venue+'\n';if(m.mapUrl)s+=m.mapUrl+'\n';}
  for(let t=0;t<w.cfg.teams;t++){
    const lay=wLayout(w,t),ids=w.slots[TK[t]]||[];
    s+='\n'+(t===0?'🔴':'🔵')+' *'+teams[t].name+'* ('+w.cfg.formations[t]+')\n';
    for(const r of ['G','F','C']){
      const names=lay.map((sl,i)=>sl.role===r&&ids[i]?(o.player(ids[i])||{}).name:null).filter(Boolean);
      if(names.length)s+=ROLE_NAMES[r]+': '+names.join(', ')+'\n';
    }
  }
  const placed=new Set([].concat(w.slots.A||[],w.cfg.teams===2?(w.slots.B||[]):[]).filter(Boolean));
  const bench=(w.attendees||[]).filter(id=>!placed.has(id)).map(id=>(o.player(id)||{}).name).filter(Boolean);
  if(bench.length)s+='\nYedek: '+bench.join(', ')+'\n';
  if(o.url)s+='\n🔗 '+o.url;
  return s;
}
const waLink=text=>'https://wa.me/?text='+encodeURIComponent(text);

global.HSP={motmCardSVG,nextMatch,countdownText,dayName,matchLine,lineupText,waLink,DAYS,ROLE_NAMES,PATTERNS,PRESETS,FORMATIONS,SIZES,TK,layout,wLayout,posOf,pitchSVG,jerseyIcon,jerseyInner,pxy,PX,PY,PW,PH,esc,clamp,fmtDate,r1,lum,contrast,pngBlob,download,sharePNG,toDataURL};
})(window);
