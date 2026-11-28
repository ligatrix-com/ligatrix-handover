# 2. CSV export as the data handover format

## Status

Accepted, 2026-03-09.

## Context

The data must outlive the service: Corvane must be able to read it with a
spreadsheet today and load it into any other system later, without us.

## Decision

The nightly export is plain CSV, one file per collection, with amounts in
integer cents, plus `export.json` recording the counts and the order value.
The restore script refuses any export whose totals do not match that record.

## Consequences

Any tool can read the data. A restore is proven complete by numbers, not by
trust. Adding a column means updating the export, the restore and this record
together.
