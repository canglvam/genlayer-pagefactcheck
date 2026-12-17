import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import { buildClaimHtml, normalizeClaim } from "../logic.js";

const EXPLORER = "https://explorer-studio.genlayer.com";
const CONTRACT = "0xc9816e0d17F01C9Ad6987dbb92aDB55e08a1532b";

function resolvedClaim() {
  return normalizeClaim({
    id: "claim-3",
    submitter: "0x3F7CF273f13E923D9484a836Fa4EFE87D07cDEeF",
    statement: "GenLayer's Testnet Clarke is open to everyone",
    source_urls: ["https://genlayer.com/", "https://docs.genlayer.com/developers/networks"],
    has_resolved: true,
    verdict: "SUPPORTED",
    agreement: "2/2 SUPPORTED, 0 REFUTED, 0 UNCLEAR",
    per_source: [
      {
        url: "https://genlayer.com/",
        verdict: "SUPPORTED",
        evidence: "The homepage announces Testnet Clarke is live for everyone.",
      },
      {
        url: "https://docs.genlayer.com/developers/networks",
        verdict: "SUPPORTED",
        evidence: "The networks page lists Clarke as the public testnet.",
      },
    ],
    evidence: "[SUPPORTED] The homepage announces Testnet Clarke is live for everyone.",
  });
}

test("buildClaimHtml renders verdict, agreement and per-source evidence", () => {
  const html = buildClaimHtml(resolvedClaim(), { explorerBase: EXPLORER, contractAddress: CONTRACT });
  assert.match(html, /Supported/);
  assert.match(html, /2\/2 SUPPORTED, 0 REFUTED, 0 UNCLEAR/);
  assert.match(html, /homepage announces Testnet Clarke/);
  assert.match(html, /networks page lists Clarke/);
  assert.match(html, new RegExp(`${EXPLORER}/address/${CONTRACT}`));
  assert.match(html, /claim=claim-3/);
});

test("buildClaimHtml escapes web-derived evidence (no markup injection)", () => {
  const claim = resolvedClaim();
  claim.perSource[0].evidence = '<script>alert("xss")</script> & <b>bold</b>';
  claim.statement = 'Claim with <img src=x onerror="alert(1)">';
  const html = buildClaimHtml(claim, { explorerBase: EXPLORER, contractAddress: CONTRACT });
  assert.ok(!html.includes("<script>"), "raw script tag must not survive");
  assert.ok(!html.includes("<img"), "raw img tag must not survive");
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;img/);
});

test("buildClaimHtml renders unresolved state without verdict claims", () => {
  const claim = normalizeClaim({
    id: "claim-1",
    statement: "Pending claim",
    source_urls: ["https://a.example.com/", "https://b.example.org/"],
    has_resolved: false,
    verdict: "",
    agreement: "",
    per_source: [],
    evidence: "",
  });
  const html = buildClaimHtml(claim, { explorerBase: EXPLORER, contractAddress: CONTRACT });
  assert.match(html, /Not resolved yet/);
  assert.match(html, /No per-source results yet/);
});

test("index.html provides every element id app.js looks up", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const ids = [...app.matchAll(/\$\("([a-z0-9-]+)"\)/g)].map((m) => m[1]);
  assert.ok(ids.length >= 15, `expected many id lookups, got ${ids.length}`);
  for (const id of new Set(ids)) {
    assert.ok(html.includes(`id="${id}"`), `index.html is missing id="${id}" used by app.js`);
  }
});

test("index.html pins the genlayer-js CDN importmap and loads config before app", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /genlayer-js@2\.2\.1/);
  assert.match(html, /"genlayer-js\/chains"/);
  assert.match(html, /"genlayer-js\/types"/);
  assert.ok(html.indexOf('src="config.js"') < html.indexOf('src="app.js"'));
});

test("app.js imports only names logic.js exports, and imports what it calls", () => {
  const logic = readFileSync(new URL("../logic.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const exported = new Set(
    [...logic.matchAll(/export (?:function|const) (\w+)/g)].map((m) => m[1]),
  );
  const importBlock = app.match(/import \{([\s\S]*?)\} from "\.\/logic\.js"/)[1];
  const imported = new Set(
    importBlock.split(",").map((s) => s.trim()).filter(Boolean),
  );
  for (const name of imported) {
    assert.ok(exported.has(name), `app.js imports ${name} but logic.js does not export it`);
  }
  for (const name of exported) {
    if (new RegExp(`\\b${name}\\(`).test(app)) {
      assert.ok(imported.has(name), `app.js calls ${name}() without importing it`);
    }
  }
});

test("config.js evaluates and exposes the Studionet settings", () => {
  const code = readFileSync(new URL("../config.js", import.meta.url), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox);
  const config = sandbox.window.PAGEFACTCHECK_CONFIG;
  assert.equal(config.CHAIN_ID, 61999);
  assert.equal(parseInt(config.CHAIN_ID_HEX, 16), 61999);
  assert.equal(config.RPC_URL, "https://studio.genlayer.com/api");
  assert.match(config.CONTRACT_ADDRESS, /^0x[0-9a-fA-F]{40}$/);
});
