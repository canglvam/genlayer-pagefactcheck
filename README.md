# PageFactCheck

**Multi-source fact-checking with on-chain AI-validator consensus, built on GenLayer.**

PageFactCheck judges a claim against **2–3 independent web sources**. GenLayer validators fetch each source live, judge it separately, and a deterministic rule aggregates the per-source verdicts. The stored result keeps every per-source verdict and evidence sentence on-chain, so anyone can audit *why* a claim was called supported, refuted, or unclear.

- Live app: https://canglvam.github.io/genlayer-pagefactcheck/
- Contract: `contracts/page_fact_check_v3.py`, deployed at [`0x2fd8CabCE79c68a384433964F430D38D2724BF71`](https://explorer-studio.genlayer.com/address/0x2fd8CabCE79c68a384433964F430D38D2724BF71) (GenLayer Studio / Studionet, chain 61999)
- Try it without a wallet: open the live app and look up `claim-1` (SUPPORTED, 2/2) or `claim-2` (UNCLEAR, 1/2) in the read-only panel. `claim-3` (UNCLEAR, 1/2) was submitted and resolved through this live frontend on 2026-12-17: submit tx `0x7a8e36d4fecf322eddbd010d62ca08a169db9f0e83cdc77d4d46c52edc10069f`, resolve tx `0xebe615d83f4be4e7a91e7195a57f9ac8a47b5de6f7dba9bed298dea3c4e2a1f3`

## The trust problem

Fact-checking usually fails in one of two ways:

1. **Single-source trust** — one web page (or one AI model's answer) decides, and that page can be wrong, stale, edited, or cherry-picked.
2. **Unaccountable judging** — a verdict appears with no inspectable evidence, so readers must trust the judge.

PageFactCheck removes both single points of failure. A claim is only **SUPPORTED** when at least two independent sources support it and none refute it. Conflicting or thin evidence resolves to **UNCLEAR** instead of being forced into a yes/no answer. Every verdict ships with the evidence sentences validators relied on, stored in contract state next to the claim.

## How it works

### Contract lifecycle

| Method | Type | Purpose |
| --- | --- | --- |
| `submit_claim_multi(statement, source_urls_json)` | write | Stores a claim with 2–3 distinct `https://` source URLs; returns `claim-N` |
| `resolve_claim(claim_id)` | write | Judges each source, aggregates verdicts, stores the result |
| `get_claim(claim_id)` | view | Returns statement, overall verdict, agreement string, per-source verdicts + evidence |
| `get_claim_count()` | view | Total claims submitted |

Input rules are enforced on-chain: non-empty statement, 2–3 sources, every URL `https://`, all URLs distinct. The frontend mirrors the same validation so users get instant feedback, but the contract is the source of truth.

### Per-source judging and the Equivalence Principle

Each source is judged in two parts, because the two outputs need different consensus treatment:

- **Verdict** — a single token (`SUPPORTED` / `REFUTED` / `UNCLEAR`) compared under **strict equivalence** (`gl.eq_principle.strict_eq`). Validators must agree on the exact token.
- **Evidence** — one free-text sentence quoting or paraphrasing the decisive passage, compared under **comparative equivalence** (`gl.eq_principle.prompt_comparative`): two sentences are equivalent if they point to the same verdict, even when wording differs.

This split is the direct lesson of v1, which strict-compared verdict and evidence together and failed consensus three times on Studionet (`UNDETERMINED`) because validators' evidence sentences differed in wording while agreeing in meaning. v2 split the equivalence rules and reached consensus on the first try; v3 keeps that design per source.

### Deterministic aggregation

The overall verdict is a pure function of the per-source verdicts — no model discretion at this layer:

| Per-source outcome | Overall verdict |
| --- | --- |
| ≥2 SUPPORTED and 0 REFUTED | **SUPPORTED** |
| ≥2 REFUTED and 0 SUPPORTED | **REFUTED** |
| Anything else (conflict, or only one source supports) | **UNCLEAR** |

The stored `agreement` string (e.g. `2/3 SUPPORTED, 0 REFUTED, 1 UNCLEAR`) makes the vote split readable at a glance, and `per_source` preserves each source's verdict and evidence for audit.

## Frontend

Static site, no build step — plain HTML/CSS/JS that can be hosted on GitHub Pages as-is.

- `index.html` — page structure, importmap pinning `genlayer-js@2.2.1` (ESM via CDN)
- `config.js` — the single place holding the deployed contract address and Studionet settings; `?contract=0x…` overrides it for testing, `?claim=claim-N` deep-links a stored claim
- `logic.js` — pure, unit-tested logic: input validation mirroring the contract, aggregation, calldata normalization, HTML rendering with escaping
- `app.js` — wallet + contract interaction through the official `genlayer-js` SDK

Transaction handling follows the official GenLayerJS flow: a wallet-free read client for views, an EIP-1193 write client connected with `connect('studionet')` (switches/adds the Studio network in MetaMask), `estimateTransactionFeesForWrite` before each `writeContract`, polling `getTransaction` through the lifecycle, `isSuccessful` verification after finalization, and read-back with `LATEST_FINAL`. Transaction IDs are persisted in `localStorage` so tracking resumes after a reload instead of resubmitting a write. Web-derived evidence text is always HTML-escaped before rendering.

Error states are explicit: no wallet, wrong network, rejected signature, insufficient test GEN (with faucet guidance), unconfigured contract address, contract validation errors, failed execution (`statusName` / `txExecutionResultName` shown, with explorer links), and lookup of unknown or unresolved claims.

## Verify it yourself (Steward walkthrough)

1. Open the live site and click **Connect MetaMask**. Approve the connection and the switch to **GenLayer Studio (chain 61999)**.
2. If the wallet holds no test GEN, top up with the faucet (💧) button in the [GenLayer Studio](https://studio.genlayer.com/) account selector.
3. Click the **“Two sources agree”** preset (claim: *GenLayer's Testnet Clarke is open to everyone*, sources: genlayer.com + GenLayer docs networks page), then **1 · Submit claim** and confirm in MetaMask.
4. Watch the lifecycle panel: the transaction moves from submitted → decided → finalized, with an explorer link at every stage. A claim ID (`claim-N`) appears.
5. Click **2 · Resolve with validators** and confirm. Validators fetch both pages live and judge them; this takes longer than a normal transaction.
6. Read the result: verdict banner, agreement string (e.g. `2/2 SUPPORTED, 0 REFUTED, 0 UNCLEAR`), and one card per source with its evidence sentence.
7. Try the **“Thin / conflicting evidence”** preset to see an UNCLEAR outcome, then paste any claim ID into **Look up a stored claim** — it loads from contract state with no wallet needed.

Expected result: a new `claim-N` is stored on-chain; after resolution the page shows the overall verdict, the agreement split, and per-source evidence quoting the live pages. Verdicts depend on live page content at resolve time, so exact wording of evidence sentences will vary — the structure (verdict + agreement + per-source evidence) is the invariant.

## Run locally

```bash
npm run serve        # python3 -m http.server 4173
# open http://localhost:4173
npm test             # node --test: validation, aggregation, rendering, page wiring
```

Contract tests live in `contracts/tests/test_v3.py` (GenLayer direct-mode tests: dual-source SUPPORTED lifecycle, single-source rejection, duplicate-source rejection).

To point the app at a deployment, set `CONTRACT_ADDRESS` in `config.js` or append `?contract=0x…` to the URL.

## Repository layout

```
index.html                  app page (importmap, layout)
styles.css                  styling (light/dark)
config.js                   contract address + Studionet settings
logic.js                    pure logic (validation, aggregation, rendering)
app.js                      wallet + genlayer-js interaction
assets/logo.svg|png         project logo (512px PNG for Portal upload)
contracts/page_fact_check_v3.py   Intelligent Contract source
contracts/tests/test_v3.py        contract direct-mode tests
tests/*.test.mjs            frontend unit tests (node:test)
PUBLISHING.md               publish + Portal submission checklist
```

## Limitations and roadmap

- **Studionet persistence is temporary** by design (hosted dev environment). The production path is redeploying the same contract to Testnet Clarke and switching the chain preset + address in `config.js`; the frontend already isolates network settings there.
- **Fee estimation** currently uses per-write simulation (`estimateTransactionFeesForWrite`), which the GenLayer docs position for development/profiling. A checked-in fee profile is the documented hardening step for heavier traffic.
- **Claim ID derivation** reads `get_claim_count` after the submit transaction finalizes. Under concurrent submissions by other users the derived ID could point at a later claim; the lookup panel and explorer links let users verify, and a future version can bind the ID from the transaction's decoded return data.
- **Source quality is the user's choice.** The contract guarantees independent judging and transparent evidence, not that submitted sources are authoritative. Curated source presets and a source-reputation layer are natural next milestones, alongside usage reporting once the project is published in Project Explorer.

## License

MIT
