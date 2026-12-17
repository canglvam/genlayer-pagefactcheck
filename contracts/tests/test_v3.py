import json

def test_v3_multi_source_supported(direct_vm, direct_deploy, direct_alice):
    contract = direct_deploy("contracts/page_fact_check_v3.py")
    direct_vm.sender = direct_alice
    claim_id = contract.submit_claim_multi(
        "GenLayer mainnet is expected in Q4 2026",
        json.dumps(["https://genlayer.com/", "https://docs.genlayer.com/"]),
    )
    assert claim_id == "claim-1"
    direct_vm.mock_web(r".*genlayer\.com.*", {"status": 200, "body": "Next Clarke, then Mainnet in Q4 2026"})
    direct_vm.mock_llm(r".*fact-checker.*", json.dumps({"verdict": "SUPPORTED", "evidence": "Page states Mainnet in Q4 2026"}))
    contract.resolve_claim("claim-1")
    claim = contract.get_claim("claim-1")
    assert claim["has_resolved"] is True
    assert claim["verdict"] == "SUPPORTED"
    assert claim["agreement"] == "2/2 SUPPORTED, 0 REFUTED, 0 UNCLEAR"
    assert len(claim["per_source"]) == 2

def test_v3_rejects_single_source(direct_vm, direct_deploy, direct_alice):
    contract = direct_deploy("contracts/page_fact_check_v3.py")
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("Provide 2 to 3 source URLs"):
        contract.submit_claim_multi("Some claim", json.dumps(["https://example.com/"]))

def test_v3_rejects_duplicate_sources(direct_vm, direct_deploy, direct_alice):
    contract = direct_deploy("contracts/page_fact_check_v3.py")
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("Source URLs must be distinct"):
        contract.submit_claim_multi("Some claim", json.dumps(["https://example.com/", "https://example.com/"]))
