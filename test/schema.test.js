import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

// Every tool setup page carries the same JSON-LD set so search and AI
// answers can quote it: WebApplication (free), HowTo, FAQPage, Organization,
// WebSite. FAQ and HowTo text must match what's visible on the page.

const pub = new URL("../public/", import.meta.url);
const read = (p) => readFileSync(new URL(p, pub), "utf8");
const ld = (html) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const nodes = (html) => ld(html).flatMap((d) => d["@graph"] || [d]);
const unesc = (s) =>
  s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const text = (s) => unesc(s.replace(/<[^>]+>/g, "")).trim();

const apps = readdirSync(new URL("apps/", pub)).filter((a) => existsSync(new URL(`apps/${a}/new.html`, pub)));
const home = nodes(read("index.html"));
const site = home.find((n) => n["@type"] === "WebSite");

test("homepage has WebSite, Organization and an ItemList with every tool", () => {
  assert.ok(site);
  assert.ok(home.find((n) => n["@type"] === "Organization"));
  const list = home.find((n) => n["@type"] === "ItemList");
  const urls = list.itemListElement.map((i) => i.url || i.item?.url);
  for (const a of apps) {
    const app = nodes(read(`apps/${a}/new.html`)).find((n) => n["@type"] === "WebApplication");
    assert.ok(urls.includes(app.url), `${app.url} missing from homepage ItemList`);
  }
});

for (const a of apps) {
  test(`${a}: JSON-LD is complete and matches the page`, () => {
    const html = read(`apps/${a}/new.html`);
    const g = nodes(html);
    const of = (t) => g.find((n) => n["@type"] === t);

    const app = of("WebApplication");
    assert.ok(app, "WebApplication");
    assert.match(app.url, /^https:\/\/150ct\.com\/[a-z]+$/);
    assert.equal(app.offers?.price, "0");
    assert.equal(app.isAccessibleForFree, true);
    assert.ok(app.description && app.applicationCategory && app.operatingSystem);
    assert.ok(html.includes(`<link rel="canonical" href="${app.url}">`), "canonical matches WebApplication url");

    assert.ok(of("Organization"), "Organization");
    assert.deepEqual(of("WebSite"), site, "WebSite node matches the homepage");

    const howto = of("HowTo");
    assert.ok(howto, "HowTo");
    assert.equal(howto.url, app.url);
    const ol = html.match(/<h3>How it works<\/h3><ol>([\s\S]*?)<\/ol>/);
    assert.ok(ol, "visible How it works list");
    const shown = [...ol[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => text(m[1]));
    assert.deepEqual(howto.step.map((s) => s.text), shown);
    howto.step.forEach((s, i) => assert.equal(s.position, i + 1));

    const faq = of("FAQPage");
    assert.ok(faq?.mainEntity?.length, "FAQPage");
    const qs = html.match(/<details><summary>Questions<\/summary>([\s\S]*?)<\/details>/)[1];
    const shownQ = [...qs.matchAll(/<h3>([\s\S]*?)<\/h3>/g)].map((m) => text(m[1])).filter((q) => q !== "How it works");
    assert.deepEqual(faq.mainEntity.map((q) => q.name), shownQ);
  });
}
