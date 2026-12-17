import { test } from "node:test";
import assert from "node:assert/strict";

import {
  validateClaimInput,
  aggregateVerdicts,
  normalizeClaim,
  verdictMeta,
  txStageLabel,
  claimIdFromCount,
  friendlyError,
  isPlaceholderAddress,
  explorerTxUrl,
} from "../logic.js";

test("validateClaimInput accepts 2 distinct https sources", () => {
  const result = validateClaimInput("Clarke is open", [
    "https://genlayer.com/",
    "https://docs.genlayer.com/developers/networks",
    "",
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.urls.length, 2);
});

test("validateClaimInput accepts 3 sources and trims input", () => {
  const result = validateClaimInput("  Claim  ", [
    " https://a.example.com/x ",
    "https://b.example.org/y",
    "https://c.example.net/z",
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.statement, "Claim");
  assert.equal(result.urls[0], "https://a.example.com/x");
});

test("validateClaimInput rejects a single source (contract parity)", () => {
  const result = validateClaimInput("Claim", ["https://example.com/"]);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /Provide 2 to 3 source URLs/);
});

test("validateClaimInput rejects duplicate sources (contract parity)", () => {
  const result = validateClaimInput("Claim", [
    "https://example.com/",
    "https://example.com/",
  ]);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /must be distinct/);
});

test("validateClaimInput rejects non-https and empty statement", () => {
  const result = validateClaimInput("", [
    "http://example.com/",
    "https://example.org/",
  ]);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /must not be empty/);
  assert.match(result.errors.join(" "), /must start with https/);
});

test("aggregateVerdicts: 2 SUPPORTED + 0 REFUTED -> SUPPORTED", () => {
  const agg = aggregateVerdicts(["SUPPORTED", "SUPPORTED", "UNCLEAR"]);
  assert.equal(agg.overall, "SUPPORTED");
  assert.equal(agg.agreement, "2/3 SUPPORTED, 0 REFUTED, 1 UNCLEAR");
});

test("aggregateVerdicts: conflict -> UNCLEAR", () => {
  const agg = aggregateVerdicts(["SUPPORTED", "REFUTED"]);
  assert.equal(agg.overall, "UNCLEAR");
});

test("aggregateVerdicts: 2 REFUTED + 0 SUPPORTED -> REFUTED", () => {
  const agg = aggregateVerdicts(["REFUTED", "REFUTED", "SUPPORTED"]);
  // One SUPPORTED blocks REFUTED: conflict resolves UNCLEAR.
  assert.equal(agg.overall, "UNCLEAR");
  const agg2 = aggregateVerdicts(["REFUTED", "REFUTED", "UNCLEAR"]);
  assert.equal(agg2.overall, "REFUTED");
});

test("aggregateVerdicts: thin support (1 SUPPORTED) -> UNCLEAR", () => {
  assert.equal(aggregateVerdicts(["SUPPORTED", "UNCLEAR"]).overall, "UNCLEAR");
});

test("normalizeClaim handles Map-shaped calldata results", () => {
  const raw = new Map([
    ["id", "claim-7"],
    ["submitter", "0x3F7CF273f13E923D9484a836Fa4EFE87D07cDEeF"],
    ["statement", "Testnet Clarke is open to everyone"],
    ["source_urls", ["https://genlayer.com/", "https://docs.genlayer.com/"]],
    ["has_resolved", true],
    ["verdict", "SUPPORTED"],
    ["agreement", "2/2 SUPPORTED, 0 REFUTED, 0 UNCLEAR"],
    [
      "per_source",
      [
        new Map([
          ["url", "https://genlayer.com/"],
          ["verdict", "SUPPORTED"],
          ["evidence", "Page announces Clarke open to everyone."],
        ]),
        new Map([
          ["url", "https://docs.genlayer.com/"],
          ["verdict", "SUPPORTED"],
          ["evidence", "Docs describe Clarke as the public testnet."],
        ]),
      ],
    ],
    ["evidence", "[SUPPORTED] Page announces Clarke open to everyone."],
  ]);
  const claim = normalizeClaim(raw);
  assert.equal(claim.id, "claim-7");
  assert.equal(claim.verdict, "SUPPORTED");
  assert.equal(claim.perSource.length, 2);
  assert.equal(claim.perSource[0].evidence, "Page announces Clarke open to everyone.");
});

test("normalizeClaim handles JSON-string per_source and unresolved claims", () => {
  const claim = normalizeClaim({
    id: "claim-1",
    statement: "Mainnet in Q4 2026",
    source_urls_json: '["https://genlayer.com/","https://docs.genlayer.com/"]',
    has_resolved: false,
    verdict: "",
    agreement: "",
    per_source_json: "",
    evidence: "",
  });
  assert.equal(claim.hasResolved, false);
  assert.deepEqual(claim.perSource, []);
  assert.equal(claim.sourceUrls.length, 2);
});

test("normalizeClaim coerces unknown verdicts to UNCLEAR per source", () => {
  const claim = normalizeClaim({
    id: "claim-2",
    has_resolved: true,
    verdict: "MAYBE",
    per_source: [{ url: "https://example.com/", verdict: "YES", evidence: "x" }],
  });
  assert.equal(claim.verdict, "");
  assert.equal(claim.perSource[0].verdict, "UNCLEAR");
});

test("verdictMeta and txStageLabel render stable labels", () => {
  assert.equal(verdictMeta("SUPPORTED").label, "Supported");
  assert.equal(verdictMeta("").label, "Pending");
  assert.equal(txStageLabel({ lifecycle: "finalized", statusName: "FINALIZED" }), "Finalized");
  assert.equal(txStageLabel({ lifecycle: "decided", statusName: "ACCEPTED" }), "Decided (accepted)");
  assert.match(txStageLabel({ statusName: "PROPOSING" }), /Processing/);
});

test("claimIdFromCount derives claim-N and rejects zero", () => {
  assert.equal(claimIdFromCount(3n), "claim-3");
  assert.equal(claimIdFromCount(0), null);
});

test("friendlyError maps wallet rejection and contract errors", () => {
  assert.match(friendlyError({ code: 4001, message: "User rejected" }), /rejected the wallet request/);
  assert.match(friendlyError(new Error("Claim not found")), /not found on this contract/);
  assert.match(friendlyError(new Error("Provide 2 to 3 source URLs")), /Provide 2 to 3/);
});

test("placeholder address and explorer URL helpers", () => {
  assert.equal(isPlaceholderAddress("0x0000000000000000000000000000000000000000"), true);
  assert.equal(isPlaceholderAddress("0xc9816e0d17F01C9Ad6987dbb92aDB55e08a1532b"), false);
  assert.equal(
    explorerTxUrl("https://explorer-studio.genlayer.com", "0xabc"),
    "https://explorer-studio.genlayer.com/tx/0xabc",
  );
});
