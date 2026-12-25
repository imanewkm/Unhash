<img src="web/public/mark.svg" width="64" alt="">

# Unhash

**The blockchain, in plain words.**

Most blockchain explorers show walls of codes. Unhash reads a test network and tells you what happened: who sent what to whom, which contract was used, what failed, and whether it can still be undone. The exact technical details are one click away.

![The Unhash home page: the latest payment drawn between two accounts, the latest blocks, and the latest transactions written as sentences](docs/home.png)

- **Every transaction is a sentence**, in English or French.
- **Every account has a nickname**, such as "Joyful Toucan", made from its address. It is only a help for the eye: two accounts can share one, so the full address is always one click away.
- **Colours say what happened** in each block: payment, contract used, contract created, or failed.
- **Search** by block number, block hash, transaction or address.
- **Contract events are translated** when the contract's description (ABI) is known.
- **New blocks appear by themselves**, and the site says so when its data is a sample, late, or no longer updating.

It works with EVM test networks such as Anvil. It only reads: it never holds keys or sends transactions.

## Try it

You need Docker and Node.js 22.12 or newer (even-numbered versions). On Windows, run these in Git Bash.

```bash
npm ci
cp .env.example .env
docker compose up -d chain postgres
npm run db:migrate
```

Then choose **one** source of data. They are two different chains, so they can't be mixed.

**A. Sample data**, to look around straight away:

```bash
npm run db:fixtures
```

**B. A real local test chain:**

```bash
npm run db:reset                          # only if you loaded the sample data
npm run deploy -w @unhash/contracts   # puts the demo contract on the chain
npm run seed -w @unhash/contracts     # creates some activity
npm run indexer:start                     # keep it running
```

`db:reset` **erases everything** in the database.

Last, in two more terminals:

```bash
npm run api:dev    # the API, on http://localhost:4000
npm run web:dev    # the website, on http://localhost:5173
```

## How it works

```mermaid
flowchart LR
  chain[Test chain] --> indexer[Indexer] --> db[(PostgreSQL)] --> api[API] --> web[Website]
```

| Folder | What it does |
|---|---|
| `indexer` | Copies blocks, transactions and events from the chain into PostgreSQL. If the chain rewrites its latest blocks, it finds the last common block and corrects the database. |
| `api` | Answers the website's questions (Fastify) and announces new blocks over a WebSocket. |
| `web` | The website (React, Vite, Tailwind CSS). |
| `shared` | The types and checks that the others have in common. |
| `contracts` | A small demo contract (Solidity, Hardhat), to have something to look at. |
| `db` | The database's tables and the sample data. |
| `e2e` | Tests that use the website in a real browser (Playwright). |

Amounts stay whole numbers from the chain to the screen, so nothing is lost to rounding. Sentences show a rounded amount; the exact one is on the transaction's page.

## Tests

```bash
npm run typecheck
npm test
```

The API and browser tests need PostgreSQL. They use their own database (`TEST_DATABASE_URL`, whose name must end in `_test`) and wipe it at each run. The browser tests also need `npx playwright install chromium` once.

On GitHub, the same checks run only when started by hand.

## Limits

- It is made for local test networks, not for the size of Ethereum's main network.
- "Settled" means 12 blocks deep by default (`CONFIRMATIONS`). It is a convention, not a guarantee.
- An address is shown as a contract only when its description is registered.

---

Started as a university team project.
