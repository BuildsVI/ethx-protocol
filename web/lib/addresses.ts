// Per-chain deployment addresses. Populate after running script/deploy.js.
// You can also import the JSON written to deployments/<network>.json.

export type ProtocolAddresses = {
  chainId: number;
  rpcUrl?: string;
  ETHX:             `0x${string}`;
  Treasury:         `0x${string}`;
  ETHR:             `0x${string}`;
  sETHR:            `0x${string}`;
  YieldDistributor: `0x${string}`;
  PegController:    `0x${string}`;
  JuniorATM:        `0x${string}`;
  NAVOracle:        `0x${string}`;
  Buffer:           `0x${string}`;
  AaveV3Adapter:    `0x${string}`;
  Issuer:           `0x${string}`;
  ETHXStaking:      `0x${string}`;
  ETHXZapper:       `0x${string}` | null;
  LiquidityManager: `0x${string}` | null;
  WETH:             `0x${string}`;
};

// Filled in after deploy. Use 0x000... as placeholder.
export const ADDRESSES: Record<number, ProtocolAddresses> = {
  // Base mainnet (8453)
  8453: {
    chainId: 8453,
    ETHX:             "0x0000000000000000000000000000000000000000",
    Treasury:         "0x0000000000000000000000000000000000000000",
    ETHR:             "0x0000000000000000000000000000000000000000",
    sETHR:            "0x0000000000000000000000000000000000000000",
    YieldDistributor: "0x0000000000000000000000000000000000000000",
    PegController:    "0x0000000000000000000000000000000000000000",
    JuniorATM:        "0x0000000000000000000000000000000000000000",
    NAVOracle:        "0x0000000000000000000000000000000000000000",
    Buffer:           "0x0000000000000000000000000000000000000000",
    AaveV3Adapter:    "0x0000000000000000000000000000000000000000",
    Issuer:           "0x0000000000000000000000000000000000000000",
    ETHXStaking:      "0x0000000000000000000000000000000000000000",
    ETHXZapper:       "0x0000000000000000000000000000000000000000",
    LiquidityManager: "0x0000000000000000000000000000000000000000",
    WETH:             "0x4200000000000000000000000000000000000006",
  },
  // Base Sepolia (84532)
  84532: {
    chainId: 84532,
    ETHX:             "0x0000000000000000000000000000000000000000",
    Treasury:         "0x0000000000000000000000000000000000000000",
    ETHR:             "0x0000000000000000000000000000000000000000",
    sETHR:            "0x0000000000000000000000000000000000000000",
    YieldDistributor: "0x0000000000000000000000000000000000000000",
    PegController:    "0x0000000000000000000000000000000000000000",
    JuniorATM:        "0x0000000000000000000000000000000000000000",
    NAVOracle:        "0x0000000000000000000000000000000000000000",
    Buffer:           "0x0000000000000000000000000000000000000000",
    AaveV3Adapter:    "0x0000000000000000000000000000000000000000",
    Issuer:           "0x0000000000000000000000000000000000000000",
    ETHXStaking:      "0x0000000000000000000000000000000000000000",
    ETHXZapper:       "0x0000000000000000000000000000000000000000",
    LiquidityManager: "0x0000000000000000000000000000000000000000",
    WETH:             "0x4200000000000000000000000000000000000006",
  },
};

export const DEFAULT_CHAIN_ID = 8453;

export function getAddresses(chainId: number): ProtocolAddresses {
  const a = ADDRESSES[chainId];
  if (!a) throw new Error(`No addresses configured for chainId ${chainId}`);
  return a;
}
