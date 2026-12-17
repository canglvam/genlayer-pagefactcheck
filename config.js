// PageFactCheck deployment configuration.
//
// Set CONTRACT_ADDRESS to the deployed PageFactCheck v3 contract address
// after deploying contracts/page_fact_check_v3.py in GenLayer Studio.
// A `?contract=0x...` URL parameter overrides this value for testing.
window.PAGEFACTCHECK_CONFIG = {
  // Deployed 2026-12-14 on GenLayer Studio (chain 61999), deploy tx
  // 0x455b29d7ccd64cf80f7d34212bad3e881e822727bbb3474e5aeed05838da3f01.
  CONTRACT_ADDRESS: "0x2fd8CabCE79c68a384433964F430D38D2724BF71",

  // GenLayer Studionet (hosted Studio environment).
  CHAIN_ID: 61999,
  CHAIN_ID_HEX: "0xf22f",
  CHAIN_NAME: "GenLayer Studio",
  RPC_URL: "https://studio.genlayer.com/api",
  EXPLORER_URL: "https://explorer-studio.genlayer.com",
  CURRENCY_SYMBOL: "GEN",
};
