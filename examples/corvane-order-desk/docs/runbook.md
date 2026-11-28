# Corvane order desk: runbook

## Start locally

Node.js 20 or later; nothing to install.

```sh
cd code
npm test
npm run restore
```

`npm run restore` rebuilds `var/store/` from the export in `../data` and
prints the order count and order value it restored.

## Deploy and roll back

1. Tag the release in the repository (`git tag v2.4.1`).
2. Copy the tagged `code/` folder to the server and restart the service.
3. To roll back, copy the previous tag's folder and restart. The store format
   has not changed since 2.0, so no data step is needed.

## Back up

The nightly export writes `customers.csv`, `orders.csv` and `export.json` to
the backup share. Keep 30 days. Each export is a complete copy of the data.

## Restore

```sh
cd code
node scripts/restore.mjs /path/to/export var/store
```

The script stops with exit code 1 and names the problem if any row is
invalid, an order names an unknown customer, an order appears twice, or the
counts or order value differ from `export.json`.

## Rotate keys

The desk holds no keys of its own. The server's SSH keys are rotated by
Corvane IT under its standard policy.

## Daily checks

- The nightly export ran and its `export.json` is dated today.
- `npm run restore` on a copy of last night's export passes.

## Escalation

Corvane IT, operations lead, then the on-call engineer named in the IT rota.
