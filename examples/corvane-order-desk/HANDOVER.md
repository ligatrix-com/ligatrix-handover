# Corvane order desk: handover

> Corvane Supply Co. is a fictional distributor used in this demo. Every name,
> address and figure in this package is invented to show what a complete
> handover looks like.

## Summary

The order desk is the service Corvane Supply Co.'s sales team uses to record
customer orders, track each one from open to shipped to invoiced, and report
the value of the order book. It keeps its records as plain files, so the
whole working state can be exported, handed over and restored without any
service of ours.

## Handover details

| Item | Value |
| --- | --- |
| System | Corvane order desk, version 2.4.0 |
| Handed over by | Ligatrix |
| Received by | Corvane Supply Co. IT, operations lead (it@corvane.example) |
| Handover date | 2026-11-24 |
| Source repository | https://github.com/corvane-example/order-desk |
| Production address | https://orders.corvane.example |

## What you receive

- [The source code](code/), complete, with its tests.
- [The data export](data/) taken on 2026-11-24: every customer and every order,
  with the counts and order value recorded in `data/export.json`.
- [Architecture notes](docs/architecture.md): the parts of the system and how they fit.
- [Runbook](docs/runbook.md): how to run, test, back up and restore.
- [Access transfer](docs/access-transfer.md): every account and secret, moved to you.
- [Dependencies](docs/dependencies.md): everything the system needs, with its licence.
- [Decision records](docs/decisions/): why the system is built the way it is.
- [Handover checklist](checklists/handover-checklist.md): what was verified, item by item.
- The restore drill (`drill.json`) and a SHA-256 checksum for every file
  (`MANIFEST.sha256`), so you can prove the package is complete and works.

## How to check this package yourself

```sh
handover verify corvane-order-desk.handover.tgz
handover drill corvane-order-desk.handover.tgz
```

Without the tool, `tar -xzf` opens the archive and `sha256sum --check MANIFEST.sha256`
checks every file.

## Support after handover

Fixes for defects in the delivered code continue for 60 days after the
handover date, by email to the address in the contract, with a reply within
one business day. After that the system is fully Corvane's: nothing in it
calls back to Ligatrix, and no licence key, account or service of ours is
needed to run, change or redeploy it.

## Sign-off

- [x] Sending side: every access item transferred and its own access removed
- [x] Receiving side: the restore drill run by your own team and passed
