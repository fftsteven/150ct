/* Prefill links. ?key=value on a tool's setup page fills in the form, so anyone (or any AI)
   can hand over a ready-to-go link. Nothing is created until the person taps the button.
   Unknown or bad values are dropped. Everything here returns plain strings and numbers;
   the pages put them in inputs or through esc(), never raw into HTML.
   Plain script: sets globalThis.Prefill, shared with the tests. Format docs: /ai and /llms.txt */
(function(){
const P=s=>s instanceof URLSearchParams?s:new URLSearchParams(s||"");
// Strip control characters (keep newlines only where asked), squeeze spaces, cap length.
function clean(v,max,lines){
  v=String(v??"").replace(lines?/[\u0000-\u0009\u000b-\u001f\u007f]/g:/[\u0000-\u001f\u007f]/g," ");
  v=lines?v.split("\n").map(l=>l.replace(/\s+/g," ").trim()).join("\n").replace(/\n{3,}/g,"\n\n").trim():v.replace(/\s+/g," ").trim();
  return [...v].slice(0,max).join("").trim();
}
// First non-empty value among a key and its aliases.
function raw(q,keys){for(const k of [].concat(keys)){for(const v of q.getAll(k))if(String(v).trim())return v}return ""}
const text=(q,keys,max=80,lines=false)=>clean(raw(q,keys),max,lines);
// Comma separated, or | separated when an item needs a comma. Repeating the key works too.
function list(q,keys,max=50,len=60,uniq=true){
  const out=[],seen=new Set();
  for(const k of [].concat(keys))for(const v of q.getAll(k)){
    const s=String(v);
    for(const part of /[|\n]/.test(s)?s.split(/[|\n]/):s.split(",")){
      const c=clean(part,len);const key=c.toLowerCase();
      if(c&&!(uniq&&seen.has(key))&&out.length<max){seen.add(key);out.push(c)}
    }
  }
  return out;
}
function date(v){
  v=String(v||"").trim();if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return "";
  const d=new Date(v+"T12:00:00Z");return !isNaN(d)&&d.toISOString().slice(0,10)===v?v:"";
}
// 18:30, 6:30pm, 6pm, noon. Returns HH:MM or "".
function time(v){
  v=String(v||"").trim().toLowerCase().replace(/\s+/g,"").replace(/\./g,"");
  if(v==="noon")return "12:00";if(v==="midnight")return "00:00";
  const m=v.match(/^(\d{1,2})(?::(\d{2}))?(am|pm|a|p)?$/);if(!m)return "";
  let h=+m[1];const mi=m[2]?+m[2]:0,ap=m[3];
  if(mi>59)return "";
  if(ap){if(h<1||h>12)return "";h=h%12+(ap[0]==="p"?12:0)}else if(h>23||!m[2])return "";
  return String(h).padStart(2,"0")+":"+String(mi).padStart(2,"0");
}
// An hour for a window edge: "17", "5pm", "17:00". Midnight as an end is 24.
function hour(v,end){
  const s=String(v||"").trim().toLowerCase();
  if(/^\d{1,2}$/.test(s)){const h=+s;return h>24?null:end&&h===0?24:h}
  const t=time(s);if(!t||t.slice(3)!=="00")return null;
  const h=+t.slice(0,2);return end&&h===0?24:h;
}
function int(v,min,max){const s=String(v??"").trim();if(!/^-?\d+$/.test(s))return null;const n=+s;return n>=min&&n<=max?n:null}
const yes=v=>/^(1|true|yes|on|y)$/i.test(String(v||"").trim());
const dateOf=(q,keys)=>date(raw(q,keys));
// Drop empty fields. Returns null when the link carried nothing usable, so pages do nothing.
function done(o){
  for(const k of Object.keys(o)){const v=o[k];if(v===""||v==null||(Array.isArray(v)&&!v.length))delete o[k]}
  return Object.keys(o).length?o:null;
}
function addDays(d,n){const t=new Date(d+"T12:00:00Z");t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)}
function today(){const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)}

const TOOLS={
  potluck(q){
    return done({title:text(q,["title","name"],80),date:dateOf(q,"date"),time:time(raw(q,"time")),
      where:text(q,["where","place","address"],160),note:text(q,"note",600,true),dishes:list(q,["dishes","items"],60,60)});
  },
  // days=2026-12-04,2026-12-05 or a range 2026-12-01..2026-12-07. Past days are skipped.
  meet(q,now){
    now=now||today();const days=new Set();
    for(const item of list(q,["days","dates"],120,30)){
      const r=item.split("..");
      if(r.length===2){const a=date(r[0]),b=date(r[1]);if(a&&b&&a<=b)for(let d=a,i=0;d<=b&&i<62;d=addDays(d,1),i++)days.add(d)}
      else if(date(item))days.add(item);
    }
    const ok=[...days].filter(d=>d>=now).sort().slice(0,90);
    let hours=null;const h=String(raw(q,["hours","time"])).split("-");
    if(h.length===2){const f=hour(h[0]),t=hour(h[1],true);if(f!=null&&t!=null&&f<24&&t>f)hours=[f,t]}
    return done({title:text(q,["title","name"],80),days:ok,hours});
  },
  // names=Mom,Dad,Jess&apart=Mom/Dad
  gift(q){
    const names=list(q,["names","people"],60,40);
    const lower=names.map(n=>n.toLowerCase());
    const apart=list(q,["apart","avoid"],30,90).map(p=>p.split("/").map(s=>lower.indexOf(clean(s,40).toLowerCase()))).filter(p=>p.length===2&&p[0]>=0&&p[1]>=0&&p[0]!==p[1]);
    return done({title:text(q,["title","name"],80),names,budget:text(q,"budget",30),date:dateOf(q,"date"),apart});
  },
  // gifts=Stroller|Car seat~89~https://... (name, then optional price and link, split by ~)
  registry(q){
    const gifts=list(q,["gifts","items"],60,600).map(s=>{
      const [n,price,url,note]=s.split("~").map(x=>(x||"").trim());
      const u=/^https?:\/\/[^\s"'<>]+$/i.test(url||"")?url.slice(0,500):"";
      const p=clean((price||"").replace(/^\$+\s*/,""),20);
      return {n:clean(n,80),price:/^[\d.,]+$/.test(p)?p:"",url:u,note:clean(note,140)};
    }).filter(g=>g.n);
    return done({title:text(q,["title","name"],80),address:text(q,["address","where"],200),date:dateOf(q,"date"),
      note:text(q,"note",300,true),surprise:yes(raw(q,"surprise"))||null,gifts});
  },
  squares(q){
    return done({title:text(q,["title","name"],80),top:text(q,["top","team1","home"],30),side:text(q,["side","team2","away"],30),
      cost:text(q,["cost","price"],30),date:dateOf(q,"date")});
  },
  // players=Steven:12,Dan (name, then an optional handicap after a colon)
  golf(q){
    const players=list(q,["players","names"],24,40).map(s=>{
      const m=s.match(/^(.*?)\s*:\s*(-?\d+)$/);const hcp=m?int(m[2],-10,54):null;
      return {name:clean(m?m[1]:s,24),hcp};
    }).filter(p=>p.name);
    const holes=int(raw(q,"holes"),9,18);
    const par=list(q,"par",18,2,false).map(v=>int(v,3,6));
    return done({course:text(q,["course","where"],120),date:dateOf(q,"date"),holes:holes===9||holes===18?holes:null,
      players,skins:yes(raw(q,"skins"))||null,hcp:players.some(p=>p.hcp!=null)||null,
      par:(par.length===9||par.length===18)&&par.every(p=>p!=null)?par:null});
  },
  split(q,curs){
    const c=String(raw(q,["cur","currency"])).trim().toUpperCase();
    return done({title:text(q,["title","name"],80),people:list(q,["people","names"],40,24),date:dateOf(q,"date"),
      cur:(curs||[]).includes(c)?c:""});
  },
  // cities=Los Angeles,Seoul,London&names=Steven,Jin,Amy
  tz(q){
    const cities=list(q,"cities",12,60,false),names=list(q,"names",12,24,false);
    // Names can repeat a city, so line names up by position, not by de-duplicated list.
    return done({people:cities.map((c,i)=>({n:names[i]||"",c})),date:dateOf(q,"date")});
  },
  // ing=butter&recipe=flour:2:cup,sugar:1/2:cup,salt:1:tsp
  grams(q,keys){
    keys=keys||[];
    const amt=s=>{s=String(s||"").trim();let m;
      if((m=s.match(/^(\d+)\s+(\d+)\/(\d+)$/)))return +m[1]+ +m[2]/+m[3];
      if((m=s.match(/^(\d+)\/(\d+)$/)))return +m[2]?+m[1]/+m[2]:NaN;
      return /^\d*\.?\d+$/.test(s)?+s:NaN};
    const items=list(q,"recipe",30,40).map(s=>{const [k,qq,u]=s.toLowerCase().split(":").map(x=>x.trim());const n=amt(qq);
      return {k,q:n,u:{cups:"cup",tablespoon:"tbsp",tablespoons:"tbsp",teaspoon:"tsp",teaspoons:"tsp"}[u]||u}})
      .filter(i=>keys.includes(i.k)&&["cup","tbsp","tsp"].includes(i.u)&&i.q>0&&i.q<=16);
    const ing=String(raw(q,["ing","ingredient"])).trim().toLowerCase();
    return done({ing:keys.includes(ing)?ing:"",items});
  },
  // game=mafia&mafia=2&detective=0, or game=imposter&topics=food,animals&words=Lakers,Tahoe&imposters=2&hint=0
  imposter(q,topics){
    topics=topics||[];
    const g=String(raw(q,["game","mode"])).trim().toLowerCase();
    const flag=k=>{const v=String(raw(q,k)).trim();return yes(v)?true:/^(0|false|no|off|n)$/i.test(v)?false:null};
    return done({title:text(q,["title","name"],80),mode:g==="mafia"||g==="imposter"?g:"",
      topics:list(q,["topics","topic"],20,30).map(t=>t.toLowerCase()).filter(t=>topics.includes(t)),
      words:list(q,["words","custom"],200,40),imps:int(raw(q,["imposters","imps"]),1,3),hint:flag("hint"),
      mafia:int(raw(q,"mafia"),1,5),doctor:flag("doctor"),detective:flag("detective")});
  },
  // places=Sonoratown|Kato (names; each gets a Google Maps link)
  eat(q){return done({opener:text(q,["opener","text","title"],120),places:list(q,"places",12,60)})},
};

function read(tool,search,...extra){
  const q=P(search);
  try{return TOOLS[tool]?TOOLS[tool](q,...extra):null}catch(e){return null}
}
globalThis.Prefill={read,clean,list:(s,k,m,l)=>list(P(s),k,m,l),date,time,hour,int};
})();
