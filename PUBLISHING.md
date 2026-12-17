# Publishing checklist — PageFactCheck (GenLayer Projects)

Everything below needs Cang's explicit approval before it happens. Nothing in
this package has been pushed, published, deployed, or submitted yet.

## 1. Create the public GitHub repo

- Suggested name: `genlayer-pagefactcheck`
- Suggested description: `Multi-source fact-checking dApp on GenLayer — claims judged against 2–3 independent sources by AI-validator consensus`
- Visibility: **Public** (Portal requires a GitHub Repository proof link)

## 2. Push this package

From `~/workspace/auto-earn/genlayer-pagefactcheck-app/`:

```bash
git init
git add .
git commit -m "PageFactCheck v3: multi-source fact-checking dApp on GenLayer"
git branch -M main
git remote add origin https://github.com/canglvam/genlayer-pagefactcheck.git
git push -u origin main
```

## 3. Enable GitHub Pages

Repo → Settings → Pages → Build and deployment → Source: **Deploy from a branch** → Branch: `main`, folder: `/ (root)` → Save.

Expected site URL: `https://canglvam.github.io/genlayer-pagefactcheck/`

## 4. Contract address and live check

The v3 contract is deployed (Studio, chain 61999) and its address
`0x2fd8CabCE79c68a384433964F430D38D2724BF71` is already filled into
`config.js` (done 2026-12-14; local tests rerun 23/23 pass).

After Pages is live:
1. Live-check with Cang's wallet: connect MetaMask, run the “Two sources agree” preset end-to-end (submit → resolve → verdict), confirm the explorer links resolve, and look up the resulting claim ID in the read-only panel.
2. Update the README “Live app” line with the Pages URL, commit and push, and wait for Pages to redeploy.

## 5. Portal Projects submission — field drafts

Portal: Submit contribution → Builder → Projects. Character counts verified
against the form limits shown on 2026-12-14.

### Project name (≤80 chars)

```
PageFactCheck — multi-source fact-checking on GenLayer
```

### One-line summary (≤180 chars)

```
PageFactCheck cross-checks a claim against 2–3 independent web sources with GenLayer validator consensus, so no single page or AI answer decides the verdict.
```

### Project overview — “What is this project?” (≤1000 chars)

```
PageFactCheck is a fact-checking app where GenLayer is the core workflow, not an add-on. A user submits a claim with 2–3 independent https sources. The PageFactCheck Intelligent Contract stores the claim on-chain, then GenLayer validators fetch each source live and judge it separately: the verdict token (SUPPORTED / REFUTED / UNCLEAR) under strict equivalence, the evidence sentence under comparative equivalence. A deterministic rule aggregates the votes — SUPPORTED needs at least two supporting sources and none refuting, REFUTED mirrors it, and conflict or thin support resolves to UNCLEAR. The stored result keeps every per-source verdict and evidence sentence, so anyone can audit why a claim passed or failed. The frontend handles the full transaction lifecycle (connect, submit, consensus tracking to finalization, resolve, read-back) and offers wallet-free lookup of any stored claim.
```

### Usage steps (Steward walkthrough)

1. Title: `Connect wallet` — Operation: Open the site, click Connect MetaMask, approve the connection and the switch to GenLayer Studio (chain 61999). If the wallet has no test GEN, top up with the faucet button in the GenLayer Studio account selector.
2. Title: `Submit a claim` — Operation: Click the “Two sources agree” preset, then “1 · Submit claim”, and confirm in MetaMask. Watch the lifecycle panel until the transaction finalizes and a claim ID (claim-N) appears.
3. Title: `Resolve with validators` — Operation: Click “2 · Resolve with validators” and confirm. Validators fetch both sources live and judge them; the result section fills in when resolution completes.
4. Title: `Audit the result` — Operation: Read the verdict banner, the agreement split, and the per-source evidence cards. Then paste the claim ID into “Look up a stored claim” to reload the same result from contract state without a wallet.

### Expected verification result (≤500 chars)

```
A new claim-N is stored on-chain and its submit transaction finalizes. After Resolve, the page shows a verdict banner, an agreement string such as “2/2 SUPPORTED, 0 REFUTED, 0 UNCLEAR” for the agreeing-sources preset, and one card per source with an evidence sentence quoting the live page. The same claim ID in the read-only lookup returns the identical result from contract state. Evidence wording varies with live pages; the verdict + agreement + per-source evidence structure is the invariant.
```

### Links and proof

- Website (required): the GitHub Pages URL from step 3
- GitHub (proof, required type): `https://github.com/canglvam/genlayer-pagefactcheck`
- Contract link (optional field): `https://explorer-studio.genlayer.com/address/<v3 contract address>`
- Logo: upload `assets/logo.png` (512×512 PNG; SVG also in `assets/`)
- Demo video (optional): record the preset walkthrough above if time allows — Portal states a live demo/video speeds review
- Tags: pick the closest primary tag the form offers for AI/data-verification tooling (exact tag list is chosen in-form at submission time)

### After approval

- Publish the project in Project Explorer when the Portal offers it.
- Milestones unlock 14 days after project acceptance: prepare the first usage report (claims checked, verdict distribution, explorer proof) for that date; reports repeat every 14 days.
- Keep the site live and the contract address in `config.js` in sync with any redeployment (e.g. a future Clarke deployment).

## Open items before submission

- [x] v3 contract address filled into `config.js` (2026-12-14)
- [ ] Live end-to-end check passed with Cang's wallet (scheduled 2026-12-17)
- [ ] Pages URL loads over https and the SDK import works from the published origin
- [ ] README “Live app” line updated with the Pages URL
- [ ] Primary tag chosen from the form's live list
- [ ] Optional: demo video recorded and linked
