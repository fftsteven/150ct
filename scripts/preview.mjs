// Builds dist/preview.html: the whole site in one file, with the real API logic
// (core/handler.js) running in the browser against an in-memory store.
// Used for sharing a clickable preview without a deploy. `npm run preview`
import { build } from "esbuild";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";

const pub = (p) => readFile("public/" + p, "utf8");

// 1. Bundle the server handler for the browser, with Redis swapped for the mock.
const api = await build({
  stdin: {
    contents: `import { mockRedis } from "./test/mock-redis.js";
      const m = mockRedis();
      try { const saved = JSON.parse(localStorage.getItem("150ct-preview-db") || "null"); if (saved) m.load(saved); } catch {}
      globalThis.__MOCK_REDIS = m;
      export { handle } from "./core/handler.js";
      export const save = () => { try { localStorage.setItem("150ct-preview-db", JSON.stringify(m.dump())); } catch {} };`,
    resolveDir: ".", loader: "js",
  },
  bundle: true, format: "iife", globalName: "API", write: false, platform: "browser",
  plugins: [{ name: "no-upstash", setup(b) { b.onResolve({ filter: /^@upstash\/redis$/ }, () => ({ path: "x", namespace: "stub" })); b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class Redis {}" })); } }],
});

// 2. Inline each page's local assets and route location/history through the shim.
async function page(path) {
  let html = await inline(await pub(path));
  html = html.replace(/\blocation\.(href|origin|hash|search|pathname)\b/g, "__LOC.$1").replace(/history\.replaceState\(/g, "__LOC.replace(");
  return html.replace("<head>", "<head><script>" + SHIM + "</script>");
}
async function inline(html) {
  const out = [];
  let last = 0;
  for (const m of html.matchAll(/<script src="(\/[^"]+)"><\/script>|<link rel="stylesheet" href="(\/[^"]+)">|<link rel="icon"[^>]*>/g)) {
    out.push(html.slice(last, m.index));
    if (m[1]) out.push("<script>" + (await pub(m[1].slice(1))) + "</script>");
    else if (m[2]) out.push("<style>" + (await pub(m[2].slice(1))) + "</style>");
    last = m.index + m[0].length;
  }
  return out.join("") + html.slice(last);
}

// Runs first inside each page (an iframe). Talks to the shell in the parent.
const SHIM = `(function(){
  var P=parent, R=P.__ROUTE;
  window.__LOC={
    get pathname(){return R.path}, get search(){return R.search}, get hash(){return R.hash},
    get origin(){return P.__ORIGIN},
    get href(){return P.__ORIGIN+R.path+R.search+R.hash}, set href(v){P.__NAV(v)},
    replace:function(a,b,url){R.hash=""}
  };
  window.fetch=function(u,o){return P.__FETCH(u,o)};
  document.addEventListener("click",function(e){
    var a=e.target.closest&&e.target.closest("a[href]");if(!a||a.target==="_blank")return;
    var h=a.getAttribute("href");
    if(h.charAt(0)==="/"||h.indexOf(P.__ORIGIN)===0){e.preventDefault();P.__NAV(h)}
  });
})();`;

const pages = {
  landing: await page("index.html"),
  about: await page("about.html"),
  terms: await page("terms.html"),
  "g_thanksgiving-potluck-list": await page("guides/thanksgiving-potluck-list.html"),
  "g_secret-santa-rules-for-families": await page("guides/secret-santa-rules-for-families.html"),
  "g_potluck-without-duplicates": await page("guides/potluck-without-duplicates.html"),
  "g_index": await page("guides/index.html"),
  "g_holiday-potluck-sign-up-sheet": await page("guides/holiday-potluck-sign-up-sheet.html"),
  "g_find-a-date-for-a-group": await page("guides/find-a-date-for-a-group.html"),
  "g_secret-santa-without-anyone-knowing": await page("guides/secret-santa-without-anyone-knowing.html"),
  "g_office-gift-exchange-ideas": await page("guides/office-gift-exchange-ideas.html"),
  privacy: await page("privacy.html"),
  create: await page("apps/potluck/new.html"),
  view: await page("apps/potluck/view.html"),
  eatCreate: await page("apps/eat/new.html"),
  meetCreate: await page("apps/meet/new.html"),
  meetView: await page("apps/meet/view.html"),
  giftCreate: await page("apps/gift/new.html"),
  giftView: await page("apps/gift/view.html"),
  registryCreate: await page("apps/registry/new.html"),
  registryView: await page("apps/registry/view.html"),
  squaresCreate: await page("apps/squares/new.html"),
  squaresView: await page("apps/squares/view.html"),
  golfCreate: await page("apps/golf/new.html"),
  golfView: await page("apps/golf/view.html"),
  splitCreate: await page("apps/split/new.html"),
  splitView: await page("apps/split/view.html"),
  imposterCreate: await page("apps/imposter/new.html"),
  imposterView: await page("apps/imposter/view.html"),
  grams: await page("apps/grams/new.html"),
  tz: await page("apps/tz/new.html"),
};
for (const f of await readdir("public/compare")) if (f.endsWith(".html")) pages["c_" + f.slice(0, -5)] = await page("compare/" + f);

// Written as a page fragment: the artifact host adds the document skeleton.
const shell = `<title>150ct preview</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
:root{color-scheme:light dark;--bar:light-dark(#3c3a4f,#0f0e18);--barInk:#fff}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bar:#0f0e18}}
html,body{margin:0;height:100%;background:var(--bar)}
:root[data-theme=dark]{--bar:#0f0e18}
body{display:flex;flex-direction:column;font:13px/1.4 system-ui,sans-serif}
.bar{background:var(--bar);color:var(--barInk);display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding-block:6px;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
.bar code{opacity:.75;overflow-wrap:anywhere;flex:1 1 200px}
.bar select{font:inherit;color:inherit;background:var(--bar);border:1px solid rgba(255,255,255,.35);border-radius:6px;min-height:32px;padding:0 6px}
.bar button{font:inherit;color:inherit;background:transparent;border:1px solid rgba(255,255,255,.35);border-radius:6px;min-height:32px;padding:0 10px;cursor:pointer}
iframe{flex:1;border:0;width:100%;background:#fff}
</style>
<div class="bar"><button id="back" type="button" aria-label="Back">←</button><code id="url"></code><select id="phone" aria-label="Switch phone" hidden></select><button id="other" type="button">Be a different guest</button><button id="reset" type="button">Reset data</button></div>
<iframe id="f" title="150ct"></iframe>
<script>${api.outputFiles[0].text}</script>
<script>
var PAGES=${JSON.stringify(pages).replace(/<\//g, "<\\/")};
window.__ORIGIN="https://150ct.com";
var stack=[];
function route(u){
  var x=new URL(u, __ORIGIN);
  window.__ROUTE={path:x.pathname,search:x.search,hash:x.hash};
  var p=x.pathname.replace(/\\/$/,"")||"/";
  var key=p==="/compare"?"c_index":/^\\/compare\\/[a-z0-9-]+$/.test(p)&&PAGES["c_"+p.slice(9)]?"c_"+p.slice(9):p==="/guides"?"g_index":/^\\/guides\\/[a-z0-9-]+$/.test(p)&&PAGES["g_"+p.slice(8)]?"g_"+p.slice(8):p==="/about"?"about":p==="/terms"?"terms":p==="/privacy"?"privacy":p==="/potluck"?"create":/^\\/potluck\\/[a-z0-9]+$/.test(p)?"view":p==="/eat"?"eatCreate":p==="/meet"?"meetCreate":/^\\/meet\\/[a-z0-9]+$/.test(p)?"meetView":p==="/gift"?"giftCreate":/^\\/gift\\/[a-z0-9]+$/.test(p)?"giftView":p==="/grams"?"grams":p==="/tz"?"tz":p==="/imposter"?"imposterCreate":/^\\/imposter\\/[a-z0-9]+$/.test(p)?"imposterView":p==="/split"?"splitCreate":/^\\/split\\/[a-z0-9]+$/.test(p)?"splitView":p==="/golf"?"golfCreate":/^\\/golf\\/[a-z0-9]+$/.test(p)?"golfView":p==="/squares"?"squaresCreate":/^\\/squares\\/[a-z0-9]+$/.test(p)?"squaresView":p==="/registry"?"registryCreate":/^\\/registry\\/[a-z0-9]+$/.test(p)?"registryView":"landing";
  document.getElementById("url").textContent="150ct.com"+(p==="/"?"/":p)+x.search;
  document.getElementById("f").srcdoc=PAGES[key];
}
window.__NAV=function(u){stack.push(__ORIGIN+__ROUTE.path+__ROUTE.search);route(u)};
// No Google key in the preview: /api/places answers from a few sample places so search can be tried.
var SAMPLE=[["Sonoratown","208 E 8th St, Los Angeles"],["Loqui","8830 Washington Blvd, Culver City"],["Holbox","3655 S Grand Ave, Los Angeles"],["Park's BBQ","955 S Vermont Ave, Los Angeles"],["Kato","777 S Alameda St, Los Angeles"],["Bavel","500 Mateo St, Los Angeles"],["Guelaguetza","3014 W Olympic Blvd, Los Angeles"],["Langer's Deli","704 S Alvarado St, Los Angeles"]].map(function(p,i){return {id:"sample_place_"+i,name:p[0],area:p[1]}});
// Sample cities for Time zones (live search covers every city).
var CITIES=[["Los Angeles","CA, USA","America/Los_Angeles"],["New York","NY, USA","America/New_York"],["Chicago","IL, USA","America/Chicago"],["Austin","TX, USA","America/Chicago"],["Denver","CO, USA","America/Denver"],["Honolulu","HI, USA","Pacific/Honolulu"],["Toronto","ON, Canada","America/Toronto"],["Mexico City","Mexico","America/Mexico_City"],["São Paulo","Brazil","America/Sao_Paulo"],["London","UK","Europe/London"],["Paris","France","Europe/Paris"],["Berlin","Germany","Europe/Berlin"],["Dubai","United Arab Emirates","Asia/Dubai"],["Mumbai","India","Asia/Kolkata"],["Singapore","Singapore","Asia/Singapore"],["Manila","Philippines","Asia/Manila"],["Seoul","South Korea","Asia/Seoul"],["Busan","South Korea","Asia/Seoul"],["Tokyo","Japan","Asia/Tokyo"],["Sydney","NSW, Australia","Australia/Sydney"],["Auckland","New Zealand","Pacific/Auckland"]].map(function(c,i){return {id:"sample_city_"+i,name:c[0],area:c[1],zone:c[2]}});
function samplePlaces(x){
  var id=x.searchParams.get("id"),q=(x.searchParams.get("q")||"").toLowerCase(),body;
  if(id&&x.searchParams.get("t")==="city")body={place:(function(c){return c?{id:c.id,name:c.name,area:c.area,zone:c.zone}:null})(CITIES.find(function(c){return c.id===id}))};
  else if(id&&id.indexOf("sample_addr_")===0)body={place:{id:id,name:"",area:decodeURIComponent(id.slice(12))+", CA 90000, USA"}};
  else if(id){var p=SAMPLE.find(function(s){return s.id===id});body={place:p?{id:p.id,name:p.name,area:p.area,url:"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(p.name+" "+p.area)}:null}}
  // No Google in the preview: echo what was typed as the one suggestion.
  else if(x.searchParams.get("t")==="city")body={results:CITIES.filter(function(c){return (c.name+" "+c.area).toLowerCase().indexOf(q)>=0}).slice(0,5)};
  else if(x.searchParams.get("t")==="addr"){var t=x.searchParams.get("q")||"";body={results:[{id:"sample_addr_"+encodeURIComponent(t),name:t+" (sample, Google fills this in live)",area:""}]}}
  else body={results:SAMPLE.filter(function(s){return s.name.toLowerCase().indexOf(q)>=0||s.area.toLowerCase().indexOf(q)>=0}).slice(0,5)};
  return new Response(JSON.stringify(body),{headers:{"content-type":"application/json"}});
}
window.__FETCH=async function(u,o){
  o=o||{};
  var x=new URL(u,__ORIGIN);if(x.pathname==="/api/places")return samplePlaces(x);
  var r=await API.handle(new Request(new URL(u,__ORIGIN),{method:o.method||"GET",headers:o.headers,body:o.body}));
  API.save();return r;
};
document.getElementById("back").onclick=function(){if(stack.length)route(stack.pop())};
// Each "guest" is a stashed identity (150ct-me + host keys), so you can hop between phones to try games.
function ident(){var o={};try{Object.keys(localStorage).forEach(function(k){if(k==="150ct-me"||k.indexOf("150ct-host-")===0)o[k]=localStorage.getItem(k)})}catch(e){}return o}
function phones(){try{return JSON.parse(localStorage.getItem("150ct-preview-phones")||"[]")}catch(e){return[]}}
function stash(){var cur=ident(),me=cur["150ct-me"];if(!me)return;var id=JSON.parse(me).id,list=phones().filter(function(p){return JSON.parse(p["150ct-me"]).id!==id});list.push(cur);try{localStorage.setItem("150ct-preview-phones",JSON.stringify(list))}catch(e){}}
function clearIdent(){Object.keys(ident()).forEach(function(k){localStorage.removeItem(k)})}
function drawPhones(){var sel=document.getElementById("phone"),list=phones(),cur=ident()["150ct-me"],id=cur?JSON.parse(cur).id:"";sel.hidden=list.length<2;sel.innerHTML=list.map(function(p,i){var m=JSON.parse(p["150ct-me"]);var host=Object.keys(p).some(function(k){return k.indexOf("150ct-host-")===0});return '<option value="'+m.id+'"'+(m.id===id?" selected":"")+'>'+((m.name||"Guest "+(i+1))+(host?" (host)":"")).replace(/</g,"&lt;")+'</option>'}).join("")}
document.getElementById("phone").onchange=function(e){stash();var v=e.target.value,p=phones().find(function(x){return JSON.parse(x["150ct-me"]).id===v});if(!p)return;try{clearIdent();Object.keys(p).forEach(function(k){localStorage.setItem(k,p[k])})}catch(err){}route(__ORIGIN+__ROUTE.path+__ROUTE.search);drawPhones()};
document.getElementById("other").onclick=function(){try{stash();clearIdent()}catch(e){}route(__ORIGIN+__ROUTE.path+__ROUTE.search);setTimeout(function(){stash();drawPhones()},800)};
setInterval(function(){if(ident()["150ct-me"]){stash();drawPhones()}},3000);
document.getElementById("reset").onclick=function(){try{localStorage.clear()}catch(e){}location.reload()};
route(${JSON.stringify(process.env.PREVIEW_START || "/")});
</script>`;

await mkdir("dist", { recursive: true });
await writeFile("dist/preview.html", shell);
console.log("dist/preview.html", (shell.length / 1024).toFixed(0) + " KB");
