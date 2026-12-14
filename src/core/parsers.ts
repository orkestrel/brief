import type {
	Brief,
	BriefClause,
	BriefEntry,
	BriefRecord,
	BriefWire,
	BriefWireDecision,
	BriefWitness,
	Example,
	Gap,
	Given,
	Limit,
	Outcome,
	Reference,
} from './types.js'
import {
	attempt,
	cloneJSONRecord,
	isRecord,
	isSuccess,
	parseJSON,
	pickDefined,
} from '@orkestrel/contract'
import { freezeGraph } from './cloners.js'
import { LINE_BREAK_PATTERN } from './constants.js'
import { normalizeBrief } from './helpers.js'
import {
	isBrief,
	isBriefAccess,
	isBriefComparison,
	isBriefEntry,
	isBriefLockCondition,
	isBriefRecord,
	isBriefVerifier,
	isBriefWire,
	isBriefWireDecision,
} from './validators.js'

/** Parses a JSON string into a normalized, deeply frozen {@link Brief}. */
export function parseBriefJSON(text: string): Brief | undefined {
	const owned = attempt(() => cloneJSONRecord(parseJSON(text)))
	return isSuccess(owned) && isBrief(owned.value) ? normalizeBrief(owned.value) : undefined
}

/** Parses an unknown JSON value or string into a deeply frozen {@link BriefEntry}. */
export function parseEntry(value: unknown): BriefEntry | undefined {
	const owned = attempt(() => cloneJSONRecord(typeof value === 'string' ? parseJSON(value) : value))
	return isSuccess(owned) && isBriefEntry(owned.value) ? owned.value : undefined
}

/** Parses a JSON string or record value into a verified, deeply frozen {@link BriefRecord}. */
export function parseBriefRecord(value: unknown): BriefRecord | undefined {
	const owned = attempt(() => cloneJSONRecord(typeof value === 'string' ? parseJSON(value) : value))
	return isSuccess(owned) && isBriefRecord(owned.value) ? owned.value : undefined
}

/** Parses one single-line space-delimited `metric operator value` string into a frozen {@link BriefClause}. */
export function parseClauseText(text: string): BriefClause | undefined {
	if (LINE_BREAK_PATTERN.test(text)) return undefined
	const parts = text.trim().split(/[ \t]+/u)
	if (parts.length !== 3 || !parts[0] || !isBriefComparison(parts[1])) return undefined
	const value = Number(parts[2])
	return Number.isFinite(value)
		? freezeGraph({ metric: parts[0], operator: parts[1], value })
		: undefined
}

/** Groups section lines starting at `- ` bullets together with their `  `-indented sub-lines. */
export function parseBulletGroups(
	lines: readonly string[],
): ReadonlyArray<readonly [string, ...string[]]> | undefined {
	const groups: Array<[string, ...string[]]> = []
	for (const line of lines) {
		if (!line) continue
		if (line.startsWith('- ')) {
			groups.push([line.slice(2)])
			continue
		}
		const tail = groups[groups.length - 1]
		if (!line.startsWith('  ') || tail === undefined) return undefined
		tail.push(line.slice(2))
	}
	return groups
}

/** Parses canonical Contract-zone Markdown emitted by `renderBrief` into a normalized {@link Brief}. */
export function parseBriefMarkdown(markdown: string): Brief | undefined {
	const lines = markdown.replaceAll('\r\n', '\n').split('\n')
	const header = lines[0]
	if (!header?.startsWith('# Brief: ')) return undefined
	const goal = header.slice(9)
	const hasParent = lines[1]?.startsWith('parent: ') ?? false
	const parent = hasParent ? lines[1]?.slice(8) : undefined
	const known = new Set(
		'Outcomes,References,Rules,Givens,Gaps,Limits,Examples,Context,Output'.split(','),
	)
	const sections = new Map<string, string[]>()
	const order: string[] = []
	for (const line of lines.slice(hasParent ? 2 : 1)) {
		if (line.startsWith('## ')) {
			const name = line.slice(3)
			if (!known.has(name) || sections.has(name)) return undefined
			sections.set(name, [])
			order.push(name)
		} else {
			const cur = order[order.length - 1]
			if (cur === undefined) {
				if (line !== '') return undefined
			} else sections.get(cur)?.push(line)
		}
	}
	const outcomeGroups = parseBulletGroups(sections.get('Outcomes') ?? [])
	if (!sections.has('Outcomes') || outcomeGroups === undefined) return undefined
	const outcomes: Outcome[] = []
	for (const [head, ...subs] of outcomeGroups) {
		const c = head.indexOf(': ')
		const proofs = subs.filter((s) => s.startsWith('proof ['))
		const targets = subs.filter((s) => s.startsWith('target: ')).map((s) => s.slice(8))
		const clauseLines = subs.filter((s) => s.startsWith('clause: '))
		const canaries = subs.filter((s) => s.startsWith('canary: ')).map((s) => s.slice(8))
		if (
			c < 1 ||
			subs.some((s) => !/^(?:optional: yes$|proof \[|target: |clause: |canary: )/.test(s)) ||
			subs.filter((s) => s === 'optional: yes').length > 1 ||
			proofs.length > 1 ||
			targets.length > 1 ||
			clauseLines.length > 1 ||
			canaries.length > 1
		)
			return undefined
		const optional = subs.includes('optional: yes')
		const proofLine = proofs[0]
		if (!proofLine && (targets.length || clauseLines.length || canaries.length)) return undefined
		const clauses = clauseLines.map((s) => parseClauseText(s.slice(8)))
		if (clauses.some((x) => !x)) return undefined
		const bracket = proofLine?.indexOf(']: ') ?? -1
		const verifier = proofLine && bracket >= 7 ? proofLine.slice(7, bracket) : undefined
		if (proofLine && !isBriefVerifier(verifier)) return undefined
		const proof =
			proofLine && isBriefVerifier(verifier)
				? {
						verifier,
						text: proofLine.slice(bracket + 3),
						...pickDefined({ target: targets[0], clause: clauses[0], canary: canaries[0] }),
					}
				: undefined
		outcomes.push({
			id: head.slice(0, c),
			text: head.slice(c + 2),
			...pickDefined({ optional: optional ? true : undefined, proof }),
		})
	}

	const refGroups = parseBulletGroups(sections.get('References') ?? [])
	if (!refGroups) return undefined
	const references: Reference[] = []
	for (const [head, ...subs] of refGroups) {
		const space = head.indexOf(' ')
		const access = space > 0 ? head.slice(0, space) : undefined
		const notes = subs.filter((s) => s.startsWith('note: ')).map((s) => s.slice(6))
		const names = subs.filter((s) => s.startsWith('name: ')).map((s) => s.slice(6))
		if (
			!isBriefAccess(access) ||
			notes.length !== 1 ||
			names.length > 1 ||
			subs.filter((s) => s === 'authoritative: yes').length > 1 ||
			notes[0] === undefined ||
			subs.some((s) => !/^(?:note: |name: |authoritative: yes$)/.test(s))
		)
			return undefined
		const authoritative = subs.includes('authoritative: yes') ? true : undefined
		references.push({
			target: head.slice(space + 1),
			access,
			note: notes[0],
			...pickDefined({ name: names[0], authoritative }),
		})
	}

	const rules = (sections.get('Rules') ?? []).filter(Boolean)
	if (rules.some((l) => !l.startsWith('- '))) return undefined
	const givensRaw = (sections.get('Givens') ?? []).filter(Boolean)
	if (givensRaw.some((l) => !l.startsWith('- ') || l.indexOf(': ') < 3)) return undefined
	const givens: Given[] = givensRaw.map((l) => {
		const c = l.indexOf(': ')
		return { name: l.slice(2, c), value: l.slice(c + 2) }
	})

	const gapGroups = parseBulletGroups(sections.get('Gaps') ?? [])
	if (!gapGroups) return undefined
	const gaps: Gap[] = []
	for (const [head, ...subs] of gapGroups) {
		const c = head.indexOf(': ')
		if (c < 1 || subs.some((s) => !s.startsWith('candidates: ') && !s.startsWith('assumption: ')))
			return undefined
		const candidateLines = subs.filter((s) => s.startsWith('candidates: '))
		const assumptionLines = subs.filter((s) => s.startsWith('assumption: '))
		if (candidateLines.length > 1 || assumptionLines.length > 1) return undefined
		const candidates = candidateLines[0]?.slice(12).split(', ')
		const assumption = assumptionLines[0]?.slice(12)
		gaps.push({
			id: head.slice(0, c),
			question: head.slice(c + 2),
			...pickDefined({ candidates, assumption }),
		})
	}

	const limitGroups = parseBulletGroups(sections.get('Limits') ?? [])
	if (!limitGroups) return undefined
	const limits: Limit[] = []
	for (const [head, ...subs] of limitGroups) {
		const c = head.indexOf(': ')
		if (c < 1 || subs.some((s) => !/^(?:cap: |unit: |clause: |lock: )/.test(s))) return undefined
		const capLines = subs.filter((s) => s.startsWith('cap: '))
		const unitLines = subs.filter((s) => s.startsWith('unit: '))
		const lockLines = subs.filter((s) => s.startsWith('lock: '))
		if (capLines.length > 1 || unitLines.length > 1 || lockLines.length > 1) return undefined
		const rawCap = capLines[0]?.slice(5).trim()
		if (capLines[0] && (!rawCap || !Number.isFinite(Number(rawCap)))) return undefined
		const cap = rawCap !== undefined ? Number(rawCap) : undefined
		const clauses = subs
			.filter((s) => s.startsWith('clause: '))
			.map((s) => parseClauseText(s.slice(8)))
		if (clauses.some((clause) => !clause)) return undefined
		const validClauses = clauses.filter((clause): clause is BriefClause => Boolean(clause))
		const lockBody = lockLines[0]?.slice(6)
		const lockSpace = lockBody?.indexOf(' ') ?? -1
		const lockCondition = lockBody && lockSpace > 0 ? lockBody.slice(0, lockSpace) : undefined
		if (lockBody !== undefined && !isBriefLockCondition(lockCondition)) return undefined
		const lock =
			lockBody && isBriefLockCondition(lockCondition)
				? { condition: lockCondition, target: lockBody.slice(lockSpace + 1) }
				: undefined
		limits.push({
			id: head.slice(0, c),
			text: head.slice(c + 2),
			...pickDefined({
				cap,
				unit: unitLines[0]?.slice(6),
				clauses: validClauses.length ? validClauses : undefined,
				lock,
			}),
		})
	}

	const blocks: string[][] = []
	for (const line of sections.get('Examples') ?? []) {
		if (line === '- example') blocks.push([])
		else if (blocks.length) blocks[blocks.length - 1]?.push(line)
		else if (line !== '') return undefined
	}
	const examples: Example[] = []
	for (const block of blocks) {
		const clean = block[block.length - 1] === '' ? block.slice(0, -1) : block
		const hasNote = clean[0]?.startsWith('  note: ') ?? false
		const inputIndex = clean.indexOf('  input:')
		const outputIndex = clean.indexOf('  output:')
		const inputOpen = clean[inputIndex + 1]
		const outputOpen = clean[outputIndex + 1]
		if (
			inputIndex !== (hasNote ? 1 : 0) ||
			outputIndex < inputIndex + 3 ||
			!inputOpen?.startsWith('  ```') ||
			clean[outputIndex - 1] !== inputOpen ||
			!outputOpen?.startsWith('  ```') ||
			clean[clean.length - 1] !== outputOpen
		)
			return undefined
		const input = clean
			.slice(inputIndex + 2, outputIndex - 1)
			.map((l) => (l.startsWith('  ') ? l.slice(2) : l))
			.join('\n')
		const output = clean
			.slice(outputIndex + 2, -1)
			.map((l) => (l.startsWith('  ') ? l.slice(2) : l))
			.join('\n')
		const note = hasNote ? clean[0]?.slice(8) : undefined
		examples.push({ input, output, ...pickDefined({ note }) })
	}

	const rawContext = sections.get('Context')
	const contextLines =
		rawContext?.[rawContext.length - 1] === '' ? rawContext.slice(0, -1) : rawContext
	const contextOpener = contextLines?.[0]
	if (
		contextLines &&
		(contextLines.length < 2 ||
			contextLines.every((l) => !l.length) ||
			!contextOpener?.startsWith('```') ||
			contextLines[contextLines.length - 1] !== contextOpener)
	)
		return undefined
	const candidate: Brief = {
		goal,
		outcomes,
		...pickDefined({
			references: references.length ? references : undefined,
			rules: rules.length ? rules.map((l) => l.slice(2)) : undefined,
			givens: givens.length ? givens : undefined,
			examples: examples.length ? examples : undefined,
			gaps: gaps.length ? gaps : undefined,
			limits: limits.length ? limits : undefined,
			context: contextLines ? contextLines.slice(1, -1).join('\n') : undefined,
			output: sections.get('Output')?.length ? sections.get('Output')?.join('\n') : undefined,
			parent,
		}),
	}
	return isBrief(candidate) ? normalizeBrief(candidate) : undefined
}

/** Parses small or scratch model completions holding pre-JSON witness lines, canonical JSON, and `Verdict:`. */
export function parseWire(text: string): BriefWire | undefined {
	const witnesses: BriefWitness[] = []
	const decisions: BriefWireDecision[] = []
	const records: Array<Readonly<Record<string, unknown>>> = []
	for (const raw of text.split(/\r?\n/u)) {
		if (!raw) continue
		if (raw.startsWith('Check: ')) {
			const p = raw.slice(7).split(' ')
			if (p.length !== 4 || !p[0] || !p[1] || !p[2] || (p[3] !== 'same' && p[3] !== 'differ'))
				return undefined
			witnesses.push({ witness: 'check', field: p[0], left: p[1], right: p[2], relation: p[3] })
		} else if (raw.startsWith('Readings: ')) {
			const equals = raw.indexOf('=[', 10)
			if (equals < 11 || !raw.endsWith(']')) return undefined
			const inner = raw.slice(equals + 2, -1).trim()
			const values = !inner ? [] : inner.split(',').map((v) => v.trim())
			if (values.some((v) => !v)) return undefined
			witnesses.push({ witness: 'readings', field: raw.slice(10, equals), values })
		} else if (raw.startsWith('{')) {
			const parsed = parseJSON(raw)
			if (!isRecord(parsed)) return undefined
			records.push(parsed)
		} else if (raw.startsWith('Verdict: ')) {
			const decision = raw.slice(9).trim()
			if (!isBriefWireDecision(decision)) return undefined
			decisions.push(decision)
		} else return undefined
	}
	if (decisions.length > 1 || records.length > 1) return undefined
	const decision = decisions[0]
	const record = records[0]
	if (!witnesses.length && decision === undefined && record === undefined) return undefined
	const wire = { witnesses, ...pickDefined({ record, decision }) }
	return isBriefWire(wire) ? freezeGraph(wire) : undefined
}
