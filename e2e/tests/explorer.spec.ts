import { expect, test } from "@playwright/test";
import pg from "pg";
import { testDatabaseUrl } from "../../db/test-database.mjs";
import { expectNoErrors, trackErrors } from "../helpers.js";

const DATABASE_URL = testDatabaseUrl();

const ALICE = "0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
const BOB = "0xb0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0";
const SHOP = "0xc1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1";
const FAILED_TX = "0x9605dba576c17339809eb70ff8bd277f137702e8f461a74266a3aa55bedfb29c";
const TIP_39 = "0xbe4b1af4131bc1d3dd0a5e3319d5a1412b40de791c1e3f6b1cbd0a3384acaebb";
const BLOCK_1_HASH = "0x0d000a4255601179c7e5ed15fb25fb1409d771b6bb16e864852f5ec2c9a0b289";

test.describe("home page and search", () => {
  test("shows the chain, what just happened, and says the data is a sample", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await expect(page).toHaveTitle("Unhash");
    await expect(page.locator("h1")).toHaveText("The blockchain, in plain words");
    await expect(page.getByTestId("freshness").first()).toHaveAttribute("data-connection", "open");
    await expect(page.getByTestId("freshness").first()).toHaveText("Sample data");
    await expect(page.getByTestId("chain").locator("li")).toHaveCount(6);
    await expect(page.getByTestId("chain").locator("li").last()).toContainText("39");
    await expect(page.getByTestId("tx-list").locator("li").first()).toContainText("Block 39");
    await expect(page.getByTestId("network")).toContainText("up to block 27 is permanent");
    await expect(page.getByTestId("latest-payment")).toContainText("ETH");
    // Codes stay out of the home page.
    expect(await page.locator("body").innerText()).not.toMatch(/0x[0-9a-f]/i);
    await expectNoErrors(errors);
  });

  test("a block number opens the block", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox").fill("7");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/\/block\/7$/);
    await expect(page.locator("h1")).toHaveText("Block 7");
    await expect(page.getByTestId("tx-list").locator("li")).toHaveCount(2);
  });

  test("a transaction opens the transaction, and Back returns home", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox").fill(FAILED_TX);
    await page.getByRole("searchbox").press("Enter");
    await expect(page).toHaveURL(new RegExp(`/tx/${FAILED_TX}$`));
    await page.getByText("The codes behind it").click();
    await expect(page.getByTestId("tx-hash")).toHaveText(FAILED_TX);
    await expect(page.getByTestId("tx-hash")).toBeVisible();
    await page.goBack();
    await expect(page.locator("h1")).toHaveText("The blockchain, in plain words");
  });

  test("a block's hash opens the block", async ({ page }) => {
    await page.goto(`/search?q=${BLOCK_1_HASH}`);
    await expect(page.locator("h1")).toHaveText("Block 1");
    await expect(page.getByTestId("block-hash")).toHaveText(BLOCK_1_HASH);
  });

  test("an address opens its history", async ({ page }) => {
    await page.goto(`/search?q=${ALICE}`);
    await expect(page.getByTestId("address-value")).toHaveText(ALICE);
    await expect(page.locator("h1")).toHaveText(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    await expect(page.getByTestId("tx-list").locator("li").first()).toBeVisible();
  });

  test("something else gets a clear explanation", async ({ page }) => {
    await page.goto("/search?q=007");
    await expect(page.getByRole("alert")).toHaveAttribute("data-code", "INVALID_INPUT");
    await expect(page.getByRole("alert")).toContainText("doesn't look like a block number");
  });
});

test.describe("a transaction", () => {
  test("a failed one says so, with its exact fee and no event", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto(`/tx/${FAILED_TX}`);
    await expect(page.getByTestId("tx-sentence")).toContainText("tried to");
    await expect(page.getByTestId("tx-sentence")).toContainText("but it failed");
    await expect(page.getByTestId("flow")).toContainText("Failed");
    await expect(page.getByTestId("tx-status")).toContainText("the fee was still paid");
    await expect(page.getByTestId("tx-confirmations")).toContainText("settled: 33 blocks deep");
    // 26082 * 2410520472 wei
    await expect(page.getByTestId("tx-fee")).toHaveText("0.000062871194950704 ETH");
    await expect(page.getByTestId("event-row")).toHaveCount(0);
    await expectNoErrors(errors);
  });

  test("an unknown one says that nothing was found", async ({ page }) => {
    await page.goto(`/tx/0x${"11".repeat(32)}`);
    await expect(page.getByRole("alert")).toHaveAttribute("data-code", "NOT_FOUND");
  });

  test("a new contract is told as such", async ({ page }) => {
    await page.goto("/block/1");
    await expect(page.getByTestId("tx-list").locator("li").first()).toContainText("created Item shop");
  });
});

test.describe("events", () => {
  test("a contract's events can be limited to some blocks", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/contracts");
    await expect(page.getByTestId("contract-list").locator("li")).toHaveCount(2);
    await page.getByRole("link", { name: "Item shop" }).click();
    await expect(page).toHaveURL(new RegExp(`/contracts/${SHOP}$`));
    await expect(page.locator("h1")).toHaveText("Item shop");
    await expect(page.getByTestId("event-row").first()).toBeVisible();

    await page.fill('input[name="fromBlock"]', "10");
    await page.fill('input[name="toBlock"]', "20");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page.getByTestId("event-row")).toHaveCount(9);
    const blocks = await page.getByTestId("event-row").evaluateAll((rows) => rows.map((row) => Number(row.getAttribute("data-block"))));
    expect(blocks.every((n) => n >= 10 && n <= 20)).toBe(true);
    await expectNoErrors(errors);
  });

  test("a new block appears without reloading", async ({ page }) => {
    const errors = trackErrors(page);
    const client = new pg.Client({ connectionString: DATABASE_URL });
    await client.connect();
    const newHash = `0x${"fe".repeat(32)}`;
    const newTx = `0x${"ef".repeat(32)}`;
    try {
      await page.goto("/events");
      await expect(page.getByTestId("freshness").first()).toHaveAttribute("data-connection", "open");
      await expect(page.getByTestId("event-row")).toHaveCount(25);
      await client.query(
        `INSERT INTO blocks (number, hash, parent_hash, timestamp, miner, gas_limit, gas_used, base_fee_per_gas, transaction_count)
         VALUES (40, $1, $2, now(), $3, 30000000, 21000, 1000000000, 1)`,
        [newHash, TIP_39, ALICE],
      );
      await client.query(
        `INSERT INTO transactions (hash, block_number, block_hash, tx_index, from_address, to_address,
           value_wei, nonce, type, gas_limit, gas_used, effective_gas_price, status, input)
         VALUES ($1, 40, $2, 0, $3, $4, 1, 1, 2, 21000, 21000, 1000000000, 'success', '0x')`,
        [newTx, newHash, ALICE, BOB],
      );
      await client.query(
        `INSERT INTO logs (block_number, block_hash, log_index, tx_hash, tx_index, address, topics, data)
         VALUES (40, $1, 0, $2, 0, $3, ARRAY[$4], '0x')`,
        [newHash, newTx, SHOP, `0x${"12".repeat(32)}`],
      );
      await client.query("UPDATE chain_state SET last_indexed_number = 40, last_indexed_hash = $1 WHERE id = 1", [newHash]);

      await expect(page.getByTestId("event-row").first()).toHaveAttribute("data-block", "40");
      await expect(page.getByTestId("event-row").first()).toContainText("Unreadable event");
      await expect(page.getByTestId("freshness").first()).toHaveAttribute("data-head", "40");
      await expectNoErrors(errors);
    } finally {
      await client.query("DELETE FROM blocks WHERE number >= 40");
      await client.query("UPDATE chain_state SET last_indexed_number = 39, last_indexed_hash = $1 WHERE id = 1", [TIP_39]);
      await client.end();
    }
  });
});

test.describe("lists, language and phone", () => {
  test("lists load more", async ({ page }) => {
    await page.goto("/blocks");
    await expect(page.getByTestId("block-table").locator("tbody tr")).toHaveCount(25);
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(page.getByTestId("block-table").locator("tbody tr")).toHaveCount(40);

    await page.goto("/transactions");
    await expect(page.getByTestId("tx-list").locator("li")).toHaveCount(25);
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(page.getByTestId("tx-list").locator("li")).toHaveCount(50);

    await page.goto("/events");
    await expect(page.getByTestId("event-row")).toHaveCount(25);
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(page.getByTestId("event-row")).toHaveCount(50);
  });

  test("French is remembered", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Français" }).click();
    await expect(page.locator("h1")).toHaveText("La blockchain, en mots simples");
    await page.goto(`/tx/${FAILED_TX}`);
    await expect(page.getByTestId("tx-sentence")).toContainText("sans succès");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  });

  test("no page scrolls sideways on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    for (const path of ["/", "/blocks", "/block/7", "/transactions", `/tx/${FAILED_TX}`, `/address/${ALICE}`, "/events", "/contracts", `/contracts/${SHOP}`]) {
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      await page.waitForLoadState("networkidle");
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(extra, path).toBeLessThanOrEqual(0);
    }
  });

  test("an unknown page says so", async ({ page }) => {
    await page.goto("/does-not-exist");
    await expect(page.locator("h1")).toHaveText("This page doesn't exist");
  });
});
