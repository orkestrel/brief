import type { ContractInterface, JSONValue } from '@orkestrel/contract'
import type {
	Brief,
	BriefAccess,
	BriefClause,
	BriefCommit,
	BriefEntry,
	BriefFault,
	BriefMeasure,
	BriefPhase,
	BriefRecord,
	BriefStatus,
	BriefWire,
	BriefWireAdmission,
	BriefWorkflowInput,
	Dispatch,
	GapStatus,
	Given,
	LimitStatus,
	OutcomeStatus,
	Ticket,
	TicketOptions,
} from './types.js'
import {
	admitValue,
	arrayOf,
	attempt,
	canonicalStringify,
	cloneJSONRecord,
	cloneJSONValue,
	isSuccess,
	parseJSON,
	pickDefined,
} from '@orkestrel/contract'
import { freezeGraph, snapshotBrief, snapshotBriefEntry, snapshotBriefRecord } from './cloners.js'
import {
	BRIEF_ACCESSES,
	CURRENCY_CODES,
	DEFAULT_TICKET_CEILING,
	FNV64_MASK,
	FNV64_OFFSET,
	FNV64_PRIME,
	HASH_PATTERN,
	LINE_BREAK_PATTERN,
} from './constants.js'
import { BriefError } from './errors.js'
import { isBrief } from './validators.js'

/** Strips empty optional sections from a {@link Brief} so equivalent specs hash identically. */
export function normalizeBrief(brief: Brief): Brief {
	const b = snapshotBrief(brief)
	return freezeGraph({
		goal: b.goal,
		outcomes: b.outcomes.map((o) => {
			const p = o.proof
			return {
				id: o.id,
				text: o.text,
				...pickDefined({
					optional: o.optional === true ? true : undefined,
					proof: p && {
						verifier: p.verifier,
						text: p.text,
						...pickDefined({ target: p.target, clause: p.clause, canary: p.canary }),
					},
				}),
			}
		}),
		...pickDefined({
			references: b.references?.length ? b.references : undefined,
			rules: b.rules?.length ? b.rules : undefined,
			givens: b.givens?.length ? b.givens : undefined,
			examples: b.examples?.length ? b.examples : undefined,
			gaps: b.gaps?.length ? b.gaps : undefined,
			limits: b.limits?.length ? b.limits : undefined,
			context: b.context?.length ? b.context : undefined,
			output: b.output?.length ? b.output : undefined,
			parent: b.parent,
		}),
	})
}

/**
 * Returns the canonical JSON string used as hash input for a {@link Brief}.
 *
 * @throws {BriefError} Thrown when `brief` fails contract ownership or JSON canonicalization (`INVALID`).
 */
export function briefToContent(brief: Brief): string {
	const encoded = canonicalStringify(normalizeBrief(brief))
	if (encoded === undefined) throw new BriefError('Brief JSON invalid', { code: 'INVALID' })
	return encoded
}

/**
 * Computes the 16-hex 64-bit FNV-1a digest of a {@link Brief}.
 *
 * @throws {BriefError} Thrown when `brief` fails normalization or JSON canonicalization (`INVALID`).
 * @example Content hashing
 * ```ts
 * import { briefToHash } from '@orkestrel/brief'
 * briefToHash({ goal: 'Ship module', outcomes: [{ id: 'OUT', text: 'Ready' }] })
 * ```
 */
export function briefToHash(brief: Brief): string {
	return new TextEncoder()
		.encode(briefToContent(brief))
		.reduce((acc, b) => ((acc ^ BigInt(b)) * FNV64_PRIME) & FNV64_MASK, FNV64_OFFSET)
		.toString(16)
		.padStart(16, '0')
}

/** Checks whether two glob or path reference targets overlap. */
export function hasTargetOverlap(left: string, right: string): boolean {
	if (left === right) return true
	const a = left.replace(/\/\*\*?$/u, '')
	const b = right.replace(/\/\*\*?$/u, '')
	return (
		(a !== left && (b === a || b.startsWith(`${a}/`))) ||
		(b !== right && (a === b || a.startsWith(`${b}/`)))
	)
}

/** Scans a {@link Brief} for structural, verifier, access-conflict, and limit defects. */
export function scanBrief(brief: Brief): readonly BriefFault[] {
	if (!brief.goal.trim().length)
		return freezeGraph([{ code: 'GOAL_EMPTY', field: 'goal', message: 'Brief goal empty' }])
	if (!brief.outcomes.length)
		return freezeGraph([{ code: 'OUTCOME_MISSING', field: 'outcomes', message: 'Outcomes empty' }])
	if (!isBrief(brief))
		return freezeGraph([{ code: 'WIRE_MALFORMED', field: 'brief', message: 'Invalid brief' }])
	const faults: BriefFault[] = []
	const groups: ReadonlyArray<readonly [ReadonlyArray<{ readonly id: string }>, string]> = [
		[brief.outcomes, 'outcomes'],
		[brief.gaps ?? [], 'gaps'],
		[brief.limits ?? [], 'limits'],
	]
	for (const [records, field] of groups) {
		const seen = new Set<string>()
		for (const row of records) {
			if (seen.has(row.id)) faults.push({ code: 'ID_DUPLICATE', field, message: row.id })
			seen.add(row.id)
		}
	}
	const outcomeIds = new Set(brief.outcomes.map((o) => o.id))
	for (const outcome of brief.outcomes) {
		if (outcome.optional !== true && !outcome.proof)
			faults.push({ code: 'PROOF_MISSING', field: 'outcomes', message: outcome.id })
		if (outcome.proof?.canary !== undefined && !outcomeIds.has(outcome.proof.canary))
			faults.push({ code: 'CANARY_UNKNOWN', field: 'outcomes', message: outcome.proof.canary })
	}
	const targets = new Set<string>()
	const denied: string[] = []
	const granted: string[] = []
	for (const link of brief.references ?? []) {
		if (targets.has(link.target))
			faults.push({ code: 'TARGET_DUPLICATE', field: 'references', message: link.target })
		targets.add(link.target)
		if (link.access === 'deny' && link.authoritative === true)
			faults.push({ code: 'DENY_AUTHORITY', field: 'references', message: link.target })
		if (link.access === 'deny') denied.push(link.target)
		else granted.push(link.target)
	}
	for (const grant of granted)
		for (const deny of denied)
			if (hasTargetOverlap(grant, deny))
				faults.push({ code: 'CONFLICT_ACCESS', field: 'references', message: `${grant}: ${deny}` })
	for (const limit of brief.limits ?? []) {
		if (limit.cap !== undefined && (!Number.isFinite(limit.cap) || limit.cap < 0))
			faults.push({ code: 'CAP_INVALID', field: 'limits', message: `Invalid cap: ${limit.id}` })
		if (limit.clauses?.length === 0)
			faults.push({ code: 'CLAUSE_INVALID', field: 'limits', message: `No clauses: ${limit.id}` })
		if (limit.lock !== undefined && !limit.lock.target.trim().length)
			faults.push({ code: 'LOCK_INVALID', field: 'limits', message: `Blank lock: ${limit.id}` })
	}
	if (brief.parent !== undefined && !HASH_PATTERN.test(brief.parent))
		faults.push({ code: 'WIRE_MALFORMED', field: 'parent', message: `Invalid ${brief.parent}` })
	return freezeGraph(faults)
}

/** Evaluates one numeric {@link BriefClause} against observed scalar metrics. */
export function matchesBriefClause(
	clause: BriefClause,
	metrics: Readonly<Record<string, number>>,
): boolean {
	const hasMetric = Object.hasOwn(metrics, clause.metric) && Number.isFinite(clause.value)
	const v = hasMetric ? metrics[clause.metric] : undefined
	if (v === undefined || !Number.isFinite(v)) return false
	if (clause.operator === 'below') return v < clause.value
	if (clause.operator === 'atMost') return v <= clause.value
	if (clause.operator === 'equals') return v === clause.value
	if (clause.operator === 'atLeast') return v >= clause.value
	return v > clause.value
}

/** Folds raw entries over a {@link Brief} to derive its deterministic {@link BriefStatus}. */
export function computeBriefStatus(
	brief: Brief,
	entries: readonly BriefEntry[],
	options?: { readonly notes?: number },
): BriefStatus {
	const outcomes = new Map<string, OutcomeStatus>(
		brief.outcomes.map((o) => [o.id, { id: o.id, state: 'open' }]),
	)
	const gaps = new Map<string, GapStatus>(
		(brief.gaps ?? []).map((g) => [
			g.id,
			g.assumption !== undefined
				? { id: g.id, state: 'assumed', answer: g.assumption }
				: { id: g.id, state: 'open' },
		]),
	)
	const limits = new Map<string, LimitStatus>(
		(brief.limits ?? []).map((l) => [
			l.id,
			{ id: l.id, spent: 0, ...pickDefined({ remaining: l.cap }), tripped: false },
		]),
	)
	const limitById = new Map((brief.limits ?? []).map((l) => [l.id, l]))
	const notes: string[] = []
	for (const e of entries) {
		if (e.event === 'settle') {
			const state = (e.truncated === true ? false : e.met) ? 'met' : 'unmet'
			outcomes.set(e.outcome, {
				id: e.outcome,
				state,
				evidence: e.evidence,
				...pickDefined({ artifact: e.artifact }),
			})
			const metrics = e.metrics
			if (metrics !== undefined) {
				for (const l of brief.limits ?? []) {
					const current = limits.get(l.id)
					if (
						current &&
						l.clauses?.length &&
						l.clauses.every((c) => matchesBriefClause(c, metrics))
					)
						limits.set(l.id, { ...current, tripped: true, evidence: current.evidence ?? l.text })
				}
			}
		} else if (e.event === 'ask') gaps.set(e.id, { id: e.id, state: 'open' })
		else if (e.event === 'decide')
			gaps.set(e.gap, { id: e.gap, state: 'decided', answer: e.answer })
		else if (e.event === 'note') notes.push(e.text)
		else if (e.event === 'spend') {
			const limit = limitById.get(e.limit)
			const current = limits.get(e.limit)
			if (current && limit?.cap !== undefined && Number.isFinite(e.amount) && e.amount >= 0) {
				const spent = current.spent + e.amount
				const tripped = current.tripped || spent > limit.cap
				const evidence = tripped
					? (current.evidence ?? `${String(spent)} > ${String(limit.cap)}`)
					: undefined
				limits.set(e.limit, {
					id: e.limit,
					spent,
					remaining: Math.max(0, limit.cap - spent),
					tripped,
					...pickDefined({ evidence }),
				})
			}
		} else if (e.event === 'trip' || (e.event === 'lock' && !e.satisfied)) {
			const current = limits.get(e.limit)
			if (current)
				limits.set(e.limit, {
					...current,
					tripped: true,
					evidence: current.evidence ?? e.evidence ?? 'lock violated',
				})
		}
	}
	const gapList = [...gaps.values()]
	const limitList = [...limits.values()]
	const allRequiredMet = brief.outcomes
		.filter((o) => o.optional !== true)
		.every(
			(o) =>
				outcomes.get(o.id)?.state === 'met' &&
				(!o.proof?.canary || outcomes.get(o.proof.canary)?.state === 'met'),
		)
	const state = limitList.some((l) => l.tripped)
		? 'stopped'
		: scanBrief(brief).length > 0 || gapList.some((g) => g.state === 'open')
			? 'blocked'
			: allRequiredMet
				? 'done'
				: entries.length
					? 'active'
					: 'ready'
	const cap = options?.notes
	return freezeGraph({
		state,
		outcomes: [...outcomes.values()],
		gaps: gapList,
		limits: limitList,
		notes: cap !== undefined && cap >= 0 ? notes.slice(Math.max(0, notes.length - cap)) : notes,
	})
}

/** Validates one candidate {@link BriefEntry} against a {@link Brief} and prior entries. */
export function scanEntry(
	brief: Brief,
	entries: readonly BriefEntry[],
	entry: BriefEntry,
): readonly BriefFault[] {
	const faults: BriefFault[] = []
	const status = computeBriefStatus(brief, entries)
	if (status.state === 'stopped' && entry.event !== 'note')
		faults.push({ code: 'BRIEF_STOPPED', field: 'event', message: 'Brief is stopped' })
	if (entry.event === 'settle' && !brief.outcomes.some((o) => o.id === entry.outcome))
		faults.push({ code: 'OUTCOME_UNKNOWN', field: 'outcome', message: entry.outcome })
	else if (entry.event === 'decide' && !status.gaps.some((g) => g.id === entry.gap))
		faults.push({ code: 'GAP_UNKNOWN', field: 'gap', message: entry.gap })
	else if (entry.event === 'ask' && status.gaps.some((g) => g.id === entry.id))
		faults.push({ code: 'ID_DUPLICATE', field: 'id', message: entry.id })
	else if (entry.event === 'spend' || entry.event === 'trip' || entry.event === 'lock') {
		const limit = (brief.limits ?? []).find((l) => l.id === entry.limit)
		if (limit === undefined)
			faults.push({ code: 'LIMIT_UNKNOWN', field: 'limit', message: entry.limit })
		else if (entry.event === 'spend' && limit.cap === undefined)
			faults.push({ code: 'LIMIT_UNCAPPED', field: 'limit', message: entry.limit })
		else if (entry.event === 'lock' && limit.lock === undefined)
			faults.push({ code: 'LOCK_ABSENT', field: 'limit', message: entry.limit })
	}
	return freezeGraph(faults)
}

/**
 * Derives a revised {@link BriefRecord} linked by `parent` hash, retaining entries for unchanged definitions.
 *
 * @throws {BriefError} Thrown when `record.hash` is malformed or `options.carry` contains invalid entries (`INVALID`).
 */
export function reviseBrief(
	record: BriefRecord,
	changes: Partial<Brief>,
	options?: { readonly carry?: readonly BriefEntry[] },
): BriefRecord {
	const snapshot = snapshotBriefRecord(record)
	const patch = attempt(() => cloneJSONRecord(changes))
	if (!isSuccess(patch))
		throw new BriefError('Invalid changes', { code: 'INVALID', cause: patch.error })
	const rawCarry = options?.carry
	if (rawCarry !== undefined && !arrayOf((_v): _v is unknown => true)(rawCarry))
		throw new BriefError('Invalid carry entries', { code: 'INVALID' })
	const previous = normalizeBrief(snapshot.brief)
	const merged = { ...previous, ...patch.value, parent: snapshot.hash }
	if (!isBrief(merged)) throw new BriefError('Invalid revised brief', { code: 'INVALID' })
	const next = normalizeBrief(merged)
	const sourceEntries = rawCarry !== undefined ? rawCarry.map(snapshotBriefEntry) : snapshot.entries
	const carried = sourceEntries.filter((e) => {
		if (e.event === 'note' || e.event === 'ask') return false
		const key = e.event === 'settle' ? 'outcomes' : e.event === 'decide' ? 'gaps' : 'limits'
		const id = e.event === 'settle' ? e.outcome : e.event === 'decide' ? e.gap : e.limit
		const before = previous[key]?.find((x) => x.id === id)
		const after = next[key]?.find((x) => x.id === id)
		return (
			before !== undefined &&
			after !== undefined &&
			canonicalStringify(before) === canonicalStringify(after)
		)
	})
	return freezeGraph({ brief: next, hash: briefToHash(next), entries: carried })
}

/** Projects scalar counts and derived state into {@link BriefMeasure}. */
export function briefToMeasure(brief: Brief, entries: readonly BriefEntry[]): BriefMeasure {
	const s = computeBriefStatus(brief, entries)
	return freezeGraph({
		state: s.state,
		outcomes: s.outcomes.length,
		required: brief.outcomes.filter((o) => o.optional !== true).length,
		met: s.outcomes.filter((o) => o.state === 'met').length,
		unmet: s.outcomes.filter((o) => o.state === 'unmet').length,
		open: s.outcomes.filter((o) => o.state === 'open').length,
		gaps: s.gaps.length,
		unresolved: s.gaps.filter((g) => g.state === 'open').length,
		limits: s.limits.length,
		tripped: s.limits.filter((l) => l.tripped).length,
		faults: scanBrief(brief).length,
	})
}

/** Renders text inside CommonMark backtick fences outrunning any inner backtick run. */
export function textToFencedLines(value: string): readonly string[] {
	const maxRun = (value.match(/`+/gu) ?? []).reduce((m, r) => Math.max(m, r.length), 0)
	const fence = '`'.repeat(Math.max(3, maxRun + 1))
	return freezeGraph([fence, ...(value.length === 0 ? [''] : value.split('\n')), fence])
}

/** Renders the immutable Contract zone of a {@link Brief} into stable, human- and LLM-readable Markdown. */
export function renderBrief(raw: Brief): string {
	const brief = normalizeBrief(raw)
	const lines: string[] = [`# Brief: ${brief.goal}`]
	if (brief.parent !== undefined) lines.push(`parent: ${brief.parent}`)
	lines.push('', '## Outcomes')
	if (brief.outcomes.length) {
		for (const o of brief.outcomes) {
			lines.push(`- ${o.id}: ${o.text}`)
			if (o.optional === true) lines.push('  optional: yes')
			const p = o.proof
			if (p) {
				lines.push(`  proof [${p.verifier}]: ${p.text}`)
				if (p.target !== undefined) lines.push(`  target: ${p.target}`)
				if (p.clause)
					lines.push(`  clause: ${p.clause.metric} ${p.clause.operator} ${String(p.clause.value)}`)
				if (p.canary !== undefined) lines.push(`  canary: ${p.canary}`)
			}
		}
	}
	if (brief.references) {
		lines.push('', '## References')
		for (const r of brief.references) {
			lines.push(`- ${r.access} ${r.target}`, `  note: ${r.note}`)
			if (r.name !== undefined) lines.push(`  name: ${r.name}`)
			if (r.authoritative === true) lines.push('  authoritative: yes')
		}
	}
	if (brief.rules) lines.push('', '## Rules', ...brief.rules.map((r) => `- ${r}`))
	if (brief.givens)
		lines.push('', '## Givens', ...brief.givens.map((g) => `- ${g.name}: ${g.value}`))
	if (brief.gaps) {
		lines.push('', '## Gaps')
		for (const g of brief.gaps) {
			lines.push(`- ${g.id}: ${g.question}`)
			if (g.candidates?.length) lines.push(`  candidates: ${g.candidates.join(', ')}`)
			if (g.assumption !== undefined) lines.push(`  assumption: ${g.assumption}`)
		}
	}
	if (brief.limits) {
		lines.push('', '## Limits')
		for (const l of brief.limits) {
			lines.push(`- ${l.id}: ${l.text}`)
			if (l.cap !== undefined) lines.push(`  cap: ${String(l.cap)}`)
			if (l.unit !== undefined) lines.push(`  unit: ${l.unit}`)
			for (const c of l.clauses ?? [])
				lines.push(`  clause: ${c.metric} ${c.operator} ${String(c.value)}`)
			if (l.lock) lines.push(`  lock: ${l.lock.condition} ${l.lock.target}`)
		}
	}
	if (brief.examples) {
		lines.push('', '## Examples')
		for (const ex of brief.examples) {
			lines.push('- example')
			if (ex.note !== undefined) lines.push(`  note: ${ex.note}`)
			const inputLines = textToFencedLines(ex.input).map((l) => `  ${l}`)
			const outputLines = textToFencedLines(ex.output).map((l) => `  ${l}`)
			lines.push('  input:', ...inputLines, '  output:', ...outputLines)
		}
	}
	if (brief.context !== undefined) lines.push('', '## Context', ...textToFencedLines(brief.context))
	if (brief.output !== undefined) lines.push('', '## Output', brief.output)
	return lines.join('\n')
}

/** Renders derived {@link BriefStatus} into concise active-desk Markdown. */
export function renderBriefStatus(brief: Brief, status: BriefStatus): string {
	const lines: string[] = [
		'## Status',
		`state: ${status.state}`,
		...status.outcomes
			.filter((o) => o.state !== 'met')
			.map((o) => `- ${o.id}: ${o.state}${o.evidence ? ` (${o.evidence})` : ''}`),
	]
	const metIds = status.outcomes.filter((o) => o.state === 'met').map((o) => o.id)
	if (metIds.length > 0) lines.push(`met: ${metIds.join(', ')}`)
	if (status.gaps.length > 0)
		lines.push(
			`gaps: ${status.gaps.map((g) => `${g.id} ${g.state}${g.answer !== undefined ? `=${g.answer}` : ''}`).join('; ')}`,
		)
	const limitSummaries = status.limits.flatMap((l) => {
		const limit = (brief.limits ?? []).find((candidate) => candidate.id === l.id)
		if (l.tripped) return [`${l.id} TRIPPED`]
		return limit?.cap !== undefined
			? [`${l.id} ${String(l.spent)}/${String(limit.cap)}${limit.unit ? ` ${limit.unit}` : ''}`]
			: []
	})
	if (limitSummaries.length > 0) lines.push(`limits: ${limitSummaries.join('; ')}`)
	const lastNote = status.notes[status.notes.length - 1]
	if (lastNote !== undefined) lines.push(`last: ${lastNote}`)
	return lines.join('\n')
}

/** Projects a {@link Brief} into a cache-stable contract prompt, volatile desk, access lists, and run ceilings. */
export function briefToDispatch(brief: Brief, entries: readonly BriefEntry[] = []): Dispatch {
	const owned = normalizeBrief(brief)
	const status = computeBriefStatus(owned, entries)
	const refs = owned.references ?? []
	const by = new Map<BriefAccess, string[]>(BRIEF_ACCESSES.map((a) => [a, []]))
	for (const r of refs) by.get(r.access)?.push(r.target)
	const policies = BRIEF_ACCESSES.flatMap((access): Array<Dispatch['policies'][number]> => {
		const targets = by.get(access) ?? []
		if (!targets.length) return []
		const base = { access, targets, reason: `brief ${access}` }
		return [
			{ ...base, operation: 'read', verdict: access !== 'deny' ? 'allow' : 'deny' },
			{ ...base, operation: 'write', verdict: access === 'write' ? 'allow' : 'deny' },
		]
	})
	const mins = new Map<string, number>()
	for (const l of owned.limits ?? []) {
		const k = l.unit === 'gpuHours' ? 'hours' : l.unit
		const r = status.limits.find((s) => s.id === l.id)?.remaining ?? l.cap
		if (k !== undefined && r !== undefined) mins.set(k, Math.min(mins.get(k) ?? r, r))
	}
	return freezeGraph({
		contract: renderBrief(owned),
		desk: renderBriefStatus(owned, status),
		authority: refs.filter((r) => r.authoritative === true).map((r) => r.target),
		read: by.get('read') ?? [],
		write: by.get('write') ?? [],
		lock: by.get('lock') ?? [],
		deny: by.get('deny') ?? [],
		policies,
		bound: pickDefined({
			turns: mins.get('turns'),
			tokens: mins.get('tokens'),
			hours: mins.get('hours'),
			ms: mins.get('ms'),
		}),
	})
}

/** Projects a {@link Brief} and entries into plain JSON records assignable to `@orkestrel/memory` commits. */
export function briefToCommit(
	brief: Brief,
	entries: readonly BriefEntry[],
	options?: { readonly session?: string },
): BriefCommit {
	const owned = normalizeBrief(brief)
	const hash = briefToHash(owned)
	const status = computeBriefStatus(owned, entries)
	const claims = [
		...(owned.givens ?? []).map((g) => ({
			subject: `brief:${hash}`,
			field: g.name,
			value: g.value,
			confidence: 1,
		})),
		...status.gaps.flatMap((gap) =>
			gap.answer !== undefined
				? [
						{
							subject: `brief:${hash}:gap:${gap.id}`,
							field: 'answer',
							value: gap.answer,
							confidence: gap.state === 'decided' ? 1 : 0.6,
						},
					]
				: [],
		),
	]
	const episode: BriefCommit['episode'] =
		options?.session !== undefined
			? {
					session: options.session,
					category: 'brief',
					payload: { hash, state: status.state, outcomes: status.outcomes.length },
				}
			: undefined
	return freezeGraph<BriefCommit>({
		artifact: {
			category: 'brief',
			name: `brief-${hash}`,
			hash,
			payload: cloneJSONValue(owned),
			...pickDefined({ parent: owned.parent }),
		},
		...pickDefined({ episode }),
		claims,
	})
}

/** Converts a plain recalled `@orkestrel/memory` subject record into {@link Brief} `Given` facts. */
export function subjectToGivens(subject: Readonly<Record<string, unknown>>): readonly Given[] {
	return freezeGraph(
		Object.keys(subject)
			.sort()
			.flatMap((key): readonly Given[] => {
				const raw = subject[key]
				if (!key.length || raw === undefined) return []
				const value = typeof raw === 'string' ? raw : (canonicalStringify(raw) ?? String(raw))
				return value.length ? [{ name: key, value }] : []
			}),
	)
}

/** Projects open outcomes of a {@link Brief} into a `@orkestrel/workflow` phase definition plus metadata. */
export function briefToPhase(
	brief: Brief,
	entries: readonly BriefEntry[] = [],
	options?: {
		readonly id?: string
		readonly name?: string
		readonly concurrency?: number
		readonly bail?: boolean
	},
): BriefPhase {
	const owned = normalizeBrief(brief)
	const hash = briefToHash(owned)
	const openIds = new Set(
		computeBriefStatus(owned, entries)
			.outcomes.filter((o) => o.state !== 'met')
			.map((o) => o.id),
	)
	const open = owned.outcomes.filter((o) => openIds.has(o.id))
	return freezeGraph({
		definition: {
			id: options?.id ?? `brief-${hash}`,
			name: options?.name ?? owned.goal,
			description: owned.goal,
			tasks: open.map((o) => ({ id: o.id, name: o.id, description: o.text })),
			...pickDefined({ concurrency: options?.concurrency, bail: options?.bail }),
		},
		metadata: Object.fromEntries(
			open.map((o): readonly [string, Readonly<Record<string, JSONValue>>] => [
				o.id,
				{
					briefHash: hash,
					outcome: o.id,
					verifier: o.proof?.verifier ?? 'manual',
					...pickDefined({ target: o.proof?.target }),
				},
			]),
		),
	})
}

/** Converts an external `@orkestrel/workflow` `WorkflowResult` snapshot into {@link BriefEntry} updates. */
export function settlementToEntries(
	brief: Brief,
	settlement: BriefWorkflowInput,
): readonly BriefEntry[] {
	const outcomeIds = new Set(brief.outcomes.map((o) => o.id))
	const results: BriefEntry[] = settlement.results.flatMap((step): readonly BriefEntry[] => {
		const id = typeof step.task === 'string' ? step.task : step.task.id
		if (!outcomeIds.has(id)) return []
		const fail =
			step.failure ?? (step.result && !isSuccess(step.result) ? step.result.error : undefined)
		const met = !fail && (step.status === 'completed' || step.status === 'met')
		const text = fail ? `${fail.origin}: ${fail.message}` : step.status
		return [{ event: 'settle', outcome: id, met, evidence: text.replace(LINE_BREAK_PATTERN, ' ') }]
	})
	if (settlement.fault)
		results.push({
			event: 'ask',
			id: `fault-${settlement.fault.checkpoint}`,
			question: `Workflow failed at ${settlement.fault.checkpoint}: ${settlement.fault.message.replace(LINE_BREAK_PATTERN, ' ')}`,
		})
	return freezeGraph(results)
}

/** Computes a conservative upper-bound token estimate for BPE-1024 scratch models without multi-digit merges. */
export function estimateScratchTokens(text: string): number {
	const bytes = new TextEncoder().encode(text)
	const digits = bytes.reduce((acc, b) => (b >= 48 && b <= 57 ? acc + 1 : acc), 0)
	return digits + Math.ceil((bytes.length - digits) * 0.65)
}

/**
 * Builds one BPE-prefix-safe prompt {@link Ticket} bounded within the requested token ceiling.
 *
 * @throws {BriefError} Thrown when `ceiling` is non-positive/non-finite or estimated tokens exceed `ceiling` (`LIMIT`).
 */
export function buildTicket(options: TicketOptions): Ticket {
	const ceiling = options.ceiling ?? DEFAULT_TICKET_CEILING
	const prompt = [
		`Schema: ${options.schema}`,
		`Fields: ${options.fields.join(', ')}`,
		...options.sources.map((s, i) => `Document ${String(i + 1)}: ${s}`),
		'Record:',
		'',
	].join('\n')
	const tokens = estimateScratchTokens(prompt)
	if (!Number.isFinite(ceiling) || ceiling <= 0 || tokens > ceiling)
		throw new BriefError(`Token estimate ${String(tokens)} exceeds ${String(ceiling)}`, {
			code: 'LIMIT',
			context: { tokens, ceiling },
		})
	return freezeGraph({
		schema: options.schema,
		fields: [...options.fields],
		sources: [...options.sources],
		prompt,
		tokens,
		ceiling,
		...pickDefined({ outcome: options.outcome }),
	})
}

/**
 * Collects the readings of every number `text` writes: one entry for each written run, each reading as its numerals without units or currency, the first reading being the one a value claims.
 *
 * @example
 * ```ts
 * collectNumerals('5,120 and -3') // [[['5,120'], ['5', '120'], ['5.120']], [['-3']]]
 * ```
 */
export function collectNumerals(text: string): ReadonlyArray<ReadonlyArray<readonly string[]>> {
	const folded = text
		.replace(/[\p{Cf}\p{Variation_Selector}]/gu, '')
		.replace(/[\u2010\u2011\uFE63]/gu, '-')
		.replace(
			/(?<=[\uFF10-\uFF19])\uFF0C(?=[\uFF10-\uFF19])|[\uFF0D\uFF0E\uFF10-\uFF19]/gu,
			(wide) => String.fromCharCode(wide.charCodeAt(0) - 0xfee0),
		)
		.split(/(\p{Lo})/u)
		// Marks after a letter without case are part of it; a modifier letter there reads as a second one.
		.map((part, index, parts) => {
			if (index === 0 || index % 2 === 1) return part
			const head = part.search(/[^\p{M}\p{Lm}\u309B\u309C]/u)
			const tail = head === -1 ? part : part.slice(0, head)
			return `${/\p{Lm}/u.test(tail) ? (parts[index - 1] ?? '') : ''}${part.slice(tail.length)}`
		})
		.join('')
		// A code that touches the digits gains a currency symbol, so every later test reads it as `US$500`.
		.replace(/(?<![\p{LC}\p{Lm}\p{M}\p{N}_\u207A\u207B])[A-Z]{3}(?=[0-9])/gu, (letters) =>
			CURRENCY_CODES.includes(letters) ? `${letters}\u00A4` : letters,
		)
	// The engine throws on a loop of millions of characters, so a long run is cut in pieces that join again.
	const pieces = [
		...folded.matchAll(
			/(?:(?!(?<=-[0-9]{2})T[0-9]{2}:)[\p{LC}\p{Lm}\p{M}\p{N}_\u207A\u207B]|(?<=[0-9])[.,](?=[0-9])|(?<=[0-9][eE])[+\-\u2212](?=[0-9])){1,65536}/gu,
		),
	].map((match) => ({ start: match.index, end: match.index + match[0].length }))
	const ends = pieces.filter(({ end }, index) => end !== pieces[index + 1]?.start)
	const starts = pieces.filter(({ start }, index) => start !== pieces[index - 1]?.end)
	const foreign = /^\P{L}|[^\p{L}\p{M}]/u
	const chains = new Map(
		[
			...folded.matchAll(
				/(?<![\p{LC}\p{Lm}\p{M}\p{N}_\u207A\u207B.]|[0-9],)[1-9][0-9]{0,2}(?:[ '\u00A0\u2009\u202F\u2019][0-9]{3})+(?![0-9])/gu,
			),
		].map((match): readonly [number, string] => [match.index, match[0]]),
	)
	return starts.flatMap(({ start }, order): ReadonlyArray<ReadonlyArray<readonly string[]>> => {
		const end = ends[order]?.end ?? folded.length
		const run = folded.slice(start, end)
		const before = folded
			.slice(Math.max(0, start - 24), start)
			// Capital letters of no code read as any other letters.
			.replace(/\p{Lu}{3}(?=\p{Zs}\.?$)/u, (letters) =>
				CURRENCY_CODES.includes(letters) ? letters : letters.toLowerCase(),
			)
		const lead =
			/(?<sign>[-\u2212\u2013])?(?<currency>\p{Sc}|\p{Lu}{0,3}\p{Sc}\p{Zs}?|\p{Lu}{3}\p{Zs})?(?<dot>(?<![\p{LC}\p{Lm}\p{M}\p{N}_\u207A\u207B\p{Pe}.])\.)?$/u.exec(
				before,
			)
		const left = before.slice(0, lead?.index)
		const sign = lead?.groups?.sign ?? ''
		const currency = lead?.groups?.currency ?? ''
		const joined =
			/(?:[\p{LC}\p{Lm}\p{M}\p{N}_\u207A\u207B\p{Pe}]|(?:\p{Pe}|\p{N}[\p{L}\p{M}]{0,3}[.%\uFF05\u2030\u2032\u2033\p{Quotation_Mark}\p{Sc}\p{So}]?)[.%\uFF05\u2030\u2032\u2033\p{Quotation_Mark}\p{Sc}\p{So}]|[0-9]\p{Zs}?\p{Lo}|[0-9]\p{Zs}[%\uFF05\u2030\p{So}])$/u.test(
				left,
			)
		const either =
			/[\p{Lu}\p{Zs}]/u.test(currency) ||
			/(?:[\p{L}\p{M}\p{N}_\u207A\u207B\p{Pe}][.%\uFF05\u2030\u2032\u2033\p{Quotation_Mark}\p{Sc}\p{So}*~`]{0,4}|[\p{Pd}\u2212]|[0-9]\p{Zs}\p{Sc})$/u.test(
				left,
			)
		const bracketed =
			sign === '' &&
			/(?<![\p{LC}\p{Lm}\p{M}\p{N}_\u207A\u207B])\($/u.test(left) &&
			/^[%\p{Sc}]?\)/u.test(folded.slice(end, end + 2)) &&
			(/[.,]/u.test(run) ||
				/\p{Sc}/u.test(currency) ||
				CURRENCY_CODES.includes(currency.slice(0, -1)))
		const signs = [
			...(sign === '' || sign === '\u2013' || joined ? [''] : [sign]),
			...(bracketed || (sign === '\u2013' && !joined) ? ['-'] : []),
			...(/[-\u2212]/u.test(sign) && !joined && either ? [''] : []),
		]
		const texts =
			lead?.groups?.dot === undefined
				? [run]
				: [...(/\p{Lo}\.$/u.test(before) ? [run] : []), `.${run}`]
		const chain = chains.get(start) ?? ''
		const digits = chain.replace(/[^0-9]/gu, '')
		const tail =
			chain === ''
				? ''
				: folded.slice(start + chain.length, ends[order + chain.length - digits.length]?.end)
		const fraction = /^[.,][0-9]+/u.exec(tail)?.[0] ?? ''
		const whole =
			new Set(chain.match(/[^0-9]/gu)).size === 1 && !foreign.test(tail.slice(fraction.length))
		const cuts = [
			...texts.flatMap((written) => {
				// An apostrophe never stands in a run, so it marks a comma inside a group.
				const grouped = written.replace(
					/(?<=^|,)[1-9][0-9]{0,2}(?:,[0-9]{3})+(?![0-9]|(?:\.[0-9]+)?[eE][+\-\u2212]?[0-9])/gu,
					(group) => group.replaceAll(',', "'"),
				)
				return [
					grouped.split(','),
					...(/'(?!0)/u.test(grouped) ? [grouped.split(/,|'(?!0)/u)] : []),
					...(/[.,]/u.test(written)
						? [[written.replace(/[.,]/gu, (mark) => (mark === ',' ? '.' : ','))]]
						: []),
				]
			}),
			...(whole ? [[digits + fraction.replace(',', '.')]] : []),
		]
		const readings = cuts.flatMap((members): ReadonlyArray<readonly string[]> => {
			const numerals = members.flatMap((member): readonly string[] => {
				const numeral =
					/^(?:[1-9][0-9]{0,2}(?:[,'][0-9]{3})+(?:\.[0-9]+)?|(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+\-\u2212]?[0-9]+)?)/u.exec(
						member,
					)?.[0] ?? ''
				return numeral === '' || foreign.test(member.slice(numeral.length))
					? []
					: [numeral.replaceAll("'", ',')]
			})
			return numerals.length === members.length ? [numerals] : []
		})
		if (readings.length === 0) return /(?![0-9])[\p{N}\u207A\u207B]/u.test(run) ? [[[run]]] : []
		return [
			signs.flatMap((mark) =>
				readings
					.filter((numerals) => !bracketed || mark === '' || numerals.length === 1)
					.map((numerals) =>
						numerals.map((numeral, index) => (index === 0 ? mark + numeral : numeral)),
					),
			),
		]
	})
}

/**
 * Normalizes one numeral of {@link collectNumerals}: a number becomes its exact decimal key, and an opaque key such as `2½` or a number whose exponent holds more than 15 digits after its leading zeros is returned unchanged.
 *
 * @example
 * ```ts
 * normalizeNumeral('1,200.50') // '12005e-1'
 * ```
 */
export function normalizeNumeral(numeral: string): string {
	if (/[eE][+\-\u2212]?0*[1-9][0-9]{14}[0-9]+$/u.test(numeral)) return numeral
	const groups =
		/^(?<sign>[-\u2212]?)(?<whole>[0-9,]*)(?:\.(?<fraction>[0-9]+))?(?:[eE](?<power>[+\-\u2212]?[0-9]+))?$/u.exec(
			numeral,
		)?.groups
	const fraction = groups?.fraction ?? ''
	const written = `${groups?.whole ?? ''}${fraction}`.replaceAll(',', '')
	if (written === '') return numeral
	const digits = written.replace(/^0+/u, '')
	if (digits === '') return '0'
	const end = [...digits].findLastIndex((digit) => digit !== '0') + 1
	const power = BigInt((groups?.power ?? '0').replace('\u2212', '-'))
	const exponent = power - BigInt(fraction.length) + BigInt(digits.length - end)
	return `${groups?.sign ? '-' : ''}${digits.slice(0, end)}e${String(exponent)}`
}

/**
 * Verifies every number in the strings and numbers of `value` appears in `sources` at least as often.
 * A form in `sources` that can be read two ways holds every reading, each number as often as one reading writes it:
 * a comma or a dot between digits (`5,120` holds 5120, 5 and 120, and 5.12; `1.234` holds 1.234 and 1234);
 * a space or an apostrophe before 3 digits (`1 000` also holds 1000);
 * a dot after a letter without case (`図.5` holds 5 and 0.5);
 * a hyphen after a word without case, after a mark that follows a word or closing markup, after a dash,
 * after a digit, a space, and a currency symbol, or before a currency code or a spaced currency symbol
 * (`US$-5`, `**5**-10`, `-US$5,000`);
 * an en dash that touches no number, cased letter, or closing bracket before it;
 * parentheses around an amount (`(5,000)` holds 5000 and -5000; `(USD 500)`, a code and a space, holds 500 and -500).
 * A string in `value` claims one reading: the group, with its written minus.
 * Limits: a run that is no number is unverified (`A13`, `1.2.4`), except after a member of `CURRENCY_CODES` (`USD500` holds 500);
 * a word that is a member of `CURRENCY_CODES` reads as the code (`TOP10` holds 10);
 * a member such as `A12` directly before a comma and a digit hides every number of that run (`A12,500,9.5`);
 * a number in words is unverified; a number in digits outside ASCII and full-width is one exact text;
 * a number that is not finite claims nothing;
 * a number broken across a line break reads as its parts;
 * a chain of 3-digit blocks reads whole or as its parts, never as a shorter group (`1 250 000` holds no 1250);
 * a block that starts with 0 belongs to the number before it (`5,000` holds no 0);
 * groups of 2 digits are not read (`1,00,000`);
 * parentheses do not sign a number without a comma, a dot, a currency symbol, a currency code that touches it, or a currency code and a space before it (`(500)`);
 * an em dash and a minus after the number never sign (`5,000-`);
 * a hyphen after a cased letter or a closing bracket never signs (`CHF-5.00`, `(a)-5`);
 * a minus after a closing tag reads as a sign alone (`<b>5</b>-10`);
 * no space joins a fraction (`2 ½`);
 * the sign of a form such as `-2½` is unverified;
 * a magnitude letter is a unit (`5k` holds 5, `$2.5M` holds 2.5);
 * a number in an object key is unverified.
 */
export function scanGrounding(sources: readonly string[], value: unknown): readonly BriefFault[] {
	const encoded = attempt(() => canonicalStringify(value))
	if (!isSuccess(encoded) || encoded.value === undefined)
		return freezeGraph([{ code: 'UNGROUNDED', field: 'record', message: 'Unencodable record' }])
	const leaves = encoded.value
		.replaceAll('\\\\', '\\u005c')
		.replaceAll('\\"', '\\u0022')
		.split('"')
		.flatMap((piece, index, pieces): readonly string[] => {
			if (index % 2 === 0) return piece.match(/-?[0-9][^,\]}]*/gu) ?? []
			if (pieces[index + 1]?.startsWith(':')) return []
			const decoded = parseJSON(`"${piece}"`)
			return typeof decoded === 'string'
				? collectNumerals(decoded).flatMap(([reading]) => reading ?? [])
				: []
		})
	const found = Map.groupBy(
		sources
			.flatMap((source) => collectNumerals(source))
			.flatMap((readings) => {
				const tallies = readings.map((reading) =>
					Map.groupBy(reading, (numeral) => normalizeNumeral(numeral)),
				)
				return [...new Set(tallies.flatMap((tally) => [...tally.keys()]))].map((key) => ({
					key,
					count: Math.max(...tallies.map((tally) => tally.get(key)?.length ?? 0)),
				}))
			}),
		({ key }) => key,
	)
	const claimed = Map.groupBy(leaves, (numeral) => normalizeNumeral(numeral))
	return freezeGraph(
		[...claimed].flatMap(([key, numerals]): readonly BriefFault[] =>
			(found.get(key) ?? []).reduce((sum, { count }) => sum + count, 0) < numerals.length
				? [{ code: 'UNGROUNDED', field: 'record', message: numerals[0] ?? key }]
				: [],
		),
	)
}

/** Validates one parsed small or scratch model wire completion deterministically in one shot. */
export function admitWire<T extends Readonly<Record<string, unknown>>>(
	ticket: Ticket,
	wire: BriefWire | undefined,
	contract: ContractInterface<T>,
	options?: { readonly truncated?: boolean; readonly outcome?: string },
): BriefWireAdmission {
	const id = options?.outcome ?? ticket.outcome ?? ticket.schema
	if (options?.truncated)
		return freezeGraph({
			verdict: 'abstained',
			gap: { id: `abstain-${id}`, question: `Truncated ${id}` },
			faults: [{ code: 'TRUNCATED', field: 'wire', message: 'Wire output truncated' }],
		})
	if (!wire)
		return freezeGraph({
			verdict: 'refused',
			faults: [{ code: 'WIRE_MALFORMED', field: 'wire', message: 'Malformed wire output' }],
		})
	if (wire.decision === 'abstain') {
		if (
			wire.record &&
			(wire.record.abstain !== true ||
				Object.entries(wire.record).some(([k, v]) => k !== 'abstain' && v !== null))
		)
			return freezeGraph({
				verdict: 'refused',
				faults: [{ code: 'WIRE_MALFORMED', field: 'wire', message: 'Abstain field conflict' }],
			})
		return freezeGraph({
			verdict: 'abstained',
			gap: { id: `abstain-${id}`, question: `Abstained ${id}` },
			faults: [],
		})
	}
	if (!wire.decision || !wire.record || wire.record.abstain === true)
		return freezeGraph({
			verdict: 'refused',
			faults: [{ code: 'WIRE_MALFORMED', field: 'wire', message: 'Missing verdict or record' }],
		})
	const faults: BriefFault[] = []
	for (const w of wire.witnesses) {
		const tokens = w.witness === 'check' ? [w.left, w.right] : w.values
		const grounded =
			tokens.length > 0 &&
			tokens.every((t) => {
				const pattern = new RegExp(
					`${/^\w/u.test(t) ? '(?<!\\w)' : ''}${t.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}${/\w$/u.test(t) ? '(?!\\w)' : ''}`,
					'u',
				)
				return ticket.sources.some((s) => pattern.test(s))
			})
		if (
			!grounded ||
			(w.witness === 'check' &&
				((w.left === w.right) !== (w.relation === 'same') ||
					(wire.decision === 'met' && w.relation === 'differ')))
		)
			faults.push({ code: 'WITNESS_INVALID', field: w.field, message: `Invalid ${w.field}` })
	}
	const admitted = admitValue(contract, wire.record)
	if (!isSuccess(admitted))
		faults.push({ code: 'CONTRACT_REFUSED', field: 'record', message: 'Contract refused record' })
	const refusals = [...faults, ...scanGrounding(ticket.sources, wire.record)]
	if (refusals.length || !isSuccess(admitted))
		return freezeGraph({ verdict: 'refused', faults: refusals })
	return freezeGraph({
		verdict: 'accepted',
		entry: {
			event: 'settle',
			outcome: id,
			met: wire.decision === 'met',
			evidence: canonicalStringify(admitted.value) ?? '',
		},
		faults: [],
	})
}
