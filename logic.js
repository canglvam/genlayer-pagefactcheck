// Pure application logic for PageFactCheck.
// No SDK or DOM imports here, so this module is unit-testable in Node.

export const VERDICTS = ["SUPPORTED", "REFUTED", "UNCLEAR"];

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function isValidAddress(value) {
  return typeof value === "string" && ADDRESS_RE.test(value.trim());
}

export function isPlaceholderAddress(value) {
  return !isValidAddress(value) || /^0x0{40}$/i.test(value.trim());
}

export function shortAddress(address) {
  if (!isValidAddress(address)) return String(address ?? "");
  const a = address.trim();
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function explorerTxUrl(explorerBase, txHash) {
  return `${explorerBase.replace(/\/$/, "")}/tx/${txHash}`;
}

export function explorerAddressUrl(explorerBase, address) {
  return `${explorerBase.replace(/\/$/, "")}/address/${address}`;
}

// Mirrors the contract's _parse_sources validation exactly:
// - 2 to 3 source URLs
// - every URL starts with https://
// - URLs must be distinct (after trimming)
// - statement must not be empty
// Returns { ok: true, statement, urls } or { ok: false, errors: [...] }.
export function validateClaimInput(statement, rawUrls) {
  const errors = [];
  const cleanStatement = typeof statement === "string" ? statement.trim() : "";
  if (cleanStatement.length === 0) {
    errors.push("Statement must not be empty.");
  }

  const urls = (Array.isArray(rawUrls) ? rawUrls : [])
    .map((u) => (typeof u === "string" ? u.trim() : ""))
    .filter((u) => u.length > 0);

  if (urls.length < 2 || urls.length > 3) {
    errors.push("Provide 2 to 3 source URLs.");
  }
  for (const url of urls) {
    if (!url.startsWith("https://")) {
      errors.push(`Every source URL must start with https:// — check: ${url}`);
    } else {
      try {
        const parsed = new URL(url);
        if (!parsed.hostname || !parsed.hostname.includes(".")) {
          errors.push(`Source URL does not look like a public web page: ${url}`);
        }
      } catch {
        errors.push(`Source URL is not a valid URL: ${url}`);
      }
    }
  }
  if (new Set(urls).size !== urls.length) {
    errors.push("Source URLs must be distinct.");
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, statement: cleanStatement, urls };
}

// The contract's deterministic aggregation, mirrored for display and tests:
// SUPPORTED needs >=2 SUPPORTED and 0 REFUTED; REFUTED mirrors it;
// anything else (conflict or thin support) is UNCLEAR.
export function aggregateVerdicts(perSourceVerdicts) {
  const verdicts = (perSourceVerdicts ?? []).map((v) =>
    VERDICTS.includes(v) ? v : "UNCLEAR",
  );
  const supported = verdicts.filter((v) => v === "SUPPORTED").length;
  const refuted = verdicts.filter((v) => v === "REFUTED").length;
  const unclear = verdicts.filter((v) => v === "UNCLEAR").length;
  let overall = "UNCLEAR";
  if (supported >= 2 && refuted === 0) overall = "SUPPORTED";
  else if (refuted >= 2 && supported === 0) overall = "REFUTED";
  return {
    overall,
    agreement: `${supported}/${verdicts.length} SUPPORTED, ${refuted} REFUTED, ${unclear} UNCLEAR`,
    supported,
    refuted,
    unclear,
    total: verdicts.length,
  };
}

// GenLayer calldata decoding can surface dicts as plain objects or Maps,
// and nested JSON fields as strings. Normalize a get_claim result into a
// plain, render-ready object.
function toPlain(value) {
  if (value instanceof Map) {
    const out = {};
    for (const [k, v] of value.entries()) out[k] = toPlain(v);
    return out;
  }
  if (Array.isArray(value)) return value.map(toPlain);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = toPlain(v);
    return out;
  }
  return value;
}

function parseMaybeJson(value, fallback) {
  if (typeof value !== "string") return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function normalizeClaim(raw) {
  const claim = toPlain(raw ?? {});
  const perSourceRaw = parseMaybeJson(claim.per_source ?? claim.per_source_json, []);
  const perSource = (Array.isArray(perSourceRaw) ? perSourceRaw : []).map((item) => {
    const entry = toPlain(item ?? {});
    const verdict = VERDICTS.includes(entry.verdict) ? entry.verdict : "UNCLEAR";
    return {
      url: String(entry.url ?? ""),
      verdict,
      evidence: String(entry.evidence ?? ""),
    };
  });
  const sourceUrlsRaw = parseMaybeJson(claim.source_urls ?? claim.source_urls_json, []);
  const sourceUrls = (Array.isArray(sourceUrlsRaw) ? sourceUrlsRaw : []).map(String);
  const verdict = VERDICTS.includes(claim.verdict) ? claim.verdict : "";
  return {
    id: String(claim.id ?? ""),
    submitter: String(claim.submitter ?? ""),
    statement: String(claim.statement ?? ""),
    sourceUrls,
    hasResolved: claim.has_resolved === true,
    verdict,
    agreement: String(claim.agreement ?? ""),
    perSource,
    evidence: String(claim.evidence ?? ""),
  };
}

export function verdictMeta(verdict) {
  switch (verdict) {
    case "SUPPORTED":
      return { label: "Supported", tone: "supported", symbol: "✓" };
    case "REFUTED":
      return { label: "Refuted", tone: "refuted", symbol: "✗" };
    case "UNCLEAR":
      return { label: "Unclear", tone: "unclear", symbol: "?" };
    default:
      return { label: "Pending", tone: "pending", symbol: "…" };
  }
}

// Human-readable lifecycle stage from a GenLayerTransaction-like object
// (statusName / lifecycle / txExecutionResultName as exposed by genlayer-js).
export function txStageLabel(tx) {
  if (!tx) return "Not submitted";
  const status = String(tx.statusName ?? "");
  const lifecycle = String(tx.lifecycle ?? "");
  if (lifecycle === "finalized" || status === "FINALIZED") return "Finalized";
  if (lifecycle === "decided" || status === "ACCEPTED") return "Decided (accepted)";
  if (lifecycle === "canceled" || status === "CANCELED") return "Canceled";
  if (status) return `Processing (${status})`;
  return "Processing";
}

export function claimIdFromCount(count) {
  const n = typeof count === "bigint" ? Number(count) : Number(count);
  if (!Number.isInteger(n) || n < 1) return null;
  return `claim-${n}`;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Builds the result-section HTML for a normalized claim. All contract- and
// web-derived strings are escaped: evidence sentences quote live web pages
// and must never be able to inject markup into the page.
export function buildClaimHtml(claim, { explorerBase, contractAddress }) {
  const meta = verdictMeta(claim.hasResolved ? claim.verdict : "");
  const perSourceCards = claim.perSource
    .map((item) => {
      const m = verdictMeta(item.verdict);
      return `
        <article class="source-card tone-${m.tone}">
          <div class="source-head">
            <span class="chip tone-${m.tone}">${m.symbol} ${escapeHtml(m.label)}</span>
            <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.url)}</a>
          </div>
          <p class="evidence">${escapeHtml(item.evidence || "No evidence sentence stored.")}</p>
        </article>`;
    })
    .join("");
  return `
    <div class="verdict-banner tone-${meta.tone}">
      <span class="verdict-symbol" aria-hidden="true">${meta.symbol}</span>
      <div>
        <div class="verdict-label">${claim.hasResolved ? escapeHtml(meta.label) : "Not resolved yet"}</div>
        <div class="verdict-agreement">${escapeHtml(claim.agreement || "Run Resolve to judge this claim against its sources.")}</div>
      </div>
    </div>
    <h3>Claim</h3>
    <p class="statement">${escapeHtml(claim.statement)}</p>
    <h3>Sources judged</h3>
    <div class="source-grid">${perSourceCards || "<p>No per-source results yet.</p>"}</div>
    ${claim.evidence ? `<h3>Combined evidence</h3><p class="evidence">${escapeHtml(claim.evidence)}</p>` : ""}
    <p class="meta-line">Submitted by ${escapeHtml(shortAddress(claim.submitter))} ·
      <a href="${explorerAddressUrl(explorerBase, contractAddress)}" target="_blank" rel="noopener">contract on explorer</a> ·
      <a href="?contract=${encodeURIComponent(contractAddress)}&claim=${encodeURIComponent(claim.id)}">permalink to this claim</a>
    </p>`;
}

export function friendlyError(error) {
  const message = String(error?.message ?? error ?? "Unknown error");
  if (error?.code === 4001 || /user rejected|rejected the request/i.test(message)) {
    return "You rejected the wallet request. Nothing was submitted — you can try again when ready.";
  }
  if (/insufficient funds|insufficient balance/i.test(message)) {
    return "The wallet does not hold enough test GEN for this transaction. Use the faucet button in GenLayer Studio to top up, then retry.";
  }
  if (/claim not found/i.test(message)) {
    return "That claim ID was not found on this contract. Check the ID (format: claim-1, claim-2, …) and the contract address.";
  }
  if (/already resolved/i.test(message)) {
    return "This claim has already been resolved. Load it below to see the stored verdict.";
  }
  if (/provide 2 to 3 source urls/i.test(message)) return "Provide 2 to 3 source URLs.";
  if (/must start with https/i.test(message)) return "Every source URL must start with https://.";
  if (/must be distinct/i.test(message)) return "Source URLs must be distinct.";
  if (/statement must not be empty/i.test(message)) return "Statement must not be empty.";
  return message;
}
