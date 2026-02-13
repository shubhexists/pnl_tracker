import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import app, { resetState } from "../app";

beforeEach(() => {
  resetState();
});

const buy = (symbol: string, price: number, quantity: number) =>
  request(app).post("/trades").send({ symbol, side: "buy", price, quantity });

const sell = (symbol: string, price: number, quantity: number) =>
  request(app).post("/trades").send({ symbol, side: "sell", price, quantity });

// POST /trades validation
describe("POST /trades — validation", () => {
  it("rejects empty body", async () => {
    const res = await request(app).post("/trades").send({});
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveLength(4);
  });

  it("rejects invalid side", async () => {
    const res = await request(app)
      .post("/trades")
      .send({ symbol: "BTC", side: "hold", price: 100, quantity: 1 });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatch(/side/);
  });

  it("rejects negative price", async () => {
    const res = await request(app)
      .post("/trades")
      .send({ symbol: "BTC", side: "buy", price: -5, quantity: 1 });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatch(/price/);
  });

  it("rejects zero quantity", async () => {
    const res = await request(app)
      .post("/trades")
      .send({ symbol: "BTC", side: "buy", price: 100, quantity: 0 });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatch(/quantity/);
  });

  it("rejects non-string symbol", async () => {
    const res = await request(app)
      .post("/trades")
      .send({ symbol: 123, side: "buy", price: 100, quantity: 1 });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatch(/symbol/);
  });
});

// POST /trades success
describe("POST /trades — success", () => {
  it("creates a buy trade and returns 201", async () => {
    const res = await buy("BTC", 40000, 1);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      symbol: "BTC",
      side: "buy",
      price: 40000,
      quantity: 1,
    });
    expect(res.body.id).toBeDefined();
    expect(res.body.timestamp).toBeDefined();
  });

  it("uppercases the symbol", async () => {
    const res = await buy("btc", 40000, 1);
    expect(res.body.symbol).toBe("BTC");
  });

  it("uses provided timestamp", async () => {
    const ts = "2024-01-15T10:30:00Z";
    const res = await request(app).post("/trades").send({
      symbol: "ETH",
      side: "buy",
      price: 2000,
      quantity: 1,
      timestamp: ts,
    });
    expect(res.body.timestamp).toBe(ts);
  });
});

// GET /trades
describe("GET /trades", () => {
  it("returns empty array initially", async () => {
    const res = await request(app).get("/trades");
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("returns all recorded trades", async () => {
    await buy("BTC", 40000, 1);
    await buy("ETH", 2000, 5);
    const res = await request(app).get("/trades");
    expect(res.body).toHaveLength(2);
  });
});

// GET /portfolio
describe("GET /portfolio", () => {
  it("returns empty array when no trades", async () => {
    const res = await request(app).get("/portfolio");
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("shows position after a single buy", async () => {
    await buy("BTC", 40000, 1);
    const res = await request(app).get("/portfolio");
    expect(res.body).toEqual([
      {
        symbol: "BTC",
        quantity: 1,
        averageEntryPrice: 40000,
        currentPrice: 40000,
        currentValue: 40000,
      },
    ]);
  });

  it("calculates weighted average entry price across buys", async () => {
    await buy("BTC", 40000, 1);
    await buy("BTC", 42000, 1);
    const res = await request(app).get("/portfolio");
    expect(res.body[0].quantity).toBe(2);
    expect(res.body[0].averageEntryPrice).toBe(41000);
    expect(res.body[0].currentValue).toBe(80000);
  });

  it("reduces quantity after a sell", async () => {
    await buy("BTC", 40000, 2);
    await sell("BTC", 43000, 1);
    const res = await request(app).get("/portfolio");
    expect(res.body[0].quantity).toBe(1);
    expect(res.body[0].averageEntryPrice).toBe(40000);
  });

  it("removes symbol from portfolio when fully sold", async () => {
    await buy("BTC", 40000, 1);
    await sell("BTC", 43000, 1);
    const res = await request(app).get("/portfolio");
    expect(res.body).toEqual([]);
  });

  it("shows multiple symbols", async () => {
    await buy("BTC", 40000, 1);
    await buy("ETH", 2000, 5);
    await buy("SOL", 120, 10);
    const res = await request(app).get("/portfolio");
    expect(res.body).toHaveLength(3);
    const symbols = res.body.map((e: any) => e.symbol);
    expect(symbols).toContain("BTC");
    expect(symbols).toContain("ETH");
    expect(symbols).toContain("SOL");
  });
});

// Sell errors
describe("POST /trades — sell errors", () => {
  it("rejects selling more than held", async () => {
    await buy("BTC", 40000, 1);
    const res = await sell("BTC", 43000, 5);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Cannot sell 5 BTC/);
  });

  it("rejects selling with no position", async () => {
    const res = await sell("BTC", 43000, 1);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Cannot sell/);
  });
});

// GET /pnl
describe("GET /pnl", () => {
  it("returns empty when no trades", async () => {
    const res = await request(app).get("/pnl");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      entries: [],
      totalRealizedPnl: 0,
      totalUnrealizedPnl: 0,
      totalPnl: 0,
    });
  });

  it("shows only unrealized PnL for open position", async () => {
    // Buy 1 BTC @ 38000, market price is 40000
    await buy("BTC", 38000, 1);
    const res = await request(app).get("/pnl");
    const btc = res.body.entries[0];
    expect(btc.realizedPnl).toBe(0);
    expect(btc.unrealizedPnl).toBe(2000); // (40000 - 38000) * 1
    expect(btc.totalPnl).toBe(2000);
  });

  it("calculates realized PnL on sell", async () => {
    await buy("BTC", 40000, 2);
    await sell("BTC", 43000, 1);
    const res = await request(app).get("/pnl");
    const btc = res.body.entries[0];
    // realized: (43000 - 40000) * 1 = 3000
    expect(btc.realizedPnl).toBe(3000);
    // unrealized: (40000 - 40000) * 1 = 0
    expect(btc.unrealizedPnl).toBe(0);
    expect(btc.position.quantity).toBe(1);
    expect(btc.position.averageEntryPrice).toBe(40000);
  });

  it("calculates realized PnL with weighted avg entry", async () => {
    await buy("BTC", 40000, 1);
    await buy("BTC", 42000, 1);
    // avg = 41000
    await sell("BTC", 43000, 1);
    const res = await request(app).get("/pnl");
    const btc = res.body.entries[0];
    // realized: (43000 - 41000) * 1 = 2000
    expect(btc.realizedPnl).toBe(2000);
    // unrealized: (40000 - 41000) * 1 = -1000
    expect(btc.unrealizedPnl).toBe(-1000);
    expect(btc.totalPnl).toBe(1000);
  });

  it("accumulates realized PnL across multiple sells", async () => {
    await buy("ETH", 1800, 5);
    await sell("ETH", 2200, 3); // realized: (2200-1800)*3 = 1200
    await sell("ETH", 1900, 2); // realized: (1900-1800)*2 = 200
    const res = await request(app).get("/pnl");
    const eth = res.body.entries[0];
    expect(eth.realizedPnl).toBe(1400);
    expect(eth.unrealizedPnl).toBe(0);
    expect(eth.position.quantity).toBe(0);
  });

  it("computes totals across multiple symbols", async () => {
    await buy("BTC", 40000, 1);
    await buy("ETH", 1800, 5);
    await sell("BTC", 43000, 1); // realized +3000, unrealized 0
    // ETH unrealized: (2000-1800)*5 = +1000

    const res = await request(app).get("/pnl");
    expect(res.body.totalRealizedPnl).toBe(3000);
    expect(res.body.totalUnrealizedPnl).toBe(1000);
    expect(res.body.totalPnl).toBe(4000);
    expect(res.body.entries).toHaveLength(2);
  });

  it("shows negative unrealized PnL when market drops", async () => {
    // Buy BTC at 45000, market is 40000
    await buy("BTC", 45000, 2);
    const res = await request(app).get("/pnl");
    const btc = res.body.entries[0];
    // unrealized: (40000 - 45000) * 2 = -10000
    expect(btc.unrealizedPnl).toBe(-10000);
    expect(btc.totalPnl).toBe(-10000);
  });

  it("shows negative realized PnL when sold at a loss", async () => {
    await buy("BTC", 45000, 1);
    await sell("BTC", 40000, 1); // realized: (40000-45000)*1 = -5000
    const res = await request(app).get("/pnl");
    const btc = res.body.entries[0];
    expect(btc.realizedPnl).toBe(-5000);
    expect(btc.unrealizedPnl).toBe(0);
  });
});

describe("full walkthrough", () => {
  it("matches the README example scenario", async () => {
    // 1. Buy 1 BTC @ 40,000
    await buy("BTC", 40000, 1);
    let portfolio = (await request(app).get("/portfolio")).body;
    expect(portfolio).toHaveLength(1);
    expect(portfolio[0].quantity).toBe(1);
    expect(portfolio[0].averageEntryPrice).toBe(40000);

    // 2. Buy 1 BTC @ 42,000
    await buy("BTC", 42000, 1);
    portfolio = (await request(app).get("/portfolio")).body;
    expect(portfolio[0].quantity).toBe(2);
    expect(portfolio[0].averageEntryPrice).toBe(41000);
    expect(portfolio[0].currentValue).toBe(80000);

    // 3. Sell 1 BTC @ 43,000
    await sell("BTC", 43000, 1);
    portfolio = (await request(app).get("/portfolio")).body;
    expect(portfolio[0].quantity).toBe(1);
    expect(portfolio[0].averageEntryPrice).toBe(41000);

    const pnl = (await request(app).get("/pnl")).body;
    const btc = pnl.entries[0];
    expect(btc.realizedPnl).toBe(2000);
    expect(btc.unrealizedPnl).toBe(-1000);
    expect(btc.totalPnl).toBe(1000);

    const trades = (await request(app).get("/trades")).body;
    expect(trades).toHaveLength(3);
  });
});
