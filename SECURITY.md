# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.2.x | Yes |
| < 1.0 | No |

## Before you drill a package

`handover drill` runs the programs that the package's `drill.json` names, with the rights and the environment of the
account that runs it. Drill only a package from a sender you trust, and pass `--expect` with the checksum recorded in the
contract or the ticket, so that nothing runs from a package rewritten after it was recorded; otherwise, drill it on a
throwaway machine. A package whose own drill does harm is not a fault in this tool. A way to make the drill run anything
`drill.json` does not name, to run it before the checksums are checked, or to write outside the folder it restores into,
is one: please report it.

## Reporting a vulnerability

Please do not open a public issue. Email **info@ligatrix.com** with:

- a description of the issue and its impact;
- the steps or a minimal bundle that reproduces it;
- the version of ligatrix-handover and of Node.js you used;
- any suggested fix, if you have one.

We acknowledge every report within 2 business days, keep you informed while we work on a fix, and credit you in the release
notes if you wish.
