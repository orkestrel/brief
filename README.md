# @orkestrel/brief

> Sparse, content-addressed work contracts with deterministic status folding, scratch micro-tickets, and fail-closed wire admission.

## Install

Install `@orkestrel/brief` alongside its runtime dependencies `@orkestrel/contract` and `@orkestrel/emitter`.

```sh
npm install @orkestrel/brief @orkestrel/contract @orkestrel/emitter
```

## Overview

`@orkestrel/brief` separates an immutable, 64-bit Fowler-Noll-Vo (FNV-1a) hashed specification (`Brief`) from its append-only execution log (`BriefEntry`) so language models receive identical prompt prefixes across multi-turn work and bounded scratch retries.

The package provides:

- **Canonical contracts and hashing:** Normalize, render (`renderBrief`), parse (`parseBriefMarkdown`, `parseBriefJSON`), and hash (`briefToHash`) sparse specifications deterministically.
- **Deterministic status folding:** Fold `settle`, `ask`, `decide`, `note`, `spend`, `trip`, and `lock` entries into `BriefStatus` without side effects (`computeBriefStatus`, `BriefTracker`).
- **Dispatch and micro-tickets:** Separate the cache-stable Contract zone from the volatile Desk zone (`briefToDispatch`) and pack byte-pair encoding (BPE) prefix-safe `Ticket` prompts (`buildTicket`).
- **Fail-closed wire admission:** Parse witness lines and JSON answers (`parseWire`), require numeric grounding against concrete sources (`scanGrounding`), and enforce outcome gating (`admitWire`).

## Example

The following snippet defines a minimal brief, renders its dispatch zones, tracks progress entries, and admits a grounded small-model wire completion.

```ts
import {
	admitWire,
	briefToDispatch,
	briefToHash,
	buildTicket,
	computeBriefStatus,
	createBriefTracker,
	parseClauseText,
	parseWire,
} from '@orkestrel/brief'
import type { Brief } from '@orkestrel/brief'
import { createContract, numberShape, objectShape } from '@orkestrel/contract'

const clause = parseClauseText('latency atMost 25')
const brief: Brief = {
	goal: 'Verify report latency stays bounded',
	references: [{ target: 'src/report.ts', access: 'read', note: 'target implementation' }],
	outcomes: [
		{
			id: 'OUT_LATENCY',
			text: 'Report latency under 25 ms',
			proof: {
				verifier: 'metric',
				text: 'Latency metric measured on local host',
				clause: { metric: 'latency', operator: 'atMost', value: 25 },
			},
		},
	],
	output: 'Summary verdict with measured milliseconds',
}

const hash = briefToHash(brief)
const dispatch = briefToDispatch(brief, [])
const tracker = createBriefTracker(brief)
const ticket = buildTicket({
	schema: 'LatencyCheck',
	outcome: 'OUT_LATENCY',
	fields: ['latency'],
	sources: ['Measured latency 12 ms'],
})
const wire = parseWire(
	'Check: latency 12 12 same\nReadings: latency=[12]\n{"latency":12}\nVerdict: met',
)
const contract = createContract(objectShape({ latency: numberShape() }))
const admission = admitWire(ticket, wire, contract)
if (admission.verdict === 'accepted') tracker.add(admission.entry)
const direct = computeBriefStatus(brief, tracker.snapshot().entries)
tracker.destroy()
```

## Documentation

Read the concept index and full specification under `guides/`:

- [Guides](guides/README.md) — workspace concept index and dependency mirrors.
- [Brief](guides/brief.md) — complete public surface, tracker methods, contract invariants, and tests.
