import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCsv, readTable } from "../src/csv.mjs";
import { ORDER_COLUMNS, dollars, lineTotal, summarise, toOrder } from "../src/orders.mjs";
import { readCollection, writeCollection } from "../src/store.mjs";

const record = (over = {}) => ({
  order_id: "SO-10001",
  placed_on: "2026-11-02",
  customer_id: "C-0001",
  sku: "PAL-1200",
  quantity: "3",
  unit_price_cents: "4250",
  status: "open",
  ...over,
});

test("CSV keeps commas, quotes and line breaks inside quoted fields", () => {
  const rows = parseCsv('a,b\r\n"Smith, J","say ""hi""\nthere"\n');
  assert.deepEqual(rows, [["a", "b"], ["Smith, J", 'say "hi"\nthere']]);
});

test("CSV refuses an unterminated quote and a short row", () => {
  assert.throws(() => parseCsv('a\n"open'), /unterminated/);
  assert.throws(() => readTable("a,b\n1\n", ["a", "b"]), /row 2: expected 2 fields, got 1/);
  assert.throws(() => readTable("a\n1\n", ["a", "b"]), /missing column\(s\): b/);
});

test("an order is read with integer cents and its line total is exact", () => {
  const order = toOrder(record());
  assert.equal(order.quantity, 3);
  assert.equal(order.unitPriceCents, 4250);
  assert.equal(lineTotal(order), 12750);
});

test("a bad field is named in the error", () => {
  assert.throws(() => toOrder(record({ quantity: "0" })), /invalid quantity "0"/);
  assert.throws(() => toOrder(record({ unit_price_cents: "42.50" })), /invalid unit_price_cents/);
  assert.throws(() => toOrder(record({ placed_on: "2026-13-40" })), /invalid placed_on/);
  assert.throws(() => toOrder(record({ status: "lost" })), /invalid status/);
  assert.throws(() => toOrder(record({ customer_id: "1" })), /invalid customer_id/);
});

test("the order value leaves out cancelled orders", () => {
  const orders = [record(), record({ order_id: "SO-10002", status: "cancelled" }), record({ order_id: "SO-10003", quantity: "1" })].map(toOrder);
  const summary = summarise(orders);
  assert.equal(summary.orders, 3);
  assert.equal(summary.valueCents, 12750 + 4250);
  assert.deepEqual(summary.byStatus, { open: 2, shipped: 0, invoiced: 0, cancelled: 1 });
});

test("dollars are formatted for people", () => {
  assert.equal(dollars(123456), "$1,234.56");
  assert.equal(dollars(5), "$0.05");
  assert.equal(dollars(-250), "-$2.50");
});

test("the store writes and reads a collection back unchanged", async () => {
  const dir = await mkdtemp(join(tmpdir(), "order-desk-"));
  try {
    const orders = [toOrder(record()), toOrder(record({ order_id: "SO-10002" }))];
    await writeCollection(dir, "orders", orders);
    assert.deepEqual(await readCollection(dir, "orders"), orders);
    assert.deepEqual(await readCollection(dir, "nothing"), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the export's columns are the ones the desk reads", () => {
  assert.deepEqual(ORDER_COLUMNS, ["order_id", "placed_on", "customer_id", "sku", "quantity", "unit_price_cents", "status"]);
});
