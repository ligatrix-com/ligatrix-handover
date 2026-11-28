# Corvane order desk: architecture

## Components

| Part | Where | What it does |
| --- | --- | --- |
| Order rules | `code/src/orders.mjs` | Reads an order, checks every field, computes line totals and the order book's value in whole cents. |
| CSV reader | `code/src/csv.mjs` | Reads the exports the desk imports and produces, including quoted fields with commas and line breaks. |
| Store | `code/src/store.mjs` | Keeps each collection as one JSON line per record; every write replaces the file atomically. |
| Restore | `code/scripts/restore.mjs` | Rebuilds the store from an export and refuses any difference from the totals the export recorded. |

## Data and storage

Two collections, `customers` and `orders`, in `var/store/`. Amounts are stored
as integer cents and never as decimals, so totals are exact. The daily export
writes the same two collections as CSV plus `export.json`, which records the
counts and the order value at the time of the export.

## Integrations

None at runtime. Orders reach the desk through its own screens and the CSV
import; invoices are raised in the accounting package from the nightly CSV
export.

## Environments

| Environment | Address | Data |
| --- | --- | --- |
| Production | https://orders.corvane.example | Live orders |
| Local | a developer machine with Node.js 20 or later | The export in `data/` |

## Security

The service is reachable only from Corvane's office network and VPN. It holds
no card or bank details. The export holds customer names and cities only.

## Known limitations

- One writer at a time: the store is designed for a single desk service, not
  for several processes writing at once.
- Reports are computed on read; above roughly a million orders the order book
  report should move to a database.
