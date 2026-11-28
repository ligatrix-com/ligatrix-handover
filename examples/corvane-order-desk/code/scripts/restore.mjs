// Rebuild the working store from a data export and prove nothing was lost.
//
// Usage: node scripts/restore.mjs <export-folder> [store-folder]
//
// Every row is validated, every order must name a known customer, and the
// counts and order value must equal what export.json recorded when the
// export was taken. Any difference is an error and the exit code is 1.

import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readTable } from "../src/csv.mjs";
import { CUSTOMER_COLUMNS, ORDER_COLUMNS, dollars, summarise, toOrder } from "../src/orders.mjs";
import { readCollection, writeCollection } from "../src/store.mjs";

const [from, to = "var/store"] = process.argv.slice(2);
if (!from) {
  process.stderr.write("usage: node scripts/restore.mjs <export-folder> [store-folder]\n");
  process.exit(2);
}
const exportDir = resolve(from);
const storeDir = resolve(to);

try {
  const recorded = JSON.parse(await readFile(join(exportDir, "export.json"), "utf8"));
  const customers = readTable(await readFile(join(exportDir, "customers.csv"), "utf8"), CUSTOMER_COLUMNS);
  const orders = readTable(await readFile(join(exportDir, "orders.csv"), "utf8"), ORDER_COLUMNS).map(toOrder);

  const known = new Set(customers.map((c) => c.customer_id));
  const orphan = orders.find((o) => !known.has(o.customerId));
  if (orphan) throw new Error(`order ${orphan.id} names unknown customer ${orphan.customerId}`);
  const ids = new Set();
  for (const order of orders) {
    if (ids.has(order.id)) throw new Error(`order ${order.id} appears twice`);
    ids.add(order.id);
  }

  await writeCollection(storeDir, "customers", customers);
  await writeCollection(storeDir, "orders", orders);
  const restored = summarise(await readCollection(storeDir, "orders"));
  const restoredCustomers = (await readCollection(storeDir, "customers")).length;

  const differences = [];
  if (restoredCustomers !== recorded.customers) differences.push(`customers ${restoredCustomers} != ${recorded.customers}`);
  if (restored.orders !== recorded.orders) differences.push(`orders ${restored.orders} != ${recorded.orders}`);
  if (restored.valueCents !== recorded.valueCents) differences.push(`order value ${restored.valueCents} != ${recorded.valueCents}`);
  if (differences.length > 0) throw new Error(`restore does not match the export: ${differences.join("; ")}`);

  process.stdout.write(
    `restored ${restored.orders} orders and ${restoredCustomers} customers; ` +
      `order value ${dollars(restored.valueCents)} matches the export of ${recorded.exportedOn}\n`,
  );
} catch (error) {
  process.stderr.write(`restore failed: ${error.message}\n`);
  process.exitCode = 1;
}
