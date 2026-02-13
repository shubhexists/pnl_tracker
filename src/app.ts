import express, { Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";

interface Trade {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  price: number;
  quantity: number;
  timestamp: string;
}

interface Position {
  symbol: string;
  quantity: number;
  averageEntryPrice: number;
  totalCost: number;
}

const trades: Trade[] = [];
const positions = new Map<string, Position>();
const realizedPnl = new Map<string, number>();

const latestPrices: Record<string, number> = {
  BTC: 40000,
  ETH: 2000,
  SOL: 150,
  DOGE: 0.15,
  XRP: 0.55,
};

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function updatePosition(trade: Trade): void {
  const symbol = trade.symbol.toUpperCase();
  const position = positions.get(symbol) || {
    symbol,
    quantity: 0,
    averageEntryPrice: 0,
    totalCost: 0,
  };

  if (trade.side === "buy") {
    const newTotalCost = position.totalCost + trade.price * trade.quantity;
    const newQuantity = position.quantity + trade.quantity;
    position.totalCost = newTotalCost;
    position.quantity = newQuantity;
    position.averageEntryPrice =
      newQuantity > 0 ? newTotalCost / newQuantity : 0;
  } else {
    if (trade.quantity > position.quantity) {
      throw new Error(
        `Cannot sell ${trade.quantity} ${symbol}: only holding ${position.quantity}`,
      );
    }

    const realizedFromTrade =
      (trade.price - position.averageEntryPrice) * trade.quantity;
    const currentRealized = realizedPnl.get(symbol) || 0;
    realizedPnl.set(symbol, currentRealized + realizedFromTrade);

    position.quantity -= trade.quantity;
    position.totalCost = position.averageEntryPrice * position.quantity;

    if (position.quantity === 0) {
      position.averageEntryPrice = 0;
      position.totalCost = 0;
    }
  }

  positions.set(symbol, position);
}

const app = express();
app.use(express.json());

// POST /trades — Record a new trade
app.post("/trades", (req: Request, res: Response) => {
  const { symbol, side, price, quantity, timestamp } = req.body;

  const errors: string[] = [];
  if (!symbol || typeof symbol !== "string") {
    errors.push("symbol is required and must be a string");
  }

  if (!side || !["buy", "sell"].includes(side)) {
    errors.push('side is required and must be "buy" or "sell"');
  }

  if (price == null || typeof price !== "number" || price <= 0) {
    errors.push("price is required and must be a positive number");
  }

  if (quantity == null || typeof quantity !== "number" || quantity <= 0) {
    errors.push("quantity is required and must be a positive number");
  }

  if (errors.length > 0) {
    res.status(400).json({ error: "Validation failed", details: errors });
    return;
  }

  const trade: Trade = {
    id: uuidv4(),
    symbol: symbol.toUpperCase(),
    side,
    price,
    quantity,
    timestamp: timestamp || new Date().toISOString(),
  };

  try {
    updatePosition(trade);
    trades.push(trade);
    res.status(201).json(trade);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// GET /trades — List all recorded trades
app.get("/trades", (_req: Request, res: Response) => {
  res.json([...trades]);
});

// GET /portfolio — Current holdings
app.get("/portfolio", (_req: Request, res: Response) => {
  const entries = [];

  for (const [symbol, position] of positions) {
    if (position.quantity === 0) continue;

    const currentPrice = latestPrices[symbol] ?? 0;
    entries.push({
      symbol,
      quantity: position.quantity,
      averageEntryPrice: round(position.averageEntryPrice),
      currentPrice,
      currentValue: round(currentPrice * position.quantity),
    });
  }

  res.json(entries);
});

// GET /pnl — Realized and unrealized PnL
app.get("/pnl", (_req: Request, res: Response) => {
  const symbols = new Set<string>([...positions.keys(), ...realizedPnl.keys()]);

  let totalRealized = 0;
  let totalUnrealized = 0;
  const entries = [];

  for (const symbol of symbols) {
    const position = positions.get(symbol) || {
      symbol,
      quantity: 0,
      averageEntryPrice: 0,
      totalCost: 0,
    };
    const realized = realizedPnl.get(symbol) || 0;
    const currentPrice = latestPrices[symbol] ?? 0;
    const unrealized =
      position.quantity > 0
        ? (currentPrice - position.averageEntryPrice) * position.quantity
        : 0;

    totalRealized += realized;
    totalUnrealized += unrealized;

    entries.push({
      symbol,
      realizedPnl: round(realized),
      unrealizedPnl: round(unrealized),
      totalPnl: round(realized + unrealized),
      currentPrice,
      position: {
        quantity: position.quantity,
        averageEntryPrice: round(position.averageEntryPrice),
      },
    });
  }

  res.json({
    entries,
    totalRealizedPnl: round(totalRealized),
    totalUnrealizedPnl: round(totalUnrealized),
    totalPnl: round(totalRealized + totalUnrealized),
  });
});

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

export function resetState(): void {
  trades.length = 0;
  positions.clear();
  realizedPnl.clear();
}

export default app;
