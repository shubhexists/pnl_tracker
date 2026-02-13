## Run locally

```bash
pnpm install
pnpm dev
```

## API Interface

- Place a BUY trade

```bash
curl -s -X POST http://localhost:3000/trades \
  -H "Content-Type: application/json" \
  -d '{"symbol":"BTC","side":"buy","price":40000,"quantity":1}'
```

- Check Portfolio

```bash
curl -s http://localhost:3000/portfolio
```

- Sell Trade

```bash
curl -s -X POST http://localhost:3000/trades \
  -H "Content-Type: application/json" \
  -d '{"symbol":"BTC","side":"sell","price":43000,"quantity":1}'
```

- PnL

```bash
curl -s http://localhost:3000/pnl
```

### ERROR CASES

- Invalid Input

```bash
curl -s -X POST http://localhost:3000/trades \
  -H "Content-Type: application/json" \
  -d '{"symbol":"","side":"hold","price":-1,"quantity":0}'
```

- Sell more than held

```bash
curl -s -X POST http://localhost:3000/trades \
  -H "Content-Type: application/json" \
  -d '{"symbol":"BTC","side":"sell","price":45000,"quantity":5}'
```

## Points to be considered

- This assumes just a single trader and prices are hardcoded in a hashmap
- Authentication would be a necessity for production ready use case
- Average Cost for PnL calculation
- No database as of now, so all trades will be lost when server restarts
