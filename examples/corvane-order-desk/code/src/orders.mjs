// Orders as the desk records them: one line per order, amounts in cents.

export const ORDER_COLUMNS = ["order_id", "placed_on", "customer_id", "sku", "quantity", "unit_price_cents", "status"];
export const CUSTOMER_COLUMNS = ["customer_id", "name", "city"];
export const STATUSES = ["open", "shipped", "invoiced", "cancelled"];

const ORDER_ID = /^SO-\d{5}$/;
const CUSTOMER_ID = /^C-\d{4}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const WHOLE = /^(?:0|[1-9]\d*)$/;

/** Turn a CSV record into an order, or throw naming the field that is wrong. */
export function toOrder(record) {
  const fail = (field) => {
    throw new Error(`order ${record.order_id || "(no id)"}: invalid ${field} ${JSON.stringify(record[field])}`);
  };
  if (!ORDER_ID.test(record.order_id)) fail("order_id");
  if (!DATE.test(record.placed_on) || Number.isNaN(Date.parse(`${record.placed_on}T00:00:00Z`))) fail("placed_on");
  if (!CUSTOMER_ID.test(record.customer_id)) fail("customer_id");
  if (!record.sku) fail("sku");
  if (!WHOLE.test(record.quantity) || record.quantity === "0") fail("quantity");
  if (!WHOLE.test(record.unit_price_cents)) fail("unit_price_cents");
  if (!STATUSES.includes(record.status)) fail("status");
  return {
    id: record.order_id,
    placedOn: record.placed_on,
    customerId: record.customer_id,
    sku: record.sku,
    quantity: Number(record.quantity),
    unitPriceCents: Number(record.unit_price_cents),
    status: record.status,
  };
}

/** Line total in cents; integers only, so no rounding ever happens. */
export const lineTotal = (order) => order.quantity * order.unitPriceCents;

/** Totals the desk reports: order count, value of orders not cancelled, and count per status. */
export function summarise(orders) {
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  let valueCents = 0;
  for (const order of orders) {
    byStatus[order.status]++;
    if (order.status !== "cancelled") valueCents += lineTotal(order);
  }
  return { orders: orders.length, valueCents, byStatus };
}

/** Format cents as dollars for people: 123456 -> "$1,234.56". */
export function dollars(cents) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString("en-US");
  return `${sign}$${whole}.${String(abs % 100).padStart(2, "0")}`;
}
