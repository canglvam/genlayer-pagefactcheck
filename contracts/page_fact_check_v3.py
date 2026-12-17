# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }

import json
from dataclasses import dataclass
from genlayer import *


@allow_storage
@dataclass
class MultiClaim:
    id: str
    submitter: str
    statement: str
    source_urls_json: str  # JSON array of 2-3 https URLs
    has_resolved: bool
    verdict: str  # overall: "SUPPORTED" / "REFUTED" / "UNCLEAR"
    agreement: str  # e.g. "2/3 SUPPORTED, 0 REFUTED, 1 UNCLEAR"
    per_source_json: str  # JSON array: [{url, verdict, evidence}, ...]
    evidence: str  # combined decisive evidence across sources


class PageFactCheckV3(gl.Contract):
    """Multi-source cross-check fact-checker (milestone iteration of v2).

    v2 judged a claim against one page. v3 requires 2-3 independent
    source URLs, judges the claim against each source separately, and
    aggregates the per-source verdicts with a deterministic rule:

    - SUPPORTED: at least 2 sources SUPPORTED and none REFUTED
    - REFUTED:   at least 2 sources REFUTED and none SUPPORTED
    - UNCLEAR:   anything else (sources conflict, or support is thin)

    Equivalence design carries over from v2, which fixed a real Studionet
    consensus failure: each per-source verdict is a single token compared
    under strict equivalence, while each evidence sentence is free text
    compared under the comparative (LLM-judged) principle. The overall
    verdict and agreement string are pure functions of the per-source
    verdicts, so they are deterministic once the per-source verdicts
    reach consensus.

    Lifecycle: submit_claim_multi -> resolve_claim -> get_claim.
    """

    claims: TreeMap[str, MultiClaim]
    claim_count: u256

    def __init__(self):
        self.claim_count = u256(0)

    def _parse_sources(self, source_urls_json: str) -> list:
        try:
            urls = json.loads(source_urls_json)
        except Exception:
            raise gl.vm.UserError("source_urls_json must be a JSON array")
        if not isinstance(urls, list) or len(urls) < 2 or len(urls) > 3:
            raise gl.vm.UserError("Provide 2 to 3 source URLs")
        cleaned = []
        for url in urls:
            url = str(url).strip()
            if not url.startswith("https://"):
                raise gl.vm.UserError("Every source URL must start with https://")
            if url in cleaned:
                raise gl.vm.UserError("Source URLs must be distinct")
            cleaned.append(url)
        return cleaned

    def _judge_one_source(self, statement: str, source_url: str) -> dict:
        def judge_verdict() -> str:
            web_data = gl.nondet.web.render(source_url, mode="text")
            task = f"""
You are a fact-checker. Decide whether the web page content below supports
the following claim.

Claim:
{statement}

Web page content:
{web_data}

Respond in JSON:
{{
    "verdict": str // "SUPPORTED" if the page clearly supports the claim,
                   // "REFUTED" if the page clearly contradicts it,
                   // "UNCLEAR" otherwise
}}
It is mandatory that you respond only using the JSON format above,
nothing else. Don't include any other words or characters,
your output must be only JSON without any formatting prefix or suffix.
This result should be perfectly parsable by a JSON parser without errors.
        """
            result = gl.nondet.exec_prompt(task, response_format="json")
            verdict = str(result["verdict"]).strip().upper()
            if verdict not in ("SUPPORTED", "REFUTED", "UNCLEAR"):
                verdict = "UNCLEAR"
            return verdict

        verdict = gl.eq_principle.strict_eq(judge_verdict)

        def judge_evidence() -> str:
            web_data = gl.nondet.web.render(source_url, mode="text")
            task = f"""
You are a fact-checker. The claim below was judged "{verdict}" against
the web page content.

Claim:
{statement}

Web page content:
{web_data}

Respond in JSON:
{{
    "evidence": str // one short sentence quoting or paraphrasing the
                    // decisive passage from the page that justifies
                    // the verdict "{verdict}"
}}
It is mandatory that you respond only using the JSON format above,
nothing else. Don't include any other words or characters,
your output must be only JSON without any formatting prefix or suffix.
This result should be perfectly parsable by a JSON parser without errors.
        """
            result = gl.nondet.exec_prompt(task, response_format="json")
            return str(result["evidence"]).strip()

        evidence = gl.eq_principle.prompt_comparative(
            judge_evidence,
            "The two evidence sentences are equivalent if both quote or "
            "paraphrase page content that supports the same verdict about "
            "the claim, even when the wording differs.",
        )
        return {"url": source_url, "verdict": verdict, "evidence": evidence}

    def _aggregate(self, per_source: list) -> tuple:
        supported = sum(1 for item in per_source if item["verdict"] == "SUPPORTED")
        refuted = sum(1 for item in per_source if item["verdict"] == "REFUTED")
        unclear = sum(1 for item in per_source if item["verdict"] == "UNCLEAR")
        total = len(per_source)
        if supported >= 2 and refuted == 0:
            overall = "SUPPORTED"
        elif refuted >= 2 and supported == 0:
            overall = "REFUTED"
        else:
            overall = "UNCLEAR"
        agreement = (
            f"{supported}/{total} SUPPORTED, {refuted} REFUTED, {unclear} UNCLEAR"
        )
        return overall, agreement

    @gl.public.write
    def submit_claim_multi(self, statement: str, source_urls_json: str) -> str:
        if len(statement) == 0:
            raise gl.vm.UserError("Statement must not be empty")
        urls = self._parse_sources(source_urls_json)

        self.claim_count += u256(1)
        claim_id = "claim-" + str(int(self.claim_count))
        self.claims[claim_id] = MultiClaim(
            id=claim_id,
            submitter=gl.message.sender_address.as_hex,
            statement=statement,
            source_urls_json=json.dumps(urls),
            has_resolved=False,
            verdict="",
            agreement="",
            per_source_json="",
            evidence="",
        )
        return claim_id

    @gl.public.write
    def resolve_claim(self, claim_id: str) -> None:
        if claim_id not in self.claims:
            raise gl.vm.UserError("Claim not found")
        claim = self.claims[claim_id]
        if claim.has_resolved:
            raise gl.vm.UserError("Claim already resolved")

        urls = json.loads(claim.source_urls_json)
        per_source = [self._judge_one_source(claim.statement, url) for url in urls]
        overall, agreement = self._aggregate(per_source)
        combined_evidence = " | ".join(
            f"[{item['verdict']}] {item['evidence']}" for item in per_source
        )

        claim.has_resolved = True
        claim.verdict = overall
        claim.agreement = agreement
        claim.per_source_json = json.dumps(per_source)
        claim.evidence = combined_evidence

    @gl.public.view
    def get_claim(self, claim_id: str) -> dict:
        if claim_id not in self.claims:
            raise gl.vm.UserError("Claim not found")
        claim = self.claims[claim_id]
        return {
            "id": claim.id,
            "submitter": claim.submitter,
            "statement": claim.statement,
            "source_urls": json.loads(claim.source_urls_json),
            "has_resolved": claim.has_resolved,
            "verdict": claim.verdict,
            "agreement": claim.agreement,
            "per_source": json.loads(claim.per_source_json)
            if claim.per_source_json
            else [],
            "evidence": claim.evidence,
        }

    @gl.public.view
    def get_claim_count(self) -> int:
        return int(self.claim_count)
