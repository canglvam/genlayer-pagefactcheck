// PageFactCheck frontend application logic.
// GenLayer interaction follows the official genlayer-js docs:
// read client (no wallet) + write client (EIP-1193 provider),
// estimateTransactionFeesForWrite -> writeContract -> wait/poll ->
// isSuccessful check -> read back with LATEST_FINAL.

import {
  validateClaimInput,
  normalizeClaim,
  buildClaimHtml,
  escapeHtml,
  txStageLabel,
  claimIdFromCount,
  friendlyError,
  isPlaceholderAddress,
  shortAddress,
  explorerTxUrl,
  explorerAddressUrl,
} from "./logic.js";

const CONFIG = window.PAGEFACTCHECK_CONFIG ?? {};
const params = new URLSearchParams(window.location.search);
const CONTRACT_ADDRESS = (params.get("contract") || CONFIG.CONTRACT_ADDRESS || "").trim();
const EXPLORER = CONFIG.EXPLORER_URL || "https://explorer-studio.genlayer.com";
const LS_KEY = "pagefactcheck.pendingTx.v1";

const $ = (id) => document.getElementById(id);
const els = {
  sdkBanner: $("sdk-banner"),
  configBanner: $("config-banner"),
  walletBtn: $("wallet-btn"),
  walletStatus: $("wallet-status"),
  networkStatus: $("network-status"),
  contractLine: $("contract-line"),
  form: $("claim-form"),
  statement: $("statement"),
  sourceInputs: [$("source-1"), $("source-2"), $("source-3")],
  formErrors: $("form-errors"),
  submitBtn: $("submit-btn"),
  resolveBtn: $("resolve-btn"),
  claimIdOut: $("claim-id-out"),
  lookupInput: $("lookup-input"),
  lookupBtn: $("lookup-btn"),
  resumeBanner: $("resume-banner"),
  resumeBtn: $("resume-btn"),
  txList: $("tx-list"),
  result: $("result"),
  statusLine: $("status-line"),
};

let sdk = null;
let chains = null;
let types = null;
let readClient = null;
let writeClient = null;
let walletAddress = null;
let currentClaimId = params.get("claim") || null;
let busy = false;

// Pick MetaMask specifically when several wallet extensions are installed.
// window.ethereum alone is whichever extension injected last, which can be a
// different wallet (observed live: OKX Wallet winning the injection race).
// EIP-6963 lets each wallet announce itself; MetaMask's rdns is io.metamask.
let metamaskProvider = null;
window.addEventListener("eip6963:announceProvider", (event) => {
  if (event.detail?.info?.rdns === "io.metamask") {
    metamaskProvider = event.detail.provider;
  }
});
window.dispatchEvent(new Event("eip6963:requestProvider"));

function getProvider() {
  if (metamaskProvider) return metamaskProvider;
  const eth = window.ethereum;
  if (eth?.providers?.length) {
    return eth.providers.find((p) => p.isMetaMask) || eth.providers[0];
  }
  return eth || null;
}

function setStatus(text) {
  els.statusLine.textContent = text;
}

function setBusy(value) {
  busy = value;
  els.submitBtn.disabled = value || !writeClient || isPlaceholderAddress(CONTRACT_ADDRESS);
  els.resolveBtn.disabled = value || !writeClient || !currentClaimId;
  els.lookupBtn.disabled = value || !readClient || isPlaceholderAddress(CONTRACT_ADDRESS);
}

function showBanner(el, html) {
  el.innerHTML = html;
  el.hidden = false;
}

function addTxEntry(kind, hash) {
  const li = document.createElement("li");
  li.className = "tx-entry";
  li.dataset.hash = hash;
  li.innerHTML = `
    <div class="tx-head">
      <span class="tx-kind">${escapeHtml(kind)}</span>
      <span class="tx-stage" data-stage>Submitted</span>
    </div>
    <a class="tx-hash" href="${explorerTxUrl(EXPLORER, hash)}" target="_blank" rel="noopener">${escapeHtml(hash)}</a>
    <div class="tx-detail" data-detail>Waiting for consensus…</div>`;
  els.txList.prepend(li);
  return li;
}

function updateTxEntry(li, tx) {
  const stage = li.querySelector("[data-stage]");
  const detail = li.querySelector("[data-detail]");
  stage.textContent = txStageLabel(tx);
  const parts = [];
  if (tx?.statusName) parts.push(`status ${tx.statusName}`);
  if (tx?.txExecutionResultName) parts.push(`execution ${tx.txExecutionResultName}`);
  if (tx?.queuePosition != null) parts.push(`queue #${tx.queuePosition}`);
  detail.textContent = parts.join(" · ") || "Waiting for consensus…";
}

function persistPending(kind, hash, claimId) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ kind, hash, claimId, at: Date.now() }));
  } catch {
    /* storage unavailable; tracking continues in-memory */
  }
}

function clearPending() {
  try {
    localStorage.removeItem(LS_KEY);
  } catch {
    /* ignore */
  }
  els.resumeBanner.hidden = true;
}

async function loadSdk() {
  sdk = await import("genlayer-js");
  chains = await import("genlayer-js/chains");
  types = await import("genlayer-js/types");
  readClient = sdk.createClient({ chain: chains.studionet });
}

async function connectWallet() {
  const provider = getProvider();
  if (!provider) {
    showBanner(
      els.sdkBanner,
      "No EIP-1193 wallet found. Install MetaMask, then reload this page. " +
        "Read-only claim lookup still works once a contract address is configured.",
    );
    return;
  }
  try {
    setStatus("Requesting wallet connection…");
    const accounts = await provider.request({ method: "eth_requestAccounts" });
    walletAddress = accounts?.[0] ?? null;
    if (!walletAddress) throw new Error("Wallet returned no account.");

    writeClient = sdk.createClient({
      chain: chains.studionet,
      account: walletAddress,
      provider,
    });
    // Switches MetaMask to Studionet (adds the network if missing).
    await writeClient.connect("studionet");

    els.walletStatus.textContent = `Connected: ${shortAddress(walletAddress)}`;
    els.walletBtn.textContent = "Wallet connected";
    els.walletBtn.disabled = true;
    await refreshNetworkStatus();
    setStatus("Wallet connected on GenLayer Studio (chain 61999).");
  } catch (error) {
    setStatus(friendlyError(error));
    els.walletStatus.textContent = "Not connected";
  } finally {
    setBusy(false);
  }
}

async function refreshNetworkStatus() {
  const provider = getProvider();
  if (!provider) {
    els.networkStatus.textContent = "Network: no wallet";
    return;
  }
  try {
    const chainIdHex = await provider.request({ method: "eth_chainId" });
    const chainId = parseInt(chainIdHex, 16);
    els.networkStatus.textContent =
      chainId === CONFIG.CHAIN_ID
        ? `Network: GenLayer Studio (${chainId}) ✓`
        : `Network: chain ${chainId} — switch to GenLayer Studio (${CONFIG.CHAIN_ID}) before writing`;
  } catch {
    els.networkStatus.textContent = "Network: unknown";
  }
}

async function writeWithFees(write) {
  const estimate = await writeClient.estimateTransactionFeesForWrite(write);
  return writeClient.writeContract({
    ...write,
    fees: {
      distribution: estimate.distribution,
      feeValue: estimate.feeValue,
    },
  });
}

// Poll a transaction to finalization, updating the UI as stored state moves.
// Once a hash exists we never resubmit the write; on timeout the hash stays
// persisted so tracking can resume.
async function trackTx(kind, hash, claimId) {
  const li = addTxEntry(kind, hash);
  persistPending(kind, hash, claimId ?? currentClaimId);
  const deadline = Date.now() + 15 * 60 * 1000;
  let tx = null;
  while (Date.now() < deadline) {
    try {
      tx = await readClient.getTransaction({ hash });
      updateTxEntry(li, tx);
      // genlayer-js may report finality via statusName/status rather than
      // lifecycle (observed live: FINALIZED on-chain while lifecycle stayed
      // unset), so accept any of them as terminal.
      const lifecycle = String(tx?.lifecycle ?? "");
      const statusName = String(tx?.statusName ?? tx?.status ?? "");
      if (
        lifecycle === "finalized" ||
        lifecycle === "canceled" ||
        statusName === "FINALIZED" ||
        statusName === "CANCELED"
      )
        break;
    } catch {
      li.querySelector("[data-detail]").textContent =
        "Still waiting — the transaction is not visible yet. Tracking continues; do not resubmit.";
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  const terminal =
    tx?.lifecycle === "finalized" ||
    tx?.lifecycle === "canceled" ||
    tx?.statusName === "FINALIZED" ||
    tx?.statusName === "CANCELED" ||
    tx?.status === "FINALIZED" ||
    tx?.status === "CANCELED";
  if (!tx || !terminal) {
    try {
      tx = await readClient.waitForFinalization({ hash, interval: 5000, retries: 60 });
      updateTxEntry(li, tx);
    } catch {
      li.querySelector("[data-detail]").textContent =
        "Finalization not confirmed yet. The transaction ID is saved — use “Resume tracking” after reloading instead of resubmitting.";
      return { tx, finalized: false };
    }
  }
  const finalized = tx?.lifecycle === "finalized" || tx?.statusName === "FINALIZED";
  if (finalized) clearPending();
  return { tx, finalized };
}

async function readClaim(claimId, variant) {
  const raw = await readClient.readContract({
    address: CONTRACT_ADDRESS,
    functionName: "get_claim",
    args: [claimId],
    transactionHashVariant: variant,
  });
  return normalizeClaim(raw);
}

function renderClaim(claim) {
  currentClaimId = claim.id || currentClaimId;
  els.claimIdOut.textContent = currentClaimId ? `Claim ID: ${currentClaimId}` : "";
  els.result.innerHTML = buildClaimHtml(claim, {
    explorerBase: EXPLORER,
    contractAddress: CONTRACT_ADDRESS,
  });
  els.result.hidden = false;
  setBusy(false);
}

async function pollResolvedClaim(claimId) {
  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    const claim = await readClaim(claimId, types.TransactionHashVariant.LATEST_NONFINAL);
    renderClaim(claim);
    if (claim.hasResolved) {
      const finalClaim = await readClaim(claimId, types.TransactionHashVariant.LATEST_FINAL);
      renderClaim(finalClaim);
      return finalClaim;
    }
    setStatus(`Claim ${claimId} is being judged by validators…`);
    await new Promise((resolve) => setTimeout(resolve, 6000));
  }
  setStatus("Resolution is taking longer than expected. The claim ID is saved above — look it up again in a few minutes.");
  return null;
}

async function onSubmit(event) {
  event.preventDefault();
  if (busy) return;
  const validation = validateClaimInput(
    els.statement.value,
    els.sourceInputs.map((input) => input.value),
  );
  if (!validation.ok) {
    els.formErrors.innerHTML = validation.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("");
    els.formErrors.hidden = false;
    return;
  }
  els.formErrors.hidden = true;
  setBusy(true);
  try {
    setStatus("Estimating fees and submitting claim… confirm in MetaMask.");
    const hash = await writeWithFees({
      address: CONTRACT_ADDRESS,
      functionName: "submit_claim_multi",
      args: [validation.statement, JSON.stringify(validation.urls)],
    });
    setStatus("Claim transaction submitted. Waiting for consensus…");
    const { tx, finalized } = await trackTx("Submit claim", hash, null);
    if (!finalized) return;
    if (!sdk.isSuccessful(tx)) {
      setStatus(
        `Submit transaction did not succeed: ${tx?.statusName ?? "?"} / ${tx?.txExecutionResultName ?? "?"}. ` +
          "Inspect it on the explorer before retrying.",
      );
      return;
    }
    const count = await readClient.readContract({
      address: CONTRACT_ADDRESS,
      functionName: "get_claim_count",
      args: [],
      transactionHashVariant: types.TransactionHashVariant.LATEST_FINAL,
    });
    const claimId = claimIdFromCount(count);
    if (!claimId) throw new Error("Claim was submitted but its ID could not be derived from get_claim_count.");
    currentClaimId = claimId;
    setStatus(`Claim stored as ${claimId}. Now resolve it to run multi-source judging.`);
    renderClaim(await readClaim(claimId, types.TransactionHashVariant.LATEST_FINAL));
  } catch (error) {
    setStatus(friendlyError(error));
  } finally {
    setBusy(false);
  }
}

async function onResolve() {
  if (busy || !currentClaimId) return;
  setBusy(true);
  try {
    setStatus(`Estimating fees and resolving ${currentClaimId}… confirm in MetaMask. Validators will fetch each source and judge it.`);
    const hash = await writeWithFees({
      address: CONTRACT_ADDRESS,
      functionName: "resolve_claim",
      args: [currentClaimId],
    });
    const { tx, finalized } = await trackTx("Resolve claim", hash, currentClaimId);
    if (finalized && !sdk.isSuccessful(tx)) {
      setStatus(
        `Resolve transaction did not succeed: ${tx?.statusName ?? "?"} / ${tx?.txExecutionResultName ?? "?"}. ` +
          "Inspect it on the explorer; do not blindly resubmit.",
      );
      return;
    }
    const claim = await pollResolvedClaim(currentClaimId);
    if (claim) setStatus(`Resolved: ${claim.verdict} — ${claim.agreement}`);
  } catch (error) {
    setStatus(friendlyError(error));
  } finally {
    setBusy(false);
  }
}

async function onLookup() {
  const claimId = els.lookupInput.value.trim();
  if (!/^claim-\d+$/.test(claimId)) {
    setStatus("Enter a claim ID in the form claim-1, claim-2, …");
    return;
  }
  setBusy(true);
  try {
    setStatus(`Loading ${claimId}…`);
    const claim = await readClaim(claimId, types.TransactionHashVariant.LATEST_FINAL);
    renderClaim(claim);
    setStatus(claim.hasResolved ? `Loaded ${claimId}: ${claim.verdict}` : `Loaded ${claimId}: not resolved yet.`);
  } catch (error) {
    setStatus(friendlyError(error));
  } finally {
    setBusy(false);
  }
}

function fillPreset(kind) {
  if (kind === "supported") {
    els.statement.value = "GenLayer's Testnet Clarke is open to everyone";
    els.sourceInputs[0].value = "https://genlayer.com/";
    els.sourceInputs[1].value = "https://docs.genlayer.com/developers/networks";
    els.sourceInputs[2].value = "";
  } else {
    els.statement.value = "GenLayer mainnet is expected in Q4 2026";
    els.sourceInputs[0].value = "https://genlayer.com/";
    els.sourceInputs[1].value = "https://docs.genlayer.com/developers/networks";
    els.sourceInputs[2].value = "";
  }
  els.formErrors.hidden = true;
  setStatus("Preset filled. Review the sources, then submit — validators judge against the live pages, so wording matters.");
}

async function resumePending() {
  let pending = null;
  try {
    pending = JSON.parse(localStorage.getItem(LS_KEY) ?? "null");
  } catch {
    pending = null;
  }
  if (!pending?.hash) return;
  els.resumeBanner.hidden = false;
  els.resumeBtn.onclick = async () => {
    setBusy(true);
    try {
      const { finalized } = await trackTx(pending.kind ?? "Transaction", pending.hash, pending.claimId);
      if (finalized) {
        // A resumed submit has no claim ID stored (it is derived after
        // finalization), so recover it from the claim count the same way
        // onSubmit does; otherwise the page cannot offer Resolve.
        let claimId = pending.claimId;
        if (!claimId && pending.kind === "Submit claim") {
          const count = await readClient.readContract({
            address: CONTRACT_ADDRESS,
            functionName: "get_claim_count",
            args: [],
            transactionHashVariant: types.TransactionHashVariant.LATEST_FINAL,
          });
          claimId = claimIdFromCount(count);
        }
        if (claimId) {
          currentClaimId = claimId;
          setStatus(`Claim stored as ${claimId}. Now resolve it to run multi-source judging.`);
          renderClaim(await readClaim(claimId, types.TransactionHashVariant.LATEST_FINAL));
        }
      }
    } catch (error) {
      setStatus(friendlyError(error));
    } finally {
      setBusy(false);
    }
  };
}

async function init() {
  els.contractLine.innerHTML = isPlaceholderAddress(CONTRACT_ADDRESS)
    ? "Contract: not configured yet — deploy the v3 contract and set its address in config.js (or pass ?contract=0x…)."
    : `Contract: <a href="${explorerAddressUrl(EXPLORER, CONTRACT_ADDRESS)}" target="_blank" rel="noopener">${escapeHtml(CONTRACT_ADDRESS)}</a> on GenLayer Studio (chain 61999)`;
  if (isPlaceholderAddress(CONTRACT_ADDRESS)) {
    showBanner(
      els.configBanner,
      "This deployment has no contract address configured yet, so on-chain actions are disabled. " +
        "The form validation below still mirrors the contract rules.",
    );
  }

  try {
    await loadSdk();
  } catch (error) {
    showBanner(
      els.sdkBanner,
      "The genlayer-js SDK could not be loaded from the CDN, so wallet and contract actions are unavailable. " +
        "Check your connection and reload. Details: " + escapeHtml(friendlyError(error)),
    );
    setBusy(false);
    return;
  }

  els.walletBtn.addEventListener("click", connectWallet);
  els.form.addEventListener("submit", onSubmit);
  els.resolveBtn.addEventListener("click", onResolve);
  els.lookupBtn.addEventListener("click", onLookup);
  document.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => fillPreset(btn.dataset.preset));
  });
  const provider = getProvider();
  if (provider?.on) {
    provider.on("accountsChanged", () => window.location.reload());
    provider.on("chainChanged", refreshNetworkStatus);
  }

  await refreshNetworkStatus();
  await resumePending();
  setBusy(false);

  if (currentClaimId && !isPlaceholderAddress(CONTRACT_ADDRESS)) {
    els.lookupInput.value = currentClaimId;
    await onLookup();
  } else {
    setStatus("Connect MetaMask on GenLayer Studio, enter a claim with 2–3 sources, and submit.");
  }
}

init();
