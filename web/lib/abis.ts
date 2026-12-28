// Minimal ABIs for the UI. Generated from the Solidity interfaces but
// trimmed to only the calls/events the frontend uses.

export const IssuerABI = [
  { type: "function", name: "depositETH",  stateMutability: "payable",  inputs: [{name:"receiver",type:"address"},{name:"minSharesOut",type:"uint256"}], outputs:[{name:"ethrMinted",type:"uint256"},{name:"sharesOut",type:"uint256"}] },
  { type: "function", name: "depositWETH", stateMutability: "nonpayable",inputs: [{name:"wethIn",type:"uint256"},{name:"receiver",type:"address"},{name:"minSharesOut",type:"uint256"}], outputs:[{name:"ethrMinted",type:"uint256"},{name:"sharesOut",type:"uint256"}] },
  { type: "function", name: "mintETHR",    stateMutability: "nonpayable",inputs: [{name:"wethIn",type:"uint256"},{name:"receiver",type:"address"},{name:"minEthrOut",type:"uint256"}], outputs:[{name:"ethrOut",type:"uint256"}] },
  { type: "function", name: "mintETHRfromETH", stateMutability:"payable",inputs:[{name:"receiver",type:"address"},{name:"minEthrOut",type:"uint256"}], outputs:[{name:"ethrOut",type:"uint256"}] },
  { type: "function", name: "redeemETHR",  stateMutability: "nonpayable",inputs:[{name:"ethrIn",type:"uint256"},{name:"receiver",type:"address"},{name:"minWethOut",type:"uint256"},{name:"asETH",type:"bool"}],outputs:[{name:"wethOut",type:"uint256"}] },
  { type: "function", name: "quoteDeposit",stateMutability:"view",       inputs:[{name:"wethIn",type:"uint256"}],outputs:[{name:"ethrOut",type:"uint256"},{name:"sharesOut",type:"uint256"}] },
  { type: "function", name: "quoteRedeem", stateMutability:"view",       inputs:[{name:"shares",type:"uint256"}],outputs:[{name:"ethrOut",type:"uint256"},{name:"wethOut",type:"uint256"}] },
] as const;

export const ETHRABI = [
  { type: "function", name: "balanceOf",      stateMutability:"view", inputs:[{name:"a",type:"address"}], outputs:[{type:"uint256"}] },
  { type: "function", name: "totalSupply",    stateMutability:"view", inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "redemptionValue",stateMutability:"view", inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "mintFeeBps",     stateMutability:"view", inputs:[], outputs:[{type:"uint16"}] },
  { type: "function", name: "redeemFeeBps",   stateMutability:"view", inputs:[], outputs:[{type:"uint16"}] },
  { type: "function", name: "approve",        stateMutability:"nonpayable", inputs:[{name:"spender",type:"address"},{name:"amount",type:"uint256"}], outputs:[{type:"bool"}] },
  { type: "function", name: "allowance",      stateMutability:"view", inputs:[{name:"o",type:"address"},{name:"s",type:"address"}], outputs:[{type:"uint256"}] },
] as const;

export const SETHRABI = [
  { type: "function", name: "balanceOf",       stateMutability:"view", inputs:[{name:"a",type:"address"}],outputs:[{type:"uint256"}] },
  { type: "function", name: "totalAssets",     stateMutability:"view", inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "totalSupply",     stateMutability:"view", inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "convertToAssets", stateMutability:"view", inputs:[{name:"shares",type:"uint256"}], outputs:[{type:"uint256"}] },
  { type: "function", name: "cooldownPeriod",  stateMutability:"view", inputs:[], outputs:[{type:"uint64"}] },
  { type: "function", name: "vestingPeriod",   stateMutability:"view", inputs:[], outputs:[{type:"uint64"}] },
  { type: "function", name: "cooldown",        stateMutability:"nonpayable", inputs:[{name:"shares",type:"uint256"}], outputs:[{name:"ticketId",type:"uint256"}] },
  { type: "function", name: "claim",           stateMutability:"nonpayable", inputs:[{name:"ticketId",type:"uint256"},{name:"receiver",type:"address"}], outputs:[{name:"assets",type:"uint256"}] },
  { type: "function", name: "ticket",          stateMutability:"view", inputs:[{name:"id",type:"uint256"}], outputs:[{type:"tuple", components:[{name:"owner",type:"address"},{name:"assets",type:"uint128"},{name:"readyAt",type:"uint64"},{name:"claimed",type:"bool"}]}] },
] as const;

export const TreasuryABI = [
  { type: "function", name: "totalCustodyValue", stateMutability:"view", inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "redemptionValue",   stateMutability:"view", inputs:[], outputs:[{type:"uint256"}] },
] as const;

export const NAVOracleABI = [
  { type: "function", name: "ethxUsd", stateMutability:"view", inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "ethrUsd", stateMutability:"view", inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "nav",     stateMutability:"view", inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "mNav",    stateMutability:"view", inputs:[], outputs:[{type:"uint256"}] },
] as const;

export const PegControllerABI = [
  { type: "function", name: "targetDividendBps",   stateMutability:"view", inputs:[], outputs:[{type:"uint16"}] },
  { type: "function", name: "dynamicCapBps",       stateMutability:"view", inputs:[], outputs:[{type:"uint16"}] },
  { type: "function", name: "atParMintActive",     stateMutability:"view", inputs:[], outputs:[{type:"bool"}] },
  { type: "function", name: "atParRedeemActive",   stateMutability:"view", inputs:[], outputs:[{type:"bool"}] },
] as const;

export const WETHABI = [
  { type: "function", name: "balanceOf", stateMutability:"view", inputs:[{name:"a",type:"address"}], outputs:[{type:"uint256"}] },
  { type: "function", name: "deposit",   stateMutability:"payable", inputs:[], outputs:[] },
  { type: "function", name: "withdraw",  stateMutability:"nonpayable", inputs:[{type:"uint256"}], outputs:[] },
  { type: "function", name: "approve",   stateMutability:"nonpayable", inputs:[{name:"s",type:"address"},{name:"a",type:"uint256"}], outputs:[{type:"bool"}] },
  { type: "function", name: "allowance", stateMutability:"view", inputs:[{name:"o",type:"address"},{name:"s",type:"address"}], outputs:[{type:"uint256"}] },
] as const;

// ETHX is a vanilla pausable ERC20. The frontend only needs balance / supply
// / approve flows for the zapper + staking.
export const ETHXABI = [
  { type: "function", name: "balanceOf",   stateMutability:"view",         inputs:[{name:"a",type:"address"}],outputs:[{type:"uint256"}] },
  { type: "function", name: "totalSupply", stateMutability:"view",         inputs:[],outputs:[{type:"uint256"}] },
  { type: "function", name: "approve",     stateMutability:"nonpayable",   inputs:[{name:"s",type:"address"},{name:"a",type:"uint256"}],outputs:[{type:"bool"}] },
  { type: "function", name: "allowance",   stateMutability:"view",         inputs:[{name:"o",type:"address"},{name:"s",type:"address"}],outputs:[{type:"uint256"}] },
  { type: "function", name: "decimals",    stateMutability:"view",         inputs:[],outputs:[{type:"uint8"}] },
] as const;

// ETHXStaking — Synthetix-style rewards vault. Rewards token is WETH.
// Note: sETHX is non-transferable; balance == staked amount.
export const ETHXStakingABI = [
  { type: "function", name: "stake",              stateMutability:"nonpayable", inputs:[{name:"amount",type:"uint256"}], outputs:[] },
  { type: "function", name: "stakeFor",           stateMutability:"nonpayable", inputs:[{name:"receiver",type:"address"},{name:"amount",type:"uint256"}], outputs:[] },
  { type: "function", name: "unstake",            stateMutability:"nonpayable", inputs:[{name:"amount",type:"uint256"}], outputs:[] },
  { type: "function", name: "claim",              stateMutability:"nonpayable", inputs:[], outputs:[{name:"reward",type:"uint256"}] },
  { type: "function", name: "exit",               stateMutability:"nonpayable", inputs:[], outputs:[] },
  { type: "function", name: "earned",             stateMutability:"view",       inputs:[{name:"account",type:"address"}], outputs:[{type:"uint256"}] },
  { type: "function", name: "rewardPerToken",     stateMutability:"view",       inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "rewardRate",         stateMutability:"view",       inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "periodFinish",       stateMutability:"view",       inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "rewardsDuration",    stateMutability:"view",       inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "balanceOf",          stateMutability:"view",       inputs:[{name:"a",type:"address"}], outputs:[{type:"uint256"}] },
  { type: "function", name: "totalSupply",        stateMutability:"view",       inputs:[], outputs:[{type:"uint256"}] },
  { type: "function", name: "stakingToken",       stateMutability:"view",       inputs:[], outputs:[{type:"address"}] },
  { type: "function", name: "rewardToken",        stateMutability:"view",       inputs:[], outputs:[{type:"address"}] },
] as const;

// ETHXZapper — atomic UniV3 buy + stake into ETHXStaking.
export const ETHXZapperABI = [
  { type: "function", name: "buyAndStakeETH",  stateMutability:"payable",    inputs:[{name:"minEthxOut",type:"uint256"},{name:"receiver",type:"address"}], outputs:[{name:"ethxOut",type:"uint256"}] },
  { type: "function", name: "buyAndStakeWETH", stateMutability:"nonpayable", inputs:[{name:"wethIn",type:"uint256"},{name:"minEthxOut",type:"uint256"},{name:"receiver",type:"address"}], outputs:[{name:"ethxOut",type:"uint256"}] },
  { type: "function", name: "weth",            stateMutability:"view",       inputs:[], outputs:[{type:"address"}] },
  { type: "function", name: "ethx",            stateMutability:"view",       inputs:[], outputs:[{type:"address"}] },
  { type: "function", name: "staking",         stateMutability:"view",       inputs:[], outputs:[{type:"address"}] },
] as const;
