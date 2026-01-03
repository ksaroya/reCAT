import React, { useState, useEffect, useMemo } from 'react';

// Re Protocol - Catastrophe Markets
// Enhanced with price charts, P&L tracking, and API documentation

export default function ReProtocol() {
  // Markets data
  const markets = [
    { id: 'fl-hurricane', name: 'Florida Hurricane', season: 'Aug – Oct 2025', status: 'active', days: 87, capacity: 40000000, apy: 44, capPrice: 0.90, protPrice: 0.10, trigger: 'Cat 3+ FL landfall AND $5B+ PCS loss' },
    { id: 'ca-earthquake', name: 'California Earthquake', season: '2025', status: 'soon', days: null, capacity: 25000000, apy: 35, capPrice: 0.92, protPrice: 0.08, trigger: 'M7.0+ near major metro' },
    { id: 'gulf-hurricane', name: 'Gulf Coast Hurricane', season: 'Jun – Nov 2025', status: 'soon', days: null, capacity: 30000000, apy: 55, capPrice: 0.88, protPrice: 0.12, trigger: 'Cat 3+ TX/LA landfall AND $3B+ PCS' },
  ];

  // Generate historical price data
  const generatePriceHistory = (baseCapPrice, baseProtPrice, days = 30) => {
    const data = [];
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    
    let capPrice = baseCapPrice - 0.05;
    let protPrice = baseProtPrice + 0.05;
    
    for (let i = days; i >= 0; i--) {
      const date = new Date(now - i * dayMs);
      // Random walk with mean reversion
      const capDrift = (baseCapPrice - capPrice) * 0.1 + (Math.random() - 0.5) * 0.015;
      const protDrift = (baseProtPrice - protPrice) * 0.1 + (Math.random() - 0.5) * 0.015;
      
      capPrice = Math.max(0.5, Math.min(0.98, capPrice + capDrift));
      protPrice = Math.max(0.02, Math.min(0.5, protPrice + protDrift));
      
      // Calculate expected returns
      const capReturn = ((1 / capPrice) - 1) * 100;
      const protReturn = ((1 / protPrice) - 1) * 100;
      
      data.push({
        date: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        timestamp: date.getTime(),
        capPrice: parseFloat(capPrice.toFixed(3)),
        protPrice: parseFloat(protPrice.toFixed(3)),
        capReturn: parseFloat(capReturn.toFixed(1)),
        protReturn: parseFloat(protReturn.toFixed(1)),
      });
    }
    return data;
  };

  const [marketIdx, setMarketIdx] = useState(0);
  const [connected, setConnected] = useState(false);
  const [balance, setBalance] = useState(100000);
  const [positions, setPositions] = useState({});
  const [flowType, setFlowType] = useState(null);
  const [amount, setAmount] = useState('');
  const [storm, setStorm] = useState({ name: '', cat: 0, landed: false, pcs: '' });
  const [settled, setSettled] = useState(false);
  const [winner, setWinner] = useState(null);
  const [showDemo, setShowDemo] = useState(false);
  const [showApi, setShowApi] = useState(false);
  const [chartHover, setChartHover] = useState(null);
  const [orderBook, setOrderBook] = useState({ capBids: 125000, capAsks: 89000, protBids: 45000, protAsks: 67000 });

  const market = markets[marketIdx];
  
  // Generate price history for current market
  const priceHistory = useMemo(() => 
    generatePriceHistory(market.capPrice, market.protPrice, 30),
    [market.capPrice, market.protPrice, marketIdx]
  );
  
  const currentPrices = priceHistory[priceHistory.length - 1];
  const capReturn = ((1 / market.capPrice) - 1) * 100;
  const protMultiple = Math.round(1 / market.protPrice);
  const triggerMet = storm.cat >= 3 && storm.landed && parseFloat(storm.pcs) >= 5;
  
  const numAmount = parseFloat(amount) || 0;
  const price = flowType === 'capacity' ? market.capPrice : market.protPrice;
  const cost = numAmount * price;
  const profit = numAmount - cost;
  const canAfford = cost > 0 && cost <= balance;

  const posKey = market.id + '-' + flowType;
  const capPosition = positions[market.id + '-capacity'];
  const protPosition = positions[market.id + '-protection'];

  const fmt = (n) => {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n.toLocaleString();
  };

  // Calculate P&L for a position
  const calculatePnL = (position, side) => {
    if (!position) return null;
    const currentPrice = side === 'capacity' ? market.capPrice : market.protPrice;
    const avgEntryPrice = position.cost / position.amount;
    const currentValue = position.amount * currentPrice;
    const unrealizedPnL = currentValue - position.cost;
    const pnlPercent = (unrealizedPnL / position.cost) * 100;
    const liquidity = side === 'capacity' ? orderBook.capBids : orderBook.protBids;
    const canClose = liquidity >= currentValue * 0.5;
    
    return {
      avgEntry: avgEntryPrice,
      currentPrice,
      currentValue,
      unrealizedPnL,
      pnlPercent,
      liquidity,
      canClose
    };
  };

  const handleConfirm = () => {
    if (!canAfford) return;
    const existing = positions[posKey] || { amount: 0, cost: 0 };
    setPositions({
      ...positions,
      [posKey]: {
        side: flowType,
        amount: existing.amount + numAmount,
        cost: existing.cost + cost,
        entryTime: Date.now()
      }
    });
    setBalance(balance - cost);
    setFlowType(null);
    setAmount('');
  };

  const handleClosePosition = (side) => {
    const position = positions[market.id + '-' + side];
    if (!position) return;
    
    const pnl = calculatePnL(position, side);
    if (!pnl.canClose) return;
    
    // Simulate closing at current price with 0.5% slippage
    const closeValue = pnl.currentValue * 0.995;
    setBalance(balance + closeValue);
    
    const newPositions = { ...positions };
    delete newPositions[market.id + '-' + side];
    setPositions(newPositions);
  };

  const handleSettle = () => {
    setSettled(true);
    setWinner(triggerMet ? 'protection' : 'capacity');
  };

  const handleReset = () => {
    setSettled(false);
    setWinner(null);
    setStorm({ name: '', cat: 0, landed: false, pcs: '' });
  };

  // Chart component
  const PriceChart = ({ data, height = 200 }) => {
    const width = 100; // percentage
    const padding = { top: 20, right: 50, bottom: 30, left: 50 };
    
    const capPrices = data.map(d => d.capPrice);
    const protPrices = data.map(d => d.protPrice);
    
    const capMin = Math.min(...capPrices) - 0.02;
    const capMax = Math.max(...capPrices) + 0.02;
    const protMin = Math.min(...protPrices) - 0.02;
    const protMax = Math.max(...protPrices) + 0.02;
    
    const scaleCapY = (val) => {
      const range = capMax - capMin;
      return padding.top + ((capMax - val) / range) * (height - padding.top - padding.bottom);
    };
    
    const scaleProtY = (val) => {
      const range = protMax - protMin;
      return padding.top + ((protMax - val) / range) * (height - padding.top - padding.bottom);
    };
    
    const scaleX = (idx) => {
      return padding.left + (idx / (data.length - 1)) * (100 - padding.left - padding.right);
    };
    
    // Generate path strings
    const capPath = data.map((d, i) => 
      `${i === 0 ? 'M' : 'L'} ${scaleX(i)}% ${scaleCapY(d.capPrice)}`
    ).join(' ');
    
    const protPath = data.map((d, i) => 
      `${i === 0 ? 'M' : 'L'} ${scaleX(i)}% ${scaleProtY(d.protPrice)}`
    ).join(' ');

    return (
      <div style={{ position: 'relative', width: '100%', height }}>
        <svg width="100%" height={height} style={{ overflow: 'visible' }}>
          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => (
            <line
              key={i}
              x1={`${padding.left}%`}
              x2={`${100 - padding.right}%`}
              y1={padding.top + pct * (height - padding.top - padding.bottom)}
              y2={padding.top + pct * (height - padding.top - padding.bottom)}
              stroke="rgba(255,255,255,0.06)"
              strokeWidth="1"
            />
          ))}
          
          {/* Capacity price line (green) */}
          <path
            d={capPath}
            fill="none"
            stroke="#4ade80"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          
          {/* Protection price line (amber) */}
          <path
            d={protPath}
            fill="none"
            stroke="#f59e0b"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          
          {/* Left Y-axis labels (Capacity) */}
          <text x="2%" y={padding.top} fill="#4ade80" fontSize="10" dominantBaseline="middle">${capMax.toFixed(2)}</text>
          <text x="2%" y={height - padding.bottom} fill="#4ade80" fontSize="10" dominantBaseline="middle">${capMin.toFixed(2)}</text>
          <text x="2%" y={height / 2} fill="#4ade80" fontSize="9" dominantBaseline="middle" opacity="0.6">CAP</text>
          
          {/* Right Y-axis labels (Protection) */}
          <text x="98%" y={padding.top} fill="#f59e0b" fontSize="10" dominantBaseline="middle" textAnchor="end">${protMax.toFixed(2)}</text>
          <text x="98%" y={height - padding.bottom} fill="#f59e0b" fontSize="10" dominantBaseline="middle" textAnchor="end">${protMin.toFixed(2)}</text>
          <text x="98%" y={height / 2} fill="#f59e0b" fontSize="9" dominantBaseline="middle" textAnchor="end" opacity="0.6">PROT</text>
          
          {/* X-axis labels */}
          {[0, Math.floor(data.length / 2), data.length - 1].map((idx) => (
            <text
              key={idx}
              x={`${scaleX(idx)}%`}
              y={height - 8}
              fill="rgba(255,255,255,0.4)"
              fontSize="10"
              textAnchor="middle"
            >
              {data[idx].date}
            </text>
          ))}
          
          {/* Hover points */}
          {data.map((d, i) => (
            <g key={i}>
              <circle
                cx={`${scaleX(i)}%`}
                cy={scaleCapY(d.capPrice)}
                r="3"
                fill="#4ade80"
                opacity={chartHover === i ? 1 : 0}
              />
              <circle
                cx={`${scaleX(i)}%`}
                cy={scaleProtY(d.protPrice)}
                r="3"
                fill="#f59e0b"
                opacity={chartHover === i ? 1 : 0}
              />
              <rect
                x={`${scaleX(i) - 2}%`}
                y={padding.top}
                width="4%"
                height={height - padding.top - padding.bottom}
                fill="transparent"
                onMouseEnter={() => setChartHover(i)}
                onMouseLeave={() => setChartHover(null)}
                style={{ cursor: 'crosshair' }}
              />
            </g>
          ))}
        </svg>
        
        {/* Hover tooltip */}
        {chartHover !== null && (
          <div style={{
            position: 'absolute',
            top: 8,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(0,0,0,0.9)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 6,
            padding: '6px 10px',
            fontSize: 12,
            display: 'flex',
            gap: 16,
            zIndex: 10
          }}>
            <span style={{ color: 'rgba(255,255,255,0.5)' }}>{data[chartHover].date}</span>
            <span style={{ color: '#4ade80' }}>Cap: ${data[chartHover].capPrice}</span>
            <span style={{ color: '#f59e0b' }}>Prot: ${data[chartHover].protPrice}</span>
          </div>
        )}
      </div>
    );
  };

  // P&L Position Widget
  const PositionWidget = ({ position, side }) => {
    const pnl = calculatePnL(position, side);
    if (!pnl) return null;
    
    const isProfit = pnl.unrealizedPnL >= 0;
    const color = side === 'capacity' ? '#4ade80' : '#f59e0b';
    
    return (
      <div style={{
        padding: 16,
        borderRadius: 12,
        background: 'rgba(255,255,255,0.02)',
        border: `1px solid ${isProfit ? 'rgba(74,222,128,0.2)' : 'rgba(239,68,68,0.2)'}`,
        marginBottom: 12
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: color }} />
            <span style={{ fontWeight: 600, textTransform: 'capitalize' }}>{side}</span>
          </div>
          <span style={{
            padding: '2px 8px',
            borderRadius: 4,
            fontSize: 12,
            fontWeight: 600,
            background: isProfit ? 'rgba(74,222,128,0.1)' : 'rgba(239,68,68,0.1)',
            color: isProfit ? '#4ade80' : '#ef4444'
          }}>
            {isProfit ? '+' : ''}{pnl.pnlPercent.toFixed(2)}%
          </span>
        </div>
        
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13, marginBottom: 12 }}>
          <div>
            <div style={{ color: 'rgba(255,255,255,0.4)', marginBottom: 2 }}>Size</div>
            <div style={{ fontWeight: 500 }}>{fmt(position.amount)}</div>
          </div>
          <div>
            <div style={{ color: 'rgba(255,255,255,0.4)', marginBottom: 2 }}>Avg Entry</div>
            <div style={{ fontWeight: 500 }}>${pnl.avgEntry.toFixed(3)}</div>
          </div>
          <div>
            <div style={{ color: 'rgba(255,255,255,0.4)', marginBottom: 2 }}>Mark Price</div>
            <div style={{ fontWeight: 500 }}>${pnl.currentPrice.toFixed(3)}</div>
          </div>
          <div>
            <div style={{ color: 'rgba(255,255,255,0.4)', marginBottom: 2 }}>Unrealized P&L</div>
            <div style={{ fontWeight: 500, color: isProfit ? '#4ade80' : '#ef4444' }}>
              {isProfit ? '+' : ''}{fmt(pnl.unrealizedPnL)}
            </div>
          </div>
        </div>
        
        <div style={{ 
          padding: '8px 0', 
          borderTop: '1px solid rgba(255,255,255,0.06)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 12
        }}>
          <div style={{ color: 'rgba(255,255,255,0.4)' }}>
            Bid Liquidity: {fmt(pnl.liquidity)}
          </div>
          <button
            onClick={() => handleClosePosition(side)}
            disabled={!pnl.canClose}
            style={{
              padding: '6px 12px',
              borderRadius: 6,
              border: 'none',
              background: pnl.canClose ? (isProfit ? '#4ade80' : '#ef4444') : 'rgba(255,255,255,0.1)',
              color: pnl.canClose ? 'black' : 'rgba(255,255,255,0.3)',
              fontSize: 12,
              fontWeight: 600,
              cursor: pnl.canClose ? 'pointer' : 'not-allowed'
            }}
          >
            {pnl.canClose ? 'Close Position' : 'Low Liquidity'}
          </button>
        </div>
      </div>
    );
  };

  // API Documentation Modal
  const ApiModal = () => (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0,0,0,0.8)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 100,
      padding: 24
    }}>
      <div style={{
        width: '100%',
        maxWidth: 800,
        maxHeight: '90vh',
        overflow: 'auto',
        background: '#111',
        borderRadius: 16,
        border: '1px solid rgba(255,255,255,0.1)'
      }}>
        <div style={{ 
          padding: '16px 24px', 
          borderBottom: '1px solid rgba(255,255,255,0.1)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          position: 'sticky',
          top: 0,
          background: '#111'
        }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>API Documentation</h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'rgba(255,255,255,0.5)' }}>
              Programmatic access to Re Protocol markets
            </p>
          </div>
          <button 
            onClick={() => setShowApi(false)}
            style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)', fontSize: 24, cursor: 'pointer' }}
          >
            ×
          </button>
        </div>
        
        <div style={{ padding: 24 }}>
          {/* Base URL */}
          <div style={{ marginBottom: 32 }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 14, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Base URL</h3>
            <code style={{ 
              display: 'block',
              padding: 12,
              background: 'rgba(255,255,255,0.05)',
              borderRadius: 8,
              fontSize: 14,
              color: '#4ade80'
            }}>
              https://api.re.xyz/v1
            </code>
          </div>

          {/* Authentication */}
          <div style={{ marginBottom: 32 }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 14, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Authentication</h3>
            <p style={{ margin: '0 0 12px', fontSize: 14, color: 'rgba(255,255,255,0.7)' }}>
              Include your API key in the Authorization header:
            </p>
            <code style={{ 
              display: 'block',
              padding: 12,
              background: 'rgba(255,255,255,0.05)',
              borderRadius: 8,
              fontSize: 13,
              color: 'rgba(255,255,255,0.8)'
            }}>
              Authorization: Bearer {"<your-api-key>"}
            </code>
          </div>

          {/* Endpoints */}
          <div style={{ marginBottom: 24 }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 14, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Endpoints</h3>
            
            {/* GET Markets */}
            <div style={{ marginBottom: 24, padding: 16, background: 'rgba(255,255,255,0.02)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.06)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ padding: '2px 8px', borderRadius: 4, background: 'rgba(74,222,128,0.2)', color: '#4ade80', fontSize: 11, fontWeight: 600 }}>GET</span>
                <code style={{ fontSize: 14 }}>/markets</code>
              </div>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>
                List all available catastrophe markets with current prices and metadata.
              </p>
              <pre style={{ margin: 0, padding: 12, background: '#0a0a0a', borderRadius: 8, fontSize: 12, overflow: 'auto' }}>
{`// Response
{
  "markets": [
    {
      "id": "fl-hurricane-2025",
      "name": "Florida Hurricane",
      "status": "active",
      "season": { "start": "2025-08-01", "end": "2025-10-31" },
      "capacity": { "total": 40000000, "deployed": 38200000 },
      "prices": { "capacity": 0.90, "protection": 0.10 },
      "trigger": {
        "type": "parametric",
        "conditions": ["cat3_or_higher", "fl_landfall", "pcs_5b_plus"]
      }
    }
  ]
}`}
              </pre>
            </div>

            {/* GET Prices */}
            <div style={{ marginBottom: 24, padding: 16, background: 'rgba(255,255,255,0.02)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.06)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ padding: '2px 8px', borderRadius: 4, background: 'rgba(74,222,128,0.2)', color: '#4ade80', fontSize: 11, fontWeight: 600 }}>GET</span>
                <code style={{ fontSize: 14 }}>/markets/{"{market_id}"}/prices</code>
              </div>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>
                Get current prices, order book depth, and historical OHLCV data.
              </p>
              <pre style={{ margin: 0, padding: 12, background: '#0a0a0a', borderRadius: 8, fontSize: 12, overflow: 'auto' }}>
{`// Query params: ?interval=1h&limit=100
// Response
{
  "market_id": "fl-hurricane-2025",
  "timestamp": "2025-08-05T14:30:00Z",
  "capacity": { "bid": 0.895, "ask": 0.905, "last": 0.90 },
  "protection": { "bid": 0.095, "ask": 0.105, "last": 0.10 },
  "orderbook": {
    "capacity": { "bids": [[0.895, 50000], [0.89, 125000]], "asks": [[0.905, 45000]] },
    "protection": { "bids": [[0.095, 25000]], "asks": [[0.105, 35000]] }
  },
  "ohlcv": [
    { "t": 1722866400, "o": 0.89, "h": 0.91, "l": 0.885, "c": 0.90, "v": 250000 }
  ]
}`}
              </pre>
            </div>

            {/* POST Order */}
            <div style={{ marginBottom: 24, padding: 16, background: 'rgba(255,255,255,0.02)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.06)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ padding: '2px 8px', borderRadius: 4, background: 'rgba(59,130,246,0.2)', color: '#3b82f6', fontSize: 11, fontWeight: 600 }}>POST</span>
                <code style={{ fontSize: 14 }}>/markets/{"{market_id}"}/orders</code>
              </div>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>
                Place a limit or market order. Requires signed transaction.
              </p>
              <pre style={{ margin: 0, padding: 12, background: '#0a0a0a', borderRadius: 8, fontSize: 12, overflow: 'auto' }}>
{`// Request
{
  "side": "capacity",        // "capacity" or "protection"
  "type": "limit",           // "limit" or "market"
  "direction": "buy",        // "buy" or "sell"
  "amount": 10000,           // coverage amount in USD
  "price": 0.90,             // limit price (omit for market)
  "signature": "0x..."       // EIP-712 signed order
}

// Response
{
  "order_id": "ord_abc123",
  "status": "filled",        // "pending", "partial", "filled", "cancelled"
  "filled_amount": 10000,
  "avg_price": 0.90,
  "tx_hash": "0x..."
}`}
              </pre>
            </div>

            {/* GET Positions */}
            <div style={{ marginBottom: 24, padding: 16, background: 'rgba(255,255,255,0.02)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.06)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ padding: '2px 8px', borderRadius: 4, background: 'rgba(74,222,128,0.2)', color: '#4ade80', fontSize: 11, fontWeight: 600 }}>GET</span>
                <code style={{ fontSize: 14 }}>/positions</code>
              </div>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>
                Get all open positions for the authenticated wallet.
              </p>
              <pre style={{ margin: 0, padding: 12, background: '#0a0a0a', borderRadius: 8, fontSize: 12, overflow: 'auto' }}>
{`// Response
{
  "positions": [
    {
      "market_id": "fl-hurricane-2025",
      "side": "capacity",
      "amount": 50000,
      "avg_entry": 0.895,
      "current_price": 0.90,
      "unrealized_pnl": 279.33,
      "pnl_percent": 0.62
    }
  ]
}`}
              </pre>
            </div>

            {/* WebSocket */}
            <div style={{ padding: 16, background: 'rgba(255,255,255,0.02)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.06)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ padding: '2px 8px', borderRadius: 4, background: 'rgba(168,85,247,0.2)', color: '#a855f7', fontSize: 11, fontWeight: 600 }}>WS</span>
                <code style={{ fontSize: 14 }}>wss://ws.re.xyz/v1</code>
              </div>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>
                Real-time price updates, order book changes, and event notifications.
              </p>
              <pre style={{ margin: 0, padding: 12, background: '#0a0a0a', borderRadius: 8, fontSize: 12, overflow: 'auto' }}>
{`// Subscribe
{ "op": "subscribe", "channel": "prices", "market": "fl-hurricane-2025" }
{ "op": "subscribe", "channel": "orderbook", "market": "fl-hurricane-2025" }
{ "op": "subscribe", "channel": "events" }

// Price update
{ "channel": "prices", "data": { "capacity": 0.901, "protection": 0.099 } }

// Event alert
{ "channel": "events", "data": { "type": "storm_update", "name": "Milton", "cat": 4 } }`}
              </pre>
            </div>
          </div>

          {/* SDK Links */}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <a href="#" style={{
              padding: '10px 16px',
              borderRadius: 8,
              background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.1)',
              color: 'white',
              textDecoration: 'none',
              fontSize: 13,
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: 8
            }}>
              <span style={{ fontSize: 16 }}>📦</span> TypeScript SDK
            </a>
            <a href="#" style={{
              padding: '10px 16px',
              borderRadius: 8,
              background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.1)',
              color: 'white',
              textDecoration: 'none',
              fontSize: 13,
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: 8
            }}>
              <span style={{ fontSize: 16 }}>🐍</span> Python SDK
            </a>
            <a href="#" style={{
              padding: '10px 16px',
              borderRadius: 8,
              background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.1)',
              color: 'white',
              textDecoration: 'none',
              fontSize: 13,
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: 8
            }}>
              <span style={{ fontSize: 16 }}>⚡</span> Solidity Interfaces
            </a>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#0a0a0a', color: 'white', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      
      {/* Header */}
      <header style={{ borderBottom: '1px solid rgba(255,255,255,0.06)', padding: '0 24px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', height: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 32, height: 32, borderRadius: 8, background: 'linear-gradient(135deg, #4ade80, #22c55e)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 14, color: 'black' }}>Re</div>
              <span style={{ fontWeight: 600, opacity: 0.9 }}>Protocol</span>
            </div>
            <nav style={{ display: 'flex', gap: 4 }}>
              <button style={{ padding: '6px 12px', borderRadius: 8, background: 'rgba(255,255,255,0.06)', border: 'none', color: 'white', fontSize: 14, cursor: 'pointer' }}>Markets</button>
              <button style={{ padding: '6px 12px', borderRadius: 8, background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.5)', fontSize: 14, cursor: 'pointer' }}>Portfolio</button>
              <button 
                onClick={() => setShowApi(true)}
                style={{ padding: '6px 12px', borderRadius: 8, background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.5)', fontSize: 14, cursor: 'pointer' }}
              >
                API
              </button>
              <button style={{ padding: '6px 12px', borderRadius: 8, background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.5)', fontSize: 14, cursor: 'pointer' }}>Docs</button>
            </nav>
          </div>
          {connected ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 14, color: 'rgba(255,255,255,0.6)' }}>{fmt(balance)}</span>
              <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'linear-gradient(135deg, rgba(74,222,128,0.3), rgba(74,222,128,0.1))', border: '1px solid rgba(74,222,128,0.2)' }} />
            </div>
          ) : (
            <button onClick={() => setConnected(true)} style={{ padding: '8px 16px', borderRadius: 8, background: '#4ade80', border: 'none', color: 'black', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
              Launch App
            </button>
          )}
        </div>
      </header>

      {/* Main */}
      <main style={{ maxWidth: 1200, margin: '0 auto', padding: '48px 24px' }}>
        
        {/* Hero */}
        <section style={{ marginBottom: 48 }}>
          <h1 style={{ fontSize: 48, fontWeight: 600, margin: '0 0 16px 0', letterSpacing: '-0.02em' }}>Catastrophe Markets</h1>
          <p style={{ fontSize: 18, color: 'rgba(255,255,255,0.5)', margin: 0, maxWidth: 560 }}>
            Earn yield by providing capacity for parametric catastrophe cover. Fully collateralized. Transparent triggers.
          </p>
        </section>

        {/* Market Tabs */}
        <section style={{ marginBottom: 32 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {markets.map((m, i) => (
              <button
                key={m.id}
                onClick={() => { setMarketIdx(i); setFlowType(null); setAmount(''); }}
                style={{
                  padding: '10px 16px',
                  borderRadius: 8,
                  border: marketIdx === i ? '1px solid rgba(255,255,255,0.1)' : '1px solid transparent',
                  background: marketIdx === i ? 'rgba(255,255,255,0.08)' : 'transparent',
                  color: marketIdx === i ? 'white' : 'rgba(255,255,255,0.5)',
                  fontSize: 14,
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8
                }}
              >
                {m.name}
                {m.status === 'active' && <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#4ade80' }} />}
                {m.status === 'soon' && <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)' }}>Soon</span>}
              </button>
            ))}
          </div>
        </section>

        {/* Content Grid */}
        <section style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 32 }}>
          
          {/* Left Column */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            
            {/* Market Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                  <h2 style={{ fontSize: 24, fontWeight: 600, margin: 0 }}>{market.name}</h2>
                  <span style={{
                    padding: '2px 8px',
                    borderRadius: 12,
                    fontSize: 12,
                    fontWeight: 500,
                    background: market.status === 'active' ? 'rgba(74,222,128,0.1)' : 'rgba(255,255,255,0.05)',
                    color: market.status === 'active' ? '#4ade80' : 'rgba(255,255,255,0.4)',
                    border: market.status === 'active' ? '1px solid rgba(74,222,128,0.2)' : '1px solid rgba(255,255,255,0.1)'
                  }}>
                    {market.status === 'active' ? 'Active' : 'Coming Soon'}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: 14, color: 'rgba(255,255,255,0.5)' }}>{market.season}</p>
              </div>
              {market.status === 'active' && market.days && (
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 24, fontWeight: 600 }}>{market.days}</div>
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)' }}>days left</div>
                </div>
              )}
            </div>

            {/* Price Chart */}
            {market.status === 'active' && (
              <div style={{ padding: 20, borderRadius: 12, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <div>
                    <p style={{ margin: '0 0 4px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'rgba(255,255,255,0.4)' }}>Price History</p>
                    <p style={{ margin: 0, fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>30-day dual-axis chart</p>
                  </div>
                  <div style={{ display: 'flex', gap: 16, fontSize: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div style={{ width: 12, height: 2, background: '#4ade80', borderRadius: 1 }} />
                      <span style={{ color: 'rgba(255,255,255,0.5)' }}>Capacity</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div style={{ width: 12, height: 2, background: '#f59e0b', borderRadius: 1 }} />
                      <span style={{ color: 'rgba(255,255,255,0.5)' }}>Protection</span>
                    </div>
                  </div>
                </div>
                <PriceChart data={priceHistory} height={180} />
              </div>
            )}

            {/* Storm Alert */}
            {storm.name && market.status === 'active' && !settled && (
              <div style={{
                padding: 16,
                borderRadius: 12,
                background: triggerMet ? 'rgba(245,158,11,0.1)' : 'rgba(255,255,255,0.02)',
                border: triggerMet ? '1px solid rgba(245,158,11,0.3)' : '1px solid rgba(255,255,255,0.06)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 8, height: 8, borderRadius: '50%', background: triggerMet ? '#f59e0b' : 'rgba(255,255,255,0.4)' }} />
                  <span style={{ fontWeight: 500 }}>{storm.name}</span>
                  {storm.cat > 0 && <span style={{ color: 'rgba(255,255,255,0.5)' }}>· Cat {storm.cat}</span>}
                  {storm.landed && <span style={{ color: '#f59e0b' }}>· FL landfall</span>}
                  {storm.pcs && <span style={{ color: 'rgba(255,255,255,0.5)' }}>· ${storm.pcs}B PCS</span>}
                </div>
                {triggerMet && <p style={{ margin: '8px 0 0', fontSize: 14, color: '#f59e0b' }}>Trigger conditions met.</p>}
              </div>
            )}

            {/* Settlement Banner */}
            {settled && (
              <div style={{
                padding: 24,
                borderRadius: 12,
                background: winner === 'capacity' ? 'rgba(74,222,128,0.1)' : 'rgba(245,158,11,0.1)',
                border: winner === 'capacity' ? '1px solid rgba(74,222,128,0.2)' : '1px solid rgba(245,158,11,0.2)'
              }}>
                <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 600 }}>
                  {winner === 'capacity' ? 'Season Concluded' : 'Trigger Event Confirmed'}
                </h3>
                <p style={{ margin: 0, fontSize: 14, color: 'rgba(255,255,255,0.6)' }}>
                  {winner === 'capacity' ? 'Capacity positions redeem at $1.00.' : 'Protection positions redeem at $1.00.'}
                </p>
              </div>
            )}

            {/* Two Options - Show when no flow active */}
            {!flowType && market.status === 'active' && !settled && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                
                {/* Capacity Card */}
                <div
                  onClick={() => connected && setFlowType('capacity')}
                  style={{
                    padding: 24,
                    borderRadius: 12,
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    cursor: connected ? 'pointer' : 'default',
                    opacity: connected ? 1 : 0.6,
                    transition: 'all 0.2s'
                  }}
                >
                  <p style={{ margin: '0 0 12px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'rgba(255,255,255,0.4)' }}>Provide Capacity</p>
                  <p style={{ margin: '0 0 4px', fontSize: 36, fontWeight: 600, color: '#4ade80' }}>
                    {market.apy}%<span style={{ fontSize: 16, fontWeight: 400, color: 'rgba(255,255,255,0.4)', marginLeft: 4 }}>APY</span>
                  </p>
                  <p style={{ margin: '0 0 16px', fontSize: 14, color: 'rgba(255,255,255,0.5)' }}>{capReturn.toFixed(1)}% season return</p>
                  <p style={{ margin: 0, fontSize: 14, color: 'rgba(255,255,255,0.4)', lineHeight: 1.5 }}>
                    Deposit ${market.capPrice.toFixed(2)} per $1 coverage. Redeem at $1.00 if no qualifying event.
                  </p>
                  {connected && (
                    <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 14, color: 'rgba(255,255,255,0.6)' }}>Enter position</span>
                      <span style={{ color: 'rgba(255,255,255,0.4)' }}>→</span>
                    </div>
                  )}
                </div>

                {/* Protection Card */}
                <div
                  onClick={() => connected && setFlowType('protection')}
                  style={{
                    padding: 24,
                    borderRadius: 12,
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    cursor: connected ? 'pointer' : 'default',
                    opacity: connected ? 1 : 0.6,
                    transition: 'all 0.2s'
                  }}
                >
                  <p style={{ margin: '0 0 12px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'rgba(255,255,255,0.4)' }}>Get Protection</p>
                  <p style={{ margin: '0 0 4px', fontSize: 36, fontWeight: 600, color: '#f59e0b' }}>
                    {protMultiple}×<span style={{ fontSize: 16, fontWeight: 400, color: 'rgba(255,255,255,0.4)', marginLeft: 4 }}>payout</span>
                  </p>
                  <p style={{ margin: '0 0 16px', fontSize: 14, color: 'rgba(255,255,255,0.5)' }}>{(market.protPrice * 100).toFixed(0)}% premium</p>
                  <p style={{ margin: 0, fontSize: 14, color: 'rgba(255,255,255,0.4)', lineHeight: 1.5 }}>
                    Pay ${market.protPrice.toFixed(2)} per $1 protection. Redeem at $1.00 if trigger met.
                  </p>
                  {connected && (
                    <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 14, color: 'rgba(255,255,255,0.6)' }}>Enter position</span>
                      <span style={{ color: 'rgba(255,255,255,0.4)' }}>→</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Position Entry Flow */}
            {flowType && market.status === 'active' && !settled && (
              <div style={{ padding: 24, borderRadius: 12, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
                  <div>
                    <p style={{ margin: '0 0 4px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'rgba(255,255,255,0.4)' }}>
                      {flowType === 'capacity' ? 'Provide Capacity' : 'Get Protection'}
                    </p>
                    <p style={{ margin: 0, fontSize: 18, fontWeight: 500 }}>
                      {flowType === 'capacity' ? `${market.apy}% APY` : `${protMultiple}× payout`}
                    </p>
                  </div>
                  <button onClick={() => { setFlowType(null); setAmount(''); }} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', fontSize: 14, cursor: 'pointer' }}>
                    Cancel
                  </button>
                </div>

                <div style={{ marginBottom: 24 }}>
                  <label style={{ display: 'block', fontSize: 14, color: 'rgba(255,255,255,0.5)', marginBottom: 8 }}>
                    {flowType === 'capacity' ? 'Coverage to provide' : 'Protection amount'}
                  </label>
                  <div style={{ display: 'flex', gap: 12 }}>
                    <div style={{ flex: 1, position: 'relative' }}>
                      <span style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: 'rgba(255,255,255,0.3)', fontSize: 20 }}>$</span>
                      <input
                        type="number"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="0"
                        style={{
                          width: '100%',
                          padding: '12px 16px 12px 36px',
                          borderRadius: 8,
                          border: '1px solid rgba(255,255,255,0.08)',
                          background: 'rgba(255,255,255,0.04)',
                          color: 'white',
                          fontSize: 24,
                          fontWeight: 500,
                          outline: 'none',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>
                    <button
                      onClick={() => setAmount(Math.floor(balance / price).toString())}
                      style={{ padding: '12px 16px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.04)', color: 'white', fontSize: 14, fontWeight: 500, cursor: 'pointer' }}
                    >
                      Max
                    </button>
                  </div>
                  <p style={{ margin: '8px 0 0', fontSize: 12, color: 'rgba(255,255,255,0.3)' }}>Balance: {fmt(balance)}</p>
                </div>

                {numAmount > 0 && (
                  <div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, padding: '16px 0', borderTop: '1px solid rgba(255,255,255,0.06)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                      <div>
                        <p style={{ margin: '0 0 4px', fontSize: 12, color: 'rgba(255,255,255,0.4)' }}>{flowType === 'capacity' ? 'You deposit' : 'Premium'}</p>
                        <p style={{ margin: 0, fontSize: 20, fontWeight: 500 }}>{fmt(cost)}</p>
                      </div>
                      <div>
                        <p style={{ margin: '0 0 4px', fontSize: 12, color: 'rgba(255,255,255,0.4)' }}>{flowType === 'capacity' ? 'Coverage' : 'Protection'}</p>
                        <p style={{ margin: 0, fontSize: 20, fontWeight: 500 }}>{fmt(numAmount)}</p>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, padding: '16px 0' }}>
                      <div>
                        <p style={{ margin: '0 0 4px', fontSize: 14, color: 'rgba(255,255,255,0.4)' }}>{flowType === 'capacity' ? 'If no event' : 'If event occurs'}</p>
                        <p style={{ margin: 0, fontSize: 14, fontWeight: 500, color: flowType === 'capacity' ? '#4ade80' : '#f59e0b' }}>+{fmt(profit)} profit</p>
                      </div>
                      <div>
                        <p style={{ margin: '0 0 4px', fontSize: 14, color: 'rgba(255,255,255,0.4)' }}>{flowType === 'capacity' ? 'If event occurs' : 'If no event'}</p>
                        <p style={{ margin: 0, fontSize: 14, color: 'rgba(255,255,255,0.5)' }}>-{fmt(cost)}</p>
                      </div>
                    </div>

                    <button
                      onClick={handleConfirm}
                      disabled={!canAfford}
                      style={{
                        width: '100%',
                        padding: 12,
                        borderRadius: 8,
                        border: 'none',
                        background: canAfford ? (flowType === 'capacity' ? '#4ade80' : '#f59e0b') : 'rgba(255,255,255,0.1)',
                        color: canAfford ? 'black' : 'rgba(255,255,255,0.3)',
                        fontSize: 14,
                        fontWeight: 600,
                        cursor: canAfford ? 'pointer' : 'not-allowed'
                      }}
                    >
                      {canAfford ? 'Confirm Position' : 'Insufficient Balance'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Coming Soon */}
            {market.status === 'soon' && (
              <div style={{ padding: 32, borderRadius: 12, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', textAlign: 'center' }}>
                <p style={{ margin: '0 0 8px', color: 'rgba(255,255,255,0.4)' }}>This market is not yet active</p>
                <p style={{ margin: 0, fontSize: 14, color: 'rgba(255,255,255,0.3)' }}>Expected: {market.season}</p>
              </div>
            )}

            {/* Trigger */}
            {market.status === 'active' && (
              <div style={{ padding: 20, borderRadius: 12, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <p style={{ margin: '0 0 8px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'rgba(255,255,255,0.4)' }}>Trigger Condition</p>
                <p style={{ margin: 0, color: 'rgba(255,255,255,0.7)' }}>{market.trigger}</p>
              </div>
            )}
          </div>

          {/* Right Column - Sidebar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            
            {/* P&L Position Widgets */}
            {connected && (capPosition || protPosition) && (
              <div>
                <p style={{ margin: '0 0 12px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'rgba(255,255,255,0.4)' }}>Open Positions</p>
                {capPosition && <PositionWidget position={capPosition} side="capacity" />}
                {protPosition && <PositionWidget position={protPosition} side="protection" />}
              </div>
            )}

            {/* Market Stats */}
            <div style={{ padding: 20, borderRadius: 12, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
              <p style={{ margin: '0 0 16px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'rgba(255,255,255,0.4)' }}>Market Details</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                  <span style={{ color: 'rgba(255,255,255,0.5)' }}>Total Capacity</span>
                  <span style={{ fontWeight: 500 }}>{fmt(market.capacity)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                  <span style={{ color: 'rgba(255,255,255,0.5)' }}>Capacity Price</span>
                  <span style={{ fontWeight: 500 }}>${market.capPrice.toFixed(2)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                  <span style={{ color: 'rgba(255,255,255,0.5)' }}>Protection Price</span>
                  <span style={{ fontWeight: 500 }}>${market.protPrice.toFixed(2)}</span>
                </div>
                <div style={{ height: 1, background: 'rgba(255,255,255,0.06)', margin: '4px 0' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                  <span style={{ color: 'rgba(255,255,255,0.5)' }}>Oracle</span>
                  <span style={{ color: 'rgba(255,255,255,0.7)' }}>Chainlink + UMA</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                  <span style={{ color: 'rgba(255,255,255,0.5)' }}>Chain</span>
                  <span style={{ color: 'rgba(255,255,255,0.7)' }}>Base L2</span>
                </div>
              </div>
            </div>

            {/* Order Book Summary */}
            {market.status === 'active' && (
              <div style={{ padding: 20, borderRadius: 12, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <p style={{ margin: '0 0 16px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'rgba(255,255,255,0.4)' }}>Order Book Depth</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                      <span style={{ color: '#4ade80' }}>Capacity</span>
                      <span style={{ color: 'rgba(255,255,255,0.5)' }}>{fmt(orderBook.capBids)} / {fmt(orderBook.capAsks)}</span>
                    </div>
                    <div style={{ display: 'flex', height: 4, borderRadius: 2, overflow: 'hidden', background: 'rgba(255,255,255,0.1)' }}>
                      <div style={{ width: `${(orderBook.capBids / (orderBook.capBids + orderBook.capAsks)) * 100}%`, background: '#4ade80' }} />
                    </div>
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                      <span style={{ color: '#f59e0b' }}>Protection</span>
                      <span style={{ color: 'rgba(255,255,255,0.5)' }}>{fmt(orderBook.protBids)} / {fmt(orderBook.protAsks)}</span>
                    </div>
                    <div style={{ display: 'flex', height: 4, borderRadius: 2, overflow: 'hidden', background: 'rgba(255,255,255,0.1)' }}>
                      <div style={{ width: `${(orderBook.protBids / (orderBook.protBids + orderBook.protAsks)) * 100}%`, background: '#f59e0b' }} />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Connect */}
            {!connected && (
              <div style={{ padding: 20, borderRadius: 12, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', textAlign: 'center' }}>
                <p style={{ margin: '0 0 16px', fontSize: 14, color: 'rgba(255,255,255,0.4)' }}>Connect wallet to participate</p>
                <button onClick={() => setConnected(true)} style={{ width: '100%', padding: 10, borderRadius: 8, border: 'none', background: '#4ade80', color: 'black', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
                  Connect Wallet
                </button>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer style={{ borderTop: '1px solid rgba(255,255,255,0.06)', marginTop: 64 }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', padding: '24px', display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'rgba(255,255,255,0.3)' }}>
          <span>© 2025 Re Protocol</span>
          <div style={{ display: 'flex', gap: 24 }}>
            <button onClick={() => setShowApi(true)} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.3)', fontSize: 12, cursor: 'pointer' }}>API Docs</button>
            <span>Demo Environment</span>
          </div>
        </div>
      </footer>

      {/* API Modal */}
      {showApi && <ApiModal />}

      {/* Demo Controls */}
      {showDemo && (
        <div style={{ position: 'fixed', bottom: 16, right: 16, width: 288, padding: 16, borderRadius: 12, background: '#111', border: '1px solid rgba(255,255,255,0.1)', zIndex: 50 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <span style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'rgba(255,255,255,0.4)' }}>Demo Controls</span>
            <button onClick={() => setShowDemo(false)} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', cursor: 'pointer' }}>✕</button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
            <input
              type="text"
              placeholder="Storm name"
              value={storm.name}
              onChange={(e) => setStorm({ ...storm, name: e.target.value })}
              style={{ padding: 8, borderRadius: 6, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white', fontSize: 14 }}
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <select
                value={storm.cat}
                onChange={(e) => setStorm({ ...storm, cat: parseInt(e.target.value) })}
                style={{ padding: 8, borderRadius: 6, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white', fontSize: 14 }}
              >
                {[0,1,2,3,4,5].map(n => <option key={n} value={n}>Cat {n || '–'}</option>)}
              </select>
              <button
                onClick={() => setStorm({ ...storm, landed: !storm.landed })}
                style={{
                  padding: 8,
                  borderRadius: 6,
                  border: storm.landed ? '1px solid #f59e0b' : '1px solid rgba(255,255,255,0.1)',
                  background: 'transparent',
                  color: storm.landed ? '#f59e0b' : 'rgba(255,255,255,0.4)',
                  fontSize: 12,
                  cursor: 'pointer'
                }}
              >
                FL Land
              </button>
              <input
                type="number"
                placeholder="PCS $B"
                value={storm.pcs}
                onChange={(e) => setStorm({ ...storm, pcs: e.target.value })}
                style={{ padding: 8, borderRadius: 6, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'white', fontSize: 14 }}
              />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={handleSettle}
              disabled={settled}
              style={{
                flex: 1,
                padding: 8,
                borderRadius: 6,
                border: '1px solid rgba(255,255,255,0.1)',
                background: 'transparent',
                color: settled ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.6)',
                fontSize: 12,
                cursor: settled ? 'not-allowed' : 'pointer'
              }}
            >
              Settle
            </button>
            <button
              onClick={handleReset}
              style={{ flex: 1, padding: 8, borderRadius: 6, border: '1px solid rgba(255,255,255,0.1)', background: 'transparent', color: 'rgba(255,255,255,0.6)', fontSize: 12, cursor: 'pointer' }}
            >
              Reset
            </button>
          </div>
        </div>
      )}

      {/* Demo Toggle */}
      {!showDemo && (
        <button
          onClick={() => setShowDemo(true)}
          style={{ position: 'fixed', bottom: 16, right: 16, padding: '6px 12px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.05)', color: 'rgba(255,255,255,0.4)', fontSize: 12, cursor: 'pointer', zIndex: 40 }}
        >
          Demo ↗
        </button>
      )}
    </div>
  );
}
