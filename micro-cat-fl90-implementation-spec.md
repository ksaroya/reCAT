# Micro-CAT FL90 Implementation Specification
## Claude Code Project Generation Document

**Version:** 1.0
**Target:** EVM L2 (Base/Arbitrum) Parametric Hurricane Cover
**Generated From:** PRD v1.2

---

## 1. Project Overview

### 1.1 What We're Building

A fully-collateralized, on-chain parametric reinsurance note for Florida hurricanes, implemented as a binary prediction market where:
- Users mint 1 YES + 1 NO token for 1 USDC
- Winner token redeems for 1 USDC at settlement
- Loser token redeems for 0

### 1.2 Core Mechanics

```
Trigger Event = (Cat-3+ Florida Landfall) AND (PCS FL Loss ≥ $5B)
Season: August 1 - October 31
Limit: $40M
Premium: $7.2M (18% RoL)
Opening Prices: YES = $0.10, NO = $0.90
```

### 1.3 Tech Stack

| Layer | Technology |
|-------|------------|
| Smart Contracts | Solidity 0.8.24+, Foundry |
| Frontend | Next.js 14, React 18, TypeScript, Tailwind, wagmi/viem |
| Indexing | The Graph (Subgraph) |
| Backend API | Node.js/Express or Next.js API Routes |
| Oracle | Chainlink OCR + UMA Optimistic Oracle |
| Chain | Base (primary) or Arbitrum One |

---

## 2. Smart Contract Architecture

### 2.1 Contract Structure

```
contracts/
├── core/
│   ├── EscrowVault.sol          # Main vault - holds USDC, mints tokens, settles
│   ├── YesToken.sol             # ERC-20 YES token
│   ├── NoToken.sol              # ERC-20 NO token
│   └── HedgeAgent.sol           # Authorized hedge executor
├── oracle/
│   ├── OracleAdapter.sol        # Chainlink + UMA integration
│   └── interfaces/
│       ├── IChainlinkOCR.sol
│       └── IUMAOptimisticOracle.sol
├── governance/
│   └── TimelockGovernor.sol     # Parameter updates with 48h delay
├── libraries/
│   ├── EscrowAccounting.sol     # Invariant enforcement
│   └── FixedPointMath.sol       # Price calculations
└── interfaces/
    ├── IEscrowVault.sol
    ├── IYesNoToken.sol
    └── IHedgeAgent.sol
```

### 2.2 EscrowVault.sol Specification

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title EscrowVault
 * @notice Core vault for FL90 parametric hurricane cover
 * 
 * INVARIANTS (pre-settlement):
 *   usdcBalance == principalCollateral + premiumReceived - feesPaid - hedgeBudgetSpent
 *   principalCollateral is IMMUTABLE until settlement
 * 
 * KEY FLOWS:
 *   1. Users mint() - deposit USDC, receive YES + NO tokens
 *   2. Cedant fundPremium() - deposits premium
 *   3. Admin payFees() - transfers fees to DAO (one-time)
 *   4. HedgeAgent spendHedgeBudget() - buys YES tokens from premium
 *   5. Oracle settle() - determines winner
 *   6. Users redeem() - burn winning token for 1 USDC
 */

interface IEscrowVault {
    // ============ Events ============
    event Minted(address indexed user, uint256 amountUSDC, uint256 yesTokens, uint256 noTokens);
    event PremiumFunded(address indexed cedant, uint256 amount);
    event FeesPaid(address indexed dao, uint256 upfrontFee, uint256 adminFee);
    event HedgeBudgetSet(uint256 budget);
    event HedgeSpent(uint256 amount, uint256 totalSpent);
    event MintPaused(string reason);
    event MintResumed();
    event Settled(Winner winner);
    event Redeemed(address indexed user, Token token, uint256 amount, uint256 usdcReceived);
    
    // ============ Enums ============
    enum Winner { NONE, YES, NO }
    enum Token { YES, NO }
    enum MarketStatus { PENDING, ACTIVE, PAUSED, SETTLED }
    
    // ============ Core Functions ============
    
    /// @notice Mint YES + NO tokens by depositing USDC (1:1:1 ratio)
    /// @param amountUSDC Amount of USDC to deposit
    function mint(uint256 amountUSDC) external;
    
    /// @notice Cedant funds premium (whitelisted caller only)
    /// @param amountUSDC Premium amount in USDC
    function fundPremium(uint256 amountUSDC) external;
    
    /// @notice Pay protocol fees to DAO (one-time, callable by admin)
    function payFees() external;
    
    /// @notice Set hedge budget from premium pool (admin only)
    /// @param budgetUSDC Maximum USDC HedgeAgent can spend
    function setHedgeBudget(uint256 budgetUSDC) external;
    
    /// @notice Spend from hedge budget (HedgeAgent only)
    /// @param amount USDC to transfer for YES purchases
    /// @param recipient Where to send USDC (DEX/RFQ)
    function spendHedgeBudget(uint256 amount, address recipient) external;
    
    /// @notice Pause minting (called if hedge underfilled)
    function pauseMint() external;
    
    /// @notice Resume minting
    function resumeMint() external;
    
    /// @notice Settle the market with oracle result
    /// @param oracleReport Encoded oracle data with winner determination
    function settle(bytes calldata oracleReport) external;
    
    /// @notice Redeem winning tokens for USDC
    /// @param token Which token to redeem (must be winner)
    /// @param amount Number of tokens to redeem
    function redeem(Token token, uint256 amount) external;
    
    // ============ View Functions ============
    
    function getMarketStatus() external view returns (MarketStatus);
    function getWinner() external view returns (Winner);
    function getPrincipalCollateral() external view returns (uint256);
    function getPremiumBalance() external view returns (uint256);
    function getHedgeBudgetRemaining() external view returns (uint256);
    function getTotalMinted() external view returns (uint256);
    function checkInvariant() external view returns (bool valid, string memory error);
}
```

### 2.3 YesNoToken.sol Specification

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title YesToken / NoToken
 * @notice ERC-20 tokens representing binary outcome positions
 * 
 * PROPERTIES:
 *   - Only EscrowVault can mint/burn
 *   - Immutable metadata after deployment
 *   - Standard ERC-20 transferability
 *   - Redemption happens via EscrowVault.redeem()
 */

interface IYesNoToken {
    /// @notice Mint tokens (vault only)
    function mint(address to, uint256 amount) external;
    
    /// @notice Burn tokens during redemption (vault only)
    function burn(address from, uint256 amount) external;
    
    /// @notice Get the associated vault
    function vault() external view returns (address);
    
    /// @notice Check if this is the YES or NO token
    function isYesToken() external view returns (bool);
}
```

### 2.4 HedgeAgent.sol Specification

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title HedgeAgent
 * @notice Executes Re Protocol's hedge by buying YES tokens
 * 
 * PARAMETERS:
 *   - targetFill: 100% of limit
 *   - minFill: 95% by T+48h
 *   - maxSlippage: 50 bps
 * 
 * BEHAVIOR:
 *   - Executes TWAP on DEX + RFQ to approved MMs
 *   - Emits progress events
 *   - Triggers mint pause if underfilled at deadline
 */

interface IHedgeAgent {
    event HedgeProgress(uint256 filled, uint256 target, uint256 avgPriceBps);
    event HedgeComplete(uint256 totalFilled, uint256 avgPriceBps);
    event HedgeUnderfilled(uint256 filled, uint256 target);
    
    struct HedgeParams {
        uint256 targetAmount;      // YES tokens to acquire
        uint256 minFillPercent;    // 9500 = 95%
        uint256 maxSlippageBps;    // 50 = 0.5%
        uint256 deadline;          // Unix timestamp
    }
    
    /// @notice Initialize hedge campaign
    function initializeHedge(HedgeParams calldata params) external;
    
    /// @notice Execute TWAP order chunk
    /// @param router DEX router address
    /// @param swapData Encoded swap calldata
    function executeTwapChunk(address router, bytes calldata swapData) external;
    
    /// @notice Execute RFQ fill
    /// @param mm Market maker address
    /// @param amount YES tokens to receive
    /// @param price Price in USDC (6 decimals)
    /// @param signature MM's signed quote
    function executeRfqFill(
        address mm,
        uint256 amount,
        uint256 price,
        bytes calldata signature
    ) external;
    
    /// @notice Check and handle deadline (triggers pause if underfilled)
    function checkDeadline() external;
    
    /// @notice Current hedge status
    function getHedgeStatus() external view returns (
        uint256 filled,
        uint256 target,
        uint256 avgPriceBps,
        bool complete,
        bool underfilled
    );
}
```

### 2.5 OracleAdapter.sol Specification

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title OracleAdapter
 * @notice Integrates Chainlink OCR for data + UMA for dispute resolution
 * 
 * DATA SOURCES:
 *   - NOAA/NHC: Hurricane category, landfall coordinates
 *   - PCS: Florida insured loss estimate
 * 
 * FLOW:
 *   1. Chainlink OCR posts NOAA + PCS data
 *   2. Adapter determines if trigger conditions met
 *   3. UMA 24h dispute window opens
 *   4. If no dispute or dispute resolved, posts final winner
 */

interface IOracleAdapter {
    event DataReceived(
        uint8 nhcCategory,
        bool landfallConfirmed,
        int256 landfallLat,
        int256 landfallLon,
        uint256 pcsLossUSD
    );
    event TriggerEvaluated(bool triggerMet, string reason);
    event DisputeWindowOpened(bytes32 assertionId, uint256 expiresAt);
    event DisputeRaised(bytes32 assertionId, address disputer);
    event DisputeResolved(bytes32 assertionId, bool originalAssertionValid);
    event WinnerDetermined(IEscrowVault.Winner winner);
    
    struct OracleState {
        uint8 nhcCategory;          // 0-5, 0 = no storm
        bool landfallConfirmed;     // NOAA confirmed FL landfall
        int256 landfallLat;         // Latitude * 1e6
        int256 landfallLon;         // Longitude * 1e6
        uint256 pcsLossUSD;         // PCS estimate in USD
        bool disputeActive;
        bytes32 assertionId;
        uint256 disputeDeadline;
        IEscrowVault.Winner pendingWinner;
        IEscrowVault.Winner finalWinner;
    }
    
    /// @notice Receive Chainlink OCR report
    function receiveOracleReport(bytes calldata report) external;
    
    /// @notice Manually submit data (fallback committee)
    function submitCommitteeAttestation(
        bytes calldata data,
        bytes[] calldata signatures
    ) external;
    
    /// @notice Get current oracle state
    function getOracleState() external view returns (OracleState memory);
    
    /// @notice Check if trigger conditions are met
    function evaluateTrigger() external view returns (bool met, string memory reason);
    
    /// @notice Finalize winner after dispute window
    function finalizeWinner() external;
    
    // ============ Constants ============
    function CATEGORY_THRESHOLD() external pure returns (uint8);  // 3
    function PCS_THRESHOLD_USD() external pure returns (uint256); // 5_000_000_000
    function DISPUTE_WINDOW() external pure returns (uint256);    // 24 hours
}
```

### 2.6 Key Invariants & Security

```solidity
// EscrowAccounting.sol - Library for invariant checks

library EscrowAccounting {
    struct State {
        uint256 principalCollateral;  // From NO minters
        uint256 premiumReceived;      // From cedant
        uint256 feesPaid;             // To DAO
        uint256 hedgeBudgetSpent;     // To DEX/MM for YES
        uint256 releasedPremium;      // If streaming enabled
    }
    
    /// @notice Verify the core accounting invariant
    /// @param usdcBalance Actual USDC balance in vault
    /// @param state Current accounting state
    /// @return valid True if invariant holds
    function checkInvariant(
        uint256 usdcBalance,
        State memory state
    ) internal pure returns (bool valid) {
        uint256 expected = state.principalCollateral 
            + state.premiumReceived 
            - state.feesPaid 
            - state.hedgeBudgetSpent
            - state.releasedPremium;
        
        return usdcBalance == expected;
    }
    
    /// @notice Verify principal is untouched pre-settlement
    function checkPrincipalImmutable(
        uint256 current,
        uint256 previous
    ) internal pure returns (bool) {
        return current == previous;
    }
}
```

---

## 3. Frontend Architecture

### 3.1 Project Structure

```
frontend/
├── app/                          # Next.js 14 App Router
│   ├── layout.tsx
│   ├── page.tsx                  # Markets overview
│   ├── markets/
│   │   └── [marketId]/
│   │       ├── page.tsx          # Market detail
│   │       └── trade/
│   │           └── page.tsx      # Trading interface
│   ├── portfolio/
│   │   └── page.tsx              # User positions
│   ├── cedants/
│   │   └── page.tsx              # Cedant dashboard
│   ├── admin/
│   │   ├── page.tsx              # Re admin console
│   │   └── oracle/
│   │       └── page.tsx          # Oracle monitoring
│   └── api/
│       ├── markets/
│       ├── oracle/
│       └── escrow/
├── components/
│   ├── ui/                       # Base UI components
│   │   ├── Button.tsx
│   │   ├── Card.tsx
│   │   ├── Modal.tsx
│   │   ├── Drawer.tsx
│   │   ├── Tooltip.tsx
│   │   ├── Badge.tsx
│   │   ├── Input.tsx
│   │   └── ...
│   ├── market/
│   │   ├── MarketCard.tsx
│   │   ├── TriggerTiles.tsx
│   │   ├── PriceDisplay.tsx
│   │   ├── DepthChart.tsx
│   │   ├── ProbabilitySparkline.tsx
│   │   └── SeasonBanner.tsx
│   ├── mint/
│   │   ├── MintDrawer.tsx
│   │   ├── OutcomeTiles.tsx
│   │   ├── ApyCalculator.tsx
│   │   └── MintConfirmation.tsx
│   ├── portfolio/
│   │   ├── PositionsTable.tsx
│   │   ├── OracleCapsule.tsx
│   │   ├── RedeemButton.tsx
│   │   └── SettlementCountdown.tsx
│   ├── oracle/
│   │   ├── OracleStatus.tsx
│   │   ├── NHCDisplay.tsx
│   │   ├── PCSEstimate.tsx
│   │   └── DisputeTimer.tsx
│   ├── admin/
│   │   ├── HedgeConsole.tsx
│   │   ├── EscrowInvariantCheck.tsx
│   │   ├── FeeLedger.tsx
│   │   └── MintPauseToggle.tsx
│   └── layout/
│       ├── Header.tsx
│       ├── Navigation.tsx
│       ├── StatusLights.tsx
│       └── Footer.tsx
├── hooks/
│   ├── useMarket.ts
│   ├── useMint.ts
│   ├── useRedeem.ts
│   ├── useOracle.ts
│   ├── usePositions.ts
│   ├── useEscrow.ts
│   └── useHedgeStatus.ts
├── lib/
│   ├── contracts.ts              # Contract ABIs & addresses
│   ├── subgraph.ts               # GraphQL queries
│   ├── calculations.ts           # APY, payoff calcs
│   └── format.ts                 # Number/date formatting
├── providers/
│   ├── Web3Provider.tsx          # wagmi config
│   └── QueryProvider.tsx         # React Query
├── styles/
│   └── globals.css
└── types/
    ├── market.ts
    ├── oracle.ts
    └── escrow.ts
```

### 3.2 Key Component Specifications

#### MarketCard.tsx
```typescript
interface MarketCardProps {
  market: {
    id: string;
    name: string;           // "FL90 2025"
    season: string;         // "Aug 1 – Oct 31"
    triggerProbability: number;  // 0.10
    yesPrice: number;       // 0.10
    noPrice: number;        // 0.90
    depth: {
      yes: number;
      no: number;
    };
    volume24h: number;
    timeRemaining: number;  // seconds
    status: 'active' | 'paused' | 'settled';
  };
}

// Display:
// - Season banner with countdown
// - Trigger tiles (Cat-3+ FL + PCS ≥ $5B)
// - Price stats (YES/NO prices, implied prob, depth, volume)
// - Primary CTA: "Mint & Sell YES"
// - Secondary CTA: "Trade"
```

#### MintDrawer.tsx
```typescript
interface MintDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  market: Market;
  reBidPrice: number;  // Re's standing YES bid (0.10)
}

// Flow:
// 1. USDC input with balance display
// 2. Preview: "Receive 1 YES + 1 NO per 1 USDC"
// 3. Highlight: "Re standing YES bid $0.10 → your NO cost = $0.90"
// 4. Outcome tiles:
//    - No storm (~90%): Redeem NO @ $1.00 → +11.1% (~44% APY)
//    - Storm (~10%): NO → $0 (max loss)
// 5. Tooltips for mechanics
// 6. Approve + Mint buttons
```

#### OutcomeTiles.tsx
```typescript
interface OutcomeTilesProps {
  noPrice: number;           // 0.90
  triggerProbability: number; // 0.10
  daysRemaining: number;     // ~90
}

// Calculate and display:
// - No Event scenario: ((1/noPrice) - 1) return, APY
// - Event scenario: -100% of noPrice
// - Clear probability labels
```

#### PositionsTable.tsx
```typescript
interface Position {
  market: string;
  token: 'YES' | 'NO';
  quantity: number;
  costBasis: number;
  markToMarket: number;
  unrealizedPnL: number;
  impliedApy: number;
}

// Columns: Market, Token, Qty, Cost, MTM, P/L, APY, Actions
// Actions: Sell, Redeem (if settled and winner)
// Includes CSV/PDF export
```

#### OracleCapsule.tsx
```typescript
interface OracleCapsuleProps {
  state: {
    nhcCategory: number;
    landfallConfirmed: boolean;
    pcsEstimate: number | null;
    disputeActive: boolean;
    disputeDeadline: number | null;
  };
}

// Compact display:
// - NOAA category badge (e.g., "Cat 3")
// - Landfall status
// - PCS estimate (if available)
// - Dispute timer (if active)
```

### 3.3 Design System

```typescript
// design-tokens.ts

export const tokens = {
  // Typography - Inter font
  fontFamily: 'Inter, system-ui, sans-serif',
  fontSize: {
    xs: '12px',
    sm: '14px',
    base: '16px',
    lg: '20px',
    xl: '24px',
    '2xl': '32px',
    '3xl': '40px',
  },
  
  // Spacing - 8px grid
  spacing: {
    1: '8px',
    2: '16px',
    3: '24px',
    4: '32px',
    5: '40px',
    6: '48px',
  },
  
  // Colors - accessible, color-blind safe
  colors: {
    // Primary
    primary: '#2563EB',      // Blue-600
    primaryHover: '#1D4ED8', // Blue-700
    
    // Status
    success: '#16A34A',      // Green-600
    warning: '#D97706',      // Amber-600
    error: '#DC2626',        // Red-600
    info: '#0891B2',         // Cyan-600
    
    // Neutral
    background: '#FFFFFF',
    surface: '#F8FAFC',      // Slate-50
    border: '#E2E8F0',       // Slate-200
    text: '#0F172A',         // Slate-900
    textSecondary: '#64748B', // Slate-500
    
    // Token colors
    yesToken: '#22C55E',     // Green-500
    noToken: '#EF4444',      // Red-500
  },
  
  // Shadows
  shadows: {
    card: '0 1px 3px rgba(0,0,0,0.1), 0 1px 2px rgba(0,0,0,0.06)',
    elevated: '0 4px 6px rgba(0,0,0,0.1), 0 2px 4px rgba(0,0,0,0.06)',
  },
  
  // Border radius
  radius: {
    sm: '4px',
    md: '8px',
    lg: '12px',
    full: '9999px',
  },
  
  // Button padding
  buttonPadding: {
    sm: '8px 12px',
    md: '12px 16px',
  },
};
```

### 3.4 Web3 Integration

```typescript
// lib/contracts.ts

import { createPublicClient, createWalletClient, http } from 'viem';
import { base } from 'viem/chains';

export const CONTRACTS = {
  escrowVault: '0x...',
  yesToken: '0x...',
  noToken: '0x...',
  hedgeAgent: '0x...',
  oracleAdapter: '0x...',
  usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', // USDC on Base
} as const;

// hooks/useMint.ts
export function useMint() {
  const { writeContractAsync } = useWriteContract();
  
  const mint = async (amountUSDC: bigint) => {
    // 1. Approve USDC
    await writeContractAsync({
      address: CONTRACTS.usdc,
      abi: erc20Abi,
      functionName: 'approve',
      args: [CONTRACTS.escrowVault, amountUSDC],
    });
    
    // 2. Mint
    const hash = await writeContractAsync({
      address: CONTRACTS.escrowVault,
      abi: escrowVaultAbi,
      functionName: 'mint',
      args: [amountUSDC],
    });
    
    return hash;
  };
  
  return { mint };
}
```

---

## 4. Subgraph Schema

```graphql
# schema.graphql

type Market @entity {
  id: ID!                          # Market identifier (e.g., "fl90-2025q3")
  name: String!
  seasonStart: BigInt!             # Unix timestamp
  seasonEnd: BigInt!
  limit: BigInt!                   # Total limit in USDC (6 decimals)
  premium: BigInt!                 # Premium funded
  feeUpfrontBps: Int!              # 75 = 0.75%
  feeAdminBpsPerYear: Int!         # 125 = 1.25%
  pcsThresholdUSD: BigInt!         # 5_000_000_000
  categoryThreshold: Int!          # 3
  
  # State
  status: MarketStatus!
  winner: Winner!
  totalMinted: BigInt!
  principalCollateral: BigInt!
  hedgeBudget: BigInt!
  hedgeSpent: BigInt!
  feesPaid: BigInt!
  
  # Relations
  mints: [Mint!]! @derivedFrom(field: "market")
  hedgeFills: [HedgeFill!]! @derivedFrom(field: "market")
  redemptions: [Redemption!]! @derivedFrom(field: "market")
  oracleUpdates: [OracleUpdate!]! @derivedFrom(field: "market")
  
  # Timestamps
  createdAt: BigInt!
  settledAt: BigInt
}

enum MarketStatus {
  PENDING
  ACTIVE
  PAUSED
  SETTLED
}

enum Winner {
  NONE
  YES
  NO
}

type Mint @entity {
  id: ID!                          # txHash-logIndex
  market: Market!
  user: Bytes!                     # User address
  amountUSDC: BigInt!
  yesTokens: BigInt!
  noTokens: BigInt!
  timestamp: BigInt!
  txHash: Bytes!
}

type HedgeFill @entity {
  id: ID!
  market: Market!
  filled: BigInt!                  # Cumulative YES acquired
  spentUSDC: BigInt!               # Cumulative USDC spent
  avgPriceBps: Int!                # Average price in bps (1000 = $0.10)
  fillType: FillType!
  timestamp: BigInt!
  txHash: Bytes!
}

enum FillType {
  TWAP
  RFQ
}

type OracleUpdate @entity {
  id: ID!
  market: Market!
  nhcCategory: Int!
  landfallConfirmed: Boolean!
  landfallLat: BigInt              # Latitude * 1e6
  landfallLon: BigInt              # Longitude * 1e6
  pcsLossUSD: BigInt
  source: OracleSource!
  disputed: Boolean!
  timestamp: BigInt!
  txHash: Bytes!
}

enum OracleSource {
  CHAINLINK
  COMMITTEE
}

type Redemption @entity {
  id: ID!
  market: Market!
  user: Bytes!
  token: Token!
  amount: BigInt!
  usdcReceived: BigInt!
  timestamp: BigInt!
  txHash: Bytes!
}

enum Token {
  YES
  NO
}

type User @entity {
  id: ID!                          # User address
  mints: [Mint!]! @derivedFrom(field: "user")
  redemptions: [Redemption!]! @derivedFrom(field: "user")
  totalMinted: BigInt!
  totalRedeemed: BigInt!
}

type EscrowInvariantCheck @entity {
  id: ID!                          # Block number
  market: Market!
  usdcBalance: BigInt!
  principalCollateral: BigInt!
  premiumReceived: BigInt!
  feesPaid: BigInt!
  hedgeBudgetSpent: BigInt!
  calculatedBalance: BigInt!
  isValid: Boolean!
  timestamp: BigInt!
}
```

---

## 5. Backend API

### 5.1 REST Endpoints

```typescript
// app/api/markets/[marketId]/route.ts

/**
 * GET /api/markets/fl90-2025
 * 
 * Returns market metadata, current prices, depth from DEX + subgraph
 */
interface MarketResponse {
  id: string;
  name: string;
  season: {
    start: string;    // ISO date
    end: string;
    daysRemaining: number;
  };
  trigger: {
    categoryThreshold: number;
    pcsThresholdUSD: number;
    impliedProbability: number;
  };
  prices: {
    yes: number;
    no: number;
    lastUpdated: string;
  };
  depth: {
    yesBid: number;
    yesAsk: number;
    noBid: number;
    noAsk: number;
  };
  volume24h: number;
  status: 'pending' | 'active' | 'paused' | 'settled';
  winner?: 'YES' | 'NO';
}

// app/api/oracle/[marketId]/route.ts

/**
 * GET /api/oracle/fl90-2025
 * 
 * Returns current NOAA/PCS data and dispute status
 */
interface OracleResponse {
  noaa: {
    category: number;
    landfallConfirmed: boolean;
    landfallCoordinates?: {
      lat: number;
      lon: number;
    };
    lastAdvisory: string;
    source: string;
  };
  pcs: {
    eventCode?: string;
    estimateUSD?: number;
    issuedAt?: string;
    source: string;
  };
  dispute: {
    active: boolean;
    assertionId?: string;
    deadline?: string;
    disputer?: string;
  };
  triggerMet: boolean;
  triggerReason?: string;
}

// app/api/escrow/[marketId]/audit/route.ts

/**
 * GET /api/escrow/fl90-2025/audit
 * 
 * Returns escrow balances and invariant check
 */
interface EscrowAuditResponse {
  balances: {
    usdcBalance: string;
    principalCollateral: string;
    premiumReceived: string;
    feesPaid: string;
    hedgeBudgetSpent: string;
    hedgeBudgetRemaining: string;
  };
  invariant: {
    calculated: string;
    actual: string;
    isValid: boolean;
    error?: string;
  };
  totals: {
    minted: string;
    redeemed: string;
  };
  lastChecked: string;
}
```

### 5.2 GraphQL Queries

```graphql
# lib/subgraph.ts - Key queries

query GetMarket($id: ID!) {
  market(id: $id) {
    id
    name
    seasonStart
    seasonEnd
    limit
    premium
    status
    winner
    totalMinted
    principalCollateral
    hedgeBudget
    hedgeSpent
    feesPaid
    pcsThresholdUSD
    categoryThreshold
  }
}

query GetUserPositions($user: Bytes!) {
  mints(where: { user: $user }) {
    id
    market {
      id
      name
      status
      winner
    }
    amountUSDC
    yesTokens
    noTokens
    timestamp
  }
  redemptions(where: { user: $user }) {
    id
    market { id }
    token
    amount
    usdcReceived
    timestamp
  }
}

query GetHedgeProgress($marketId: ID!) {
  hedgeFills(
    where: { market: $marketId }
    orderBy: timestamp
    orderDirection: desc
    first: 1
  ) {
    filled
    spentUSDC
    avgPriceBps
    timestamp
  }
  market(id: $marketId) {
    hedgeBudget
    hedgeSpent
    limit
  }
}

query GetOracleHistory($marketId: ID!) {
  oracleUpdates(
    where: { market: $marketId }
    orderBy: timestamp
    orderDirection: desc
  ) {
    nhcCategory
    landfallConfirmed
    pcsLossUSD
    source
    disputed
    timestamp
  }
}

query GetEscrowAudit($marketId: ID!) {
  escrowInvariantChecks(
    where: { market: $marketId }
    orderBy: timestamp
    orderDirection: desc
    first: 100
  ) {
    usdcBalance
    principalCollateral
    premiumReceived
    feesPaid
    hedgeBudgetSpent
    calculatedBalance
    isValid
    timestamp
  }
}
```

---

## 6. Calculation Library

```typescript
// lib/calculations.ts

/**
 * Calculate investor APY for NO position
 * @param noPrice Current NO price (e.g., 0.90)
 * @param daysRemaining Days until season end
 * @returns Annualized return percentage
 */
export function calculateNoApy(noPrice: number, daysRemaining: number): number {
  const periodReturn = (1 / noPrice) - 1;  // e.g., (1/0.90) - 1 = 0.1111
  const annualizedReturn = periodReturn * (365 / daysRemaining);
  return annualizedReturn * 100;  // Return as percentage
}

/**
 * Calculate NO payoff scenarios
 */
export function calculateNoPayoffs(noPrice: number): {
  noEvent: { return: number; percentage: number };
  event: { return: number; percentage: number };
} {
  return {
    noEvent: {
      return: 1 - noPrice,           // e.g., 0.10
      percentage: ((1 / noPrice) - 1) * 100,  // e.g., 11.11%
    },
    event: {
      return: -noPrice,              // e.g., -0.90
      percentage: -100,              // Full loss
    },
  };
}

/**
 * Calculate Re Protocol spread (no event scenario)
 * @param premium Total premium in USD
 * @param hedgeCost Total hedge cost in USD
 * @param fees Total fees in USD
 */
export function calculateReSpread(
  premium: number,
  hedgeCost: number,
  fees: number
): number {
  return premium - hedgeCost - fees;
}

/**
 * Calculate hedge fill percentage
 */
export function calculateHedgeFill(
  yesAcquired: bigint,
  targetLimit: bigint
): number {
  return Number((yesAcquired * 10000n) / targetLimit) / 100;
}

/**
 * Calculate average hedge price in dollars
 */
export function calculateAvgHedgePrice(
  usdcSpent: bigint,
  yesAcquired: bigint
): number {
  if (yesAcquired === 0n) return 0;
  return Number(usdcSpent) / Number(yesAcquired);
}

/**
 * Format USDC amount (6 decimals)
 */
export function formatUsdc(amount: bigint): string {
  return (Number(amount) / 1e6).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Format large USD amounts (e.g., $5B threshold)
 */
export function formatLargeUsd(amount: number): string {
  if (amount >= 1e9) {
    return `$${(amount / 1e9).toFixed(1)}B`;
  }
  if (amount >= 1e6) {
    return `$${(amount / 1e6).toFixed(1)}M`;
  }
  return `$${amount.toLocaleString()}`;
}
```

---

## 7. Testing Strategy

### 7.1 Smart Contract Tests

```solidity
// test/EscrowVault.t.sol

contract EscrowVaultTest is Test {
    EscrowVault vault;
    IERC20 usdc;
    YesToken yesToken;
    NoToken noToken;
    
    function setUp() public {
        // Deploy contracts
    }
    
    // ============ Mint Tests ============
    
    function test_mint_createsEqualTokens() public {
        uint256 amount = 1000e6; // 1000 USDC
        
        vault.mint(amount);
        
        assertEq(yesToken.balanceOf(address(this)), amount);
        assertEq(noToken.balanceOf(address(this)), amount);
    }
    
    function test_mint_updatesPrincipalCollateral() public {
        uint256 amount = 1000e6;
        uint256 before = vault.getPrincipalCollateral();
        
        vault.mint(amount);
        
        assertEq(vault.getPrincipalCollateral(), before + amount);
    }
    
    function test_mint_revertsWhenPaused() public {
        vault.pauseMint();
        
        vm.expectRevert("Minting paused");
        vault.mint(1000e6);
    }
    
    // ============ Invariant Tests ============
    
    function testFuzz_invariantHolds(uint256 mintAmount, uint256 hedgeAmount) public {
        mintAmount = bound(mintAmount, 1e6, 100_000_000e6);
        
        vault.mint(mintAmount);
        vault.fundPremium(mintAmount / 10); // 10% premium
        vault.payFees();
        
        hedgeAmount = bound(hedgeAmount, 0, vault.getHedgeBudgetRemaining());
        vault.spendHedgeBudget(hedgeAmount, address(0xDEAD));
        
        (bool valid, ) = vault.checkInvariant();
        assertTrue(valid, "Invariant violated");
    }
    
    function testFuzz_principalImmutable(uint256 mintAmount, uint256 actions) public {
        mintAmount = bound(mintAmount, 1e6, 100_000_000e6);
        vault.mint(mintAmount);
        
        uint256 principalAfterMint = vault.getPrincipalCollateral();
        
        // Perform various actions
        vault.fundPremium(1_000_000e6);
        vault.payFees();
        vault.spendHedgeBudget(100_000e6, address(0xDEAD));
        
        // Principal unchanged
        assertEq(vault.getPrincipalCollateral(), principalAfterMint);
    }
    
    // ============ Settlement Tests ============
    
    function test_settle_enablesWinnerRedemption() public {
        vault.mint(1000e6);
        
        // Mock oracle report for NO winner
        bytes memory report = abi.encode(IEscrowVault.Winner.NO);
        vault.settle(report);
        
        assertEq(uint(vault.getWinner()), uint(IEscrowVault.Winner.NO));
        
        // Can redeem NO
        vault.redeem(IEscrowVault.Token.NO, 1000e6);
        assertEq(usdc.balanceOf(address(this)), 1000e6);
    }
    
    function test_settle_loserCannotRedeem() public {
        vault.mint(1000e6);
        
        bytes memory report = abi.encode(IEscrowVault.Winner.NO);
        vault.settle(report);
        
        vm.expectRevert("Not winner");
        vault.redeem(IEscrowVault.Token.YES, 1000e6);
    }
    
    // ============ Property Tests ============
    
    function invariant_noCollateralLeakPreSettlement() public {
        uint256 principal = vault.getPrincipalCollateral();
        uint256 premium = vault.getPremiumBalance();
        uint256 fees = vault.feesPaid();
        uint256 hedge = vault.hedgeBudgetSpent();
        
        uint256 expected = principal + premium - fees - hedge;
        assertEq(usdc.balanceOf(address(vault)), expected);
    }
}
```

### 7.2 Frontend Tests

```typescript
// __tests__/calculations.test.ts

describe('calculateNoApy', () => {
  it('calculates correct APY for standard scenario', () => {
    const apy = calculateNoApy(0.90, 90);
    expect(apy).toBeCloseTo(44.44, 1);
  });
  
  it('scales with time remaining', () => {
    const apy30 = calculateNoApy(0.90, 30);
    const apy90 = calculateNoApy(0.90, 90);
    expect(apy30).toBeGreaterThan(apy90);
  });
});

describe('calculateNoPayoffs', () => {
  it('returns correct payoffs for $0.90 NO price', () => {
    const payoffs = calculateNoPayoffs(0.90);
    
    expect(payoffs.noEvent.return).toBeCloseTo(0.10, 2);
    expect(payoffs.noEvent.percentage).toBeCloseTo(11.11, 1);
    expect(payoffs.event.return).toBeCloseTo(-0.90, 2);
    expect(payoffs.event.percentage).toBe(-100);
  });
});

// __tests__/components/MintDrawer.test.tsx

describe('MintDrawer', () => {
  it('displays correct outcome previews', () => {
    render(<MintDrawer isOpen market={mockMarket} reBidPrice={0.10} />);
    
    expect(screen.getByText(/\+11\.1%/)).toBeInTheDocument();
    expect(screen.getByText(/44% APY/)).toBeInTheDocument();
    expect(screen.getByText(/NO → \$0/)).toBeInTheDocument();
  });
  
  it('calculates NO cost correctly', () => {
    render(<MintDrawer isOpen market={mockMarket} reBidPrice={0.10} />);
    
    expect(screen.getByText(/NO cost = \$0\.90/)).toBeInTheDocument();
  });
});
```

---

## 8. Deployment Configuration

### 8.1 Foundry Configuration

```toml
# foundry.toml

[profile.default]
src = "contracts"
out = "out"
libs = ["lib"]
solc = "0.8.24"
optimizer = true
optimizer_runs = 200
via_ir = true

[profile.default.fuzz]
runs = 10000
max_test_rejects = 65536

[rpc_endpoints]
base = "${BASE_RPC_URL}"
base_sepolia = "${BASE_SEPOLIA_RPC_URL}"
arbitrum = "${ARBITRUM_RPC_URL}"

[etherscan]
base = { key = "${BASESCAN_API_KEY}", url = "https://api.basescan.org/api" }
arbitrum = { key = "${ARBISCAN_API_KEY}", url = "https://api.arbiscan.io/api" }
```

### 8.2 Deployment Script

```solidity
// script/Deploy.s.sol

contract DeployFL90 is Script {
    function run() external {
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address usdc = vm.envAddress("USDC_ADDRESS");
        address chainlinkOcr = vm.envAddress("CHAINLINK_OCR");
        address umaOracle = vm.envAddress("UMA_ORACLE");
        address dao = vm.envAddress("DAO_ADDRESS");
        
        vm.startBroadcast(deployerPrivateKey);
        
        // 1. Deploy tokens
        YesToken yesToken = new YesToken("YES-FL90-2025Q3", "YES-FL90");
        NoToken noToken = new NoToken("NO-FL90-2025Q3", "NO-FL90");
        
        // 2. Deploy oracle adapter
        OracleAdapter oracle = new OracleAdapter(
            chainlinkOcr,
            umaOracle,
            3,                    // Category threshold
            5_000_000_000e6       // PCS threshold ($5B)
        );
        
        // 3. Deploy escrow vault
        EscrowVault vault = new EscrowVault(
            usdc,
            address(yesToken),
            address(noToken),
            address(oracle),
            dao,
            1722470400,           // Aug 1, 2025 00:00 UTC
            1730419199,           // Oct 31, 2025 23:59:59 UTC
            75,                   // 0.75% upfront fee
            125                   // 1.25% admin fee
        );
        
        // 4. Deploy hedge agent
        HedgeAgent hedgeAgent = new HedgeAgent(
            address(vault),
            10000,                // 100% target fill
            9500,                 // 95% min fill
            50                    // 50 bps max slippage
        );
        
        // 5. Configure permissions
        yesToken.setVault(address(vault));
        noToken.setVault(address(vault));
        vault.setHedgeAgent(address(hedgeAgent));
        oracle.setVault(address(vault));
        
        vm.stopBroadcast();
        
        // Log addresses
        console.log("YesToken:", address(yesToken));
        console.log("NoToken:", address(noToken));
        console.log("OracleAdapter:", address(oracle));
        console.log("EscrowVault:", address(vault));
        console.log("HedgeAgent:", address(hedgeAgent));
    }
}
```

### 8.3 Environment Variables

```bash
# .env.example

# Deployment
PRIVATE_KEY=
DEPLOYER_ADDRESS=

# Chain RPCs
BASE_RPC_URL=https://mainnet.base.org
BASE_SEPOLIA_RPC_URL=https://sepolia.base.org
ARBITRUM_RPC_URL=https://arb1.arbitrum.io/rpc

# Block Explorers
BASESCAN_API_KEY=
ARBISCAN_API_KEY=

# Contract Addresses (set after deployment)
USDC_ADDRESS=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
CHAINLINK_OCR=
UMA_ORACLE=
DAO_ADDRESS=

# Frontend
NEXT_PUBLIC_CHAIN_ID=8453
NEXT_PUBLIC_ESCROW_VAULT=
NEXT_PUBLIC_YES_TOKEN=
NEXT_PUBLIC_NO_TOKEN=
NEXT_PUBLIC_SUBGRAPH_URL=

# API Keys
ALCHEMY_API_KEY=
WALLETCONNECT_PROJECT_ID=
```

---

## 9. Implementation Phases

### Phase 1: Core Contracts (Week 1-3)
1. EscrowVault.sol with full mint/settle/redeem flow
2. YesToken.sol and NoToken.sol
3. Basic OracleAdapter.sol (mock data for testing)
4. Unit and fuzz tests for all invariants

### Phase 2: Oracle Integration (Week 3-4)
1. Chainlink OCR integration
2. UMA dispute mechanism
3. Committee fallback
4. Oracle simulation test suite

### Phase 3: Hedge Agent (Week 4-5)
1. HedgeAgent.sol with TWAP logic
2. RFQ signature verification
3. Mint pause trigger
4. Integration tests

### Phase 4: Frontend MVP (Week 5-7)
1. Market overview and detail pages
2. Mint drawer with full flow
3. Portfolio and redemption
4. Web3 integration

### Phase 5: Subgraph & API (Week 6-7)
1. Subgraph deployment
2. REST API endpoints
3. Real-time data integration

### Phase 6: Admin & Polish (Week 7-8)
1. Cedant dashboard
2. Re admin console
3. Hedge and oracle monitoring
4. Accessibility audit

### Phase 7: Audit & Launch Prep (Week 9-12)
1. External security audits
2. Bug bounty program
3. Load testing
4. Documentation
5. Mainnet deployment

---

## 10. Acceptance Criteria

### Smart Contracts
- [ ] All invariants hold under 10^6 fuzz events
- [ ] Gas usage: mint < 150k, redeem < 100k
- [ ] Two external audits passed
- [ ] Formal verification on escrow accounting

### Frontend
- [ ] WCAG 2.1 AA compliance
- [ ] <2s initial page load
- [ ] <100ms interaction response
- [ ] Works on mobile viewport

### Oracle
- [ ] Settlement ≤24h after determinability
- [ ] Dispute window functions correctly
- [ ] Fallback committee mechanism tested

### Hedge
- [ ] ≥95% fill within 48h (or mint paused)
- [ ] TWAP + RFQ execution verified
- [ ] Slippage stays within bounds

### Platform
- [ ] 99.9% uptime
- [ ] L1 checkpoints publishing
- [ ] Subgraph indexing correctly
- [ ] All APIs responding

---

## 11. Key Files to Generate

When implementing with Claude Code, generate these files in order:

```
1. Smart Contracts
   - contracts/core/EscrowVault.sol
   - contracts/core/YesToken.sol
   - contracts/core/NoToken.sol
   - contracts/core/HedgeAgent.sol
   - contracts/oracle/OracleAdapter.sol
   - contracts/libraries/EscrowAccounting.sol
   - contracts/interfaces/*.sol

2. Tests
   - test/EscrowVault.t.sol
   - test/HedgeAgent.t.sol
   - test/OracleAdapter.t.sol
   - test/invariants/*.sol

3. Deployment
   - script/Deploy.s.sol
   - script/VerifyContracts.s.sol

4. Subgraph
   - subgraph/schema.graphql
   - subgraph/subgraph.yaml
   - subgraph/src/mappings/*.ts

5. Frontend
   - frontend/app/layout.tsx
   - frontend/app/page.tsx
   - frontend/app/markets/[marketId]/page.tsx
   - frontend/components/market/*.tsx
   - frontend/components/mint/*.tsx
   - frontend/hooks/*.ts
   - frontend/lib/*.ts

6. Configuration
   - foundry.toml
   - package.json
   - tsconfig.json
   - .env.example
```

---

*This document provides complete specifications for implementing Micro-CAT FL90. Each section can be executed independently, allowing for parallel development across smart contracts, frontend, and infrastructure.*
