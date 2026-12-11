import type { Guard } from '@orkestrel/contract'
import type { Ambiguity, Entity, Intent } from '@orkestrel/interpret'
import type { LogicalDefinition, ReasonValidationResult, Rule, Subject } from '@orkestrel/reason'
import type {
	Brief,
	BriefExtension,
	Citation,
	Directive,
	DirectiveDomain,
	DirectiveOperation,
	Dispatch,
	Example,
	Gap,
	Given,
	Manifest,
	Outcome,
	Output,
	OutputFormat,
	Proof,
	Reference,
	Risk,
	RiskSeverity,
} from './types.js'
import {
	arrayOf,
	attempt,
	cloneJSONRecord,
	isObject,
	isString,
	recordOf,
} from '@orkestrel/contract'
import { canonicalize, collapseWhitespace, digestValue } from '@orkestrel/interpret'
import {
	createAtom,
	createCompound,
	createLogicalDefinition,
	createRule,
	formatField,
} from '@orkestrel/reason'
import { snapshotBrief } from './cloners.js'
import { BriefError } from './errors.js'
import { BLANK_PATTERN, DEFAULT_BRIEF_TURNS, GATE_ID, LINE_BREAK_PATTERN } from './constants.js'
import {
	isBrief,
	isCitation,
	isDirective,
	isDirectiveDomain,
	isDirectiveOperation,
	isExample,
	isGap,
	isGiven,
	isLine,
	isManifest,
	isOutcome,
	isOutput,
	isProof,
	isReference,
	isRisk,
} from './validators.js'

/**
 * Assembles a `Directive` from an operation, a domain, and a statement.
 *
 * @param operation - What the brief directs, from the closed operation vocabulary.
 * @param domain - The subject matter, from the closed domain vocabulary.
 * @param statement - One imperative sentence naming the object of the work.
 * @returns A fresh `Directive`.
 *
 * @example
 * ```ts
 * import { buildDirective } from '@orkestrel/brief'
 *
 * buildDirective('refactor', 'code', 'Refactor useForm to native browser form APIs.')
 * ```
 */
export function buildDirective(
	operation: DirectiveOperation,
	domain: DirectiveDomain,
	statement: string,
): Directive {
	return { operation, domain, statement }
}

/**
 * Assembles a `Reference` from a path and the note that justifies listing it.
 *
 * @remarks
 * The one builder for an authority entry and a manifest entry alike: the container the record
 * lands in is what says whether the path is ranked or permitted.
 *
 * @param path - The referenced path or glob.
 * @param note - Why the path is listed.
 * @returns A fresh `Reference`.
 *
 * @example
 * ```ts
 * import { buildReference } from '@orkestrel/brief'
 *
 * buildReference('AGENTS.md', 'project law') // { path: 'AGENTS.md', note: 'project law' }
 * ```
 */
export function buildReference(path: string, note: string): Reference {
	return { path, note }
}

/**
 * Assembles a `Manifest`, defaulting every absent partition to an empty list.
 *
 * @param partitions - The partitions to fill; a partial literal is enough.
 * @returns A fresh `Manifest` with every partition present.
 *
 * @example
 * ```ts
 * import { buildManifest, buildReference } from '@orkestrel/brief'
 *
 * buildManifest({ edit: [buildReference('src/core/helpers.ts', 'implementation')] })
 * ```
 */
export function buildManifest(partitions?: Partial<Manifest>): Manifest {
	return {
		read: partitions?.read ?? [],
		edit: partitions?.edit ?? [],
		locked: partitions?.locked ?? [],
		forbidden: partitions?.forbidden ?? [],
	}
}

/**
 * Assembles an `Outcome` from a rank and its result text.
 *
 * @param rank - The one-based rank; lower ranks matter more.
 * @param text - The result, never a step.
 * @param required - If `true`, the outcome gates "done"; if `false`, it is desirable but not
 *   blocking. Default: `true`.
 * @returns A fresh `Outcome`.
 *
 * @example
 * ```ts
 * import { buildOutcome } from '@orkestrel/brief'
 *
 * buildOutcome(1, 'useForm uses native FormData with no behavior change') // required: true
 * buildOutcome(2, 'the diff stays under 200 lines', false)
 * ```
 */
export function buildOutcome(rank: number, text: string, required = true): Outcome {
	return { rank, text, required }
}

/**
 * Assembles a `Given` from a category, a name, and a value.
 *
 * @param category - The kind of fact — a convention, a version, a constraint.
 * @param name - The fact's name.
 * @param value - The fact's value, already rendered as text.
 * @returns A fresh `Given`.
 *
 * @example
 * ```ts
 * import { buildGiven } from '@orkestrel/brief'
 *
 * buildGiven('convention', 'indentation', 'tabs')
 * ```
 */
export function buildGiven(category: string, name: string, value: string): Given {
	return { category, name, value }
}

/**
 * Assembles an `Example` from an exemplar input and its expected output.
 *
 * @param input - The exemplar input.
 * @param output - The expected output for that input.
 * @param note - Optional detail; the key is OMITTED when absent.
 * @returns A fresh `Example`.
 *
 * @example
 * ```ts
 * import { buildExample } from '@orkestrel/brief'
 *
 * buildExample('<input required>', 'validity read from el.validity')
 * ```
 */
export function buildExample(input: string, output: string, note?: string): Example {
	return note === undefined ? { input, output } : { input, output, note }
}

/**
 * Assembles a `Citation` from a name, a URL, and the note that justifies citing it.
 *
 * @param name - The source's display name.
 * @param url - Where the source lives.
 * @param note - Why the source is cited.
 * @returns A fresh `Citation`.
 *
 * @example
 * ```ts
 * import { buildCitation } from '@orkestrel/brief'
 *
 * buildCitation(
 * 	'MDN Constraint Validation',
 * 	'https://developer.mozilla.org/',
 * 	'the native validity behavior being adopted',
 * )
 * ```
 */
export function buildCitation(name: string, url: string, note: string): Citation {
	return { name, url, note }
}

/**
 * Assembles a `Gap` from the section it belongs to and the question that would close it.
 *
 * @param field - The brief section the unknown belongs to.
 * @param question - The question that would close it.
 * @param overrides - Optional blocking status, candidates, and audit fault; absent optional
 *   members are omitted. Default: `blocking: false`.
 * @returns A fresh `Gap`.
 *
 * @example
 * ```ts
 * import { buildGap } from '@orkestrel/brief'
 *
 * buildGap('rules', 'Does validation message wording need to change?') // blocking: false
 * buildGap('output', 'Diff or full files?', { blocking: true, candidates: ['diff', 'code'] })
 * ```
 */
export function buildGap(
	field: string,
	question: string,
	overrides?: Partial<Omit<Gap, 'field' | 'question'>>,
): Gap {
	const blocking = overrides?.blocking ?? false
	return {
		field,
		question,
		blocking,
		...(overrides?.candidates === undefined ? {} : { candidates: overrides.candidates }),
		...(overrides?.fault === undefined ? {} : { fault: overrides.fault }),
	}
}

/**
 * Assembles a `Risk` from a severity, what could go wrong, and the mitigation that answers it.
 *
 * @param severity - The closed severity.
 * @param text - What could go wrong.
 * @param mitigation - What answers it.
 * @returns A fresh `Risk`.
 *
 * @example
 * ```ts
 * import { buildRisk } from '@orkestrel/brief'
 *
 * buildRisk('medium', 'native validation differs subtly', 'assert message and state in tests')
 * ```
 */
export function buildRisk(severity: RiskSeverity, text: string, mitigation: string): Risk {
	return { severity, text, mitigation }
}

/**
 * Assembles an `Output` from a format plus its optional refinements.
 *
 * @param format - The closed deliverable format.
 * @param overrides - Optional `sections` / `include` / `exclude`; absent keys are OMITTED.
 * @returns A fresh `Output`.
 *
 * @example
 * ```ts
 * import { buildOutput } from '@orkestrel/brief'
 *
 * buildOutput('markdown') // { format: 'markdown' }
 * buildOutput('diff', { include: ['updated useForm.ts'] })
 * ```
 */
export function buildOutput(
	format: OutputFormat,
	overrides?: Partial<Omit<Output, 'format'>>,
): Output {
	return {
		format,
		...(overrides?.sections === undefined ? {} : { sections: overrides.sections }),
		...(overrides?.include === undefined ? {} : { include: overrides.include }),
		...(overrides?.exclude === undefined ? {} : { exclude: overrides.exclude }),
	}
}

/**
 * Assembles a `Proof` from what the check settles and the command that settles it.
 *
 * @param text - What the check settles.
 * @param command - The command whose exit signal settles it.
 * @returns A fresh `Proof`.
 *
 * @example
 * ```ts
 * import { buildProof } from '@orkestrel/brief'
 *
 * buildProof('type-check and lint pass', 'npm run check')
 * ```
 */
export function buildProof(text: string, command: string): Proof {
	return { text, command }
}

/**
 * Assembles a `Brief` from a `Directive` plus section overrides.
 *
 * @param subject - The directive the brief is about.
 * @param overrides - Any sections to fill; `trace` / `hash` stay OMITTED so `pinBrief` can
 *   fill them. Default: `[]` for every absent collection and `buildOutput('markdown')` for
 *   `output`.
 * @returns A fresh, unpinned `Brief`.
 *
 * @example
 * ```ts
 * import { buildBrief, buildDirective, buildOutcome, buildProof } from '@orkestrel/brief'
 *
 * buildBrief(buildDirective('audit', 'code', 'Audit the barrel for undocumented exports.'), {
 * 	outcomes: [buildOutcome(1, 'every export appears in the guide')],
 * 	proofs: [buildProof('parity passes', 'npm run test:guides')],
 * })
 * ```
 */
export function buildBrief(
	subject: Directive,
	overrides?: Partial<Omit<Brief, 'directive' | 'trace' | 'hash'>>,
): Brief {
	return {
		directive: subject,
		authority: overrides?.authority ?? [],
		manifest: overrides?.manifest ?? buildManifest(),
		outcomes: overrides?.outcomes ?? [],
		rules: overrides?.rules ?? [],
		invariants: overrides?.invariants ?? [],
		givens: overrides?.givens ?? [],
		examples: overrides?.examples ?? [],
		assumptions: overrides?.assumptions ?? [],
		citations: overrides?.citations ?? [],
		gaps: overrides?.gaps ?? [],
		risks: overrides?.risks ?? [],
		output: overrides?.output ?? buildOutput('markdown'),
		proofs: overrides?.proofs ?? [],
	}
}

/**
 * Assembles the fail-closed readiness gate as a reasons `LogicalDefinition`.
 *
 * @remarks
 * Each readiness rule derives one named fact from `briefToSubject`'s measures, and a final
 * `ready` rule conjoins them all. Forward chaining reports the LAST rule's conclusion, so
 * `LogicalResult.conclusion` is the state of `ready`.
 *
 * The gate takes NO parameters, and that is deliberate rather than unfinished. The
 * reasoner overlays every derived fact into one flat namespace, so a caller rule named
 * for a readiness fact overwrites it and `ready` then conjoins a fact no base rule
 * proved — a refusal silently becomes a pass. Readiness is this package's contract, not
 * a caller setting. A caller who needs different readiness composes their own
 * `LogicalDefinition` over `briefToSubject` and evaluates it on their own reasoner; both
 * are exported for exactly that, and neither can reach this definition.
 *
 * @returns A fresh `LogicalDefinition` with id `GATE_ID`.
 *
 * @example
 * ```ts
 * import { briefToSubject, buildGateDefinition } from '@orkestrel/brief'
 * import { createLogicalReasoner, createReason } from '@orkestrel/reason'
 *
 * const reason = createReason({ reasoners: [createLogicalReasoner()] })
 * const verdict = reason.reason(briefToSubject(pinned), buildGateDefinition())
 * reason.destroy()
 * ```
 */
export function buildGateDefinition(): LogicalDefinition {
	const readiness: readonly Rule[] = [
		createRule(
			'specified',
			[createAtom('blocking', 'equals', 0)],
			createAtom('specified', 'equals', true),
		),
		createRule(
			'aimed',
			[
				createCompound('and', [
					createAtom('outcomes', 'above', 0),
					createAtom('required', 'above', 0),
				]),
			],
			createAtom('aimed', 'equals', true),
		),
		createRule('proven', [createAtom('proofs', 'above', 0)], createAtom('proven', 'equals', true)),
		createRule(
			'disjoint',
			[createAtom('overlaps', 'equals', 0)],
			createAtom('disjoint', 'equals', true),
		),
		createRule(
			'granted',
			[createAtom('ungranted', 'equals', 0)],
			createAtom('granted', 'equals', true),
		),
		createRule(
			'single',
			[createAtom('sentences', 'equals', 1)],
			createAtom('single', 'equals', true),
		),
	]
	return createLogicalDefinition(GATE_ID, 'Brief readiness', [
		...readiness,
		createRule(
			'ready',
			[
				createCompound(
					'and',
					readiness.map((entry) => createAtom(entry.id, 'equals', true)),
				),
			],
			createAtom('ready', 'equals', true),
		),
	])
}

/**
 * Lists the readiness rules a brief fails, computed directly from its own measures.
 *
 * @remarks
 * The gate's decision, in code. `buildGateDefinition()` states the same rules as data for a
 * reasoner to narrate, and a narration is not a decision: `BriefCompilerOptions.reason` lets a
 * caller supply the engine, and an engine that answers "met" to everything would otherwise
 * emit a brief with no proofs. `compile` refuses on THIS and keeps the verdict for its
 * trace, so a supplied engine can add detail and never remove a refusal.
 *
 * The data and the code must agree. `tests/src/core/helpers.test.ts` drives both over one
 * value set, which is what stops them from drifting apart.
 *
 * @param source - The brief to measure.
 * @returns The unmet rule ids, in gate order; empty when the brief is ready.
 *
 * @example
 * ```ts
 * import {
 * 	buildBrief,
 * 	buildDirective,
 * 	buildOutcome,
 * 	buildProof,
 * 	findUnmetRules,
 * } from '@orkestrel/brief'
 *
 * findUnmetRules(buildBrief(buildDirective('plan', 'ops', 'Plan the release.'))) // ['aimed', 'proven']
 * findUnmetRules(
 * 	buildBrief(buildDirective('plan', 'ops', 'Plan the release.'), {
 * 		outcomes: [buildOutcome(1, 'shipped')],
 * 		proofs: [buildProof('x', 'npm test')],
 * 	}),
 * ) // []
 * ```
 */
export function findUnmetRules(source: Brief): readonly string[] {
	const unready: string[] = []
	if (findBlockingGaps(source).length !== 0) unready.push('specified')
	if (
		source.outcomes.length === 0 ||
		source.outcomes.filter((entry) => entry.required).length === 0
	)
		unready.push('aimed')
	if (source.proofs.length === 0) unready.push('proven')
	if (findManifestOverlaps(source).length !== 0) unready.push('disjoint')
	if (findUngrantedAuthority(source).length !== 0) unready.push('granted')
	if (countSentences(source.directive.statement) !== 1) unready.push('single')
	return unready
}

/**
 * Counts the sentences a statement holds.
 *
 * @remarks
 * A terminator run (`.`, `!`, `?`) followed by whitespace or the end of the text closes one
 * sentence, and a trailing run with no terminator closes one more.
 *
 * LIMIT, stated because it decides a gate: an embedded abbreviation reads as a boundary, so
 * `'Ask Dr. Smith'` and `'Compare React vs. Vue'` count TWO and the `single` rule refuses
 * them. Rewrite the statement without the abbreviation — a brief's statement is one
 * imperative sentence naming the object of the work, and it rarely needs one.
 *
 * This is inherent rather than unfinished. Separating `'Dr.'` from a real boundary needs a
 * lexicon or a heuristic over capitalisation and word length, and a heuristic gets a
 * different set of statements wrong — quietly, in the direction of letting a genuinely
 * compound statement through, which is the failure this rule exists to prevent. `validateBrief`
 * therefore reports the count and lets the author judge, rather than guessing at intent.
 *
 * @param statement - The statement to measure.
 * @returns The sentence count; `0` for empty or whitespace-only text.
 *
 * @example
 * ```ts
 * import { countSentences } from '@orkestrel/brief'
 *
 * countSentences('Refactor useForm to native APIs.') // 1
 * countSentences('Refactor useForm. Then update the tests') // 2 — the tail counts
 * countSentences('Ask Dr. Smith') // 2 — an abbreviation reads as a boundary
 * countSentences('') // 0
 * ```
 */
export function countSentences(statement: string): number {
	const text = collapseWhitespace(statement)
	if (text.length === 0) return 0
	const matches = text.match(/[.!?]+(?=\s|$)/gu)
	if (matches === null) return 1
	// A trailing run with no terminator is a sentence too. Counting terminators alone made
	// "Do one thing. Then another" read as ONE, so a genuinely compound statement passed the
	// `single` gate rule whenever its last sentence was unterminated — which is most of the
	// time, because people drop the final period.
	return /[.!?]$/u.test(text) ? matches.length : matches.length + 1
}

/**
 * Lists the gaps that block emission.
 *
 * @remarks
 * A non-empty result means the gate must fail closed: a blocking gap has no safe default, so
 * the compile yields a visible incomplete `Briefing` carrying the questions instead of a brief.
 *
 * @param source - The brief to inspect.
 * @returns Every gap carrying `blocking: true`, in declaration order.
 *
 * @example
 * ```ts
 * import { buildBrief, buildDirective, buildGap, findBlockingGaps } from '@orkestrel/brief'
 *
 * const draft = buildBrief(buildDirective('plan', 'ops', 'Plan the release.'), {
 * 	gaps: [buildGap('output', 'Diff or files?', { blocking: true })],
 * })
 * findBlockingGaps(draft).length // 1
 * ```
 */
export function findBlockingGaps(source: Brief): readonly Gap[] {
	return source.gaps.filter((entry) => entry.blocking)
}

/**
 * Lists the authority paths the manifest never grants access to.
 *
 * @remarks
 * An authority the executor cannot open is an instruction it cannot follow, so every ranked
 * path must appear in `read`, `edit`, or `locked`. Those are the grants: `locked` is a
 * grant, because read-only is exactly what obeying a file requires.
 *
 * This subsumes the narrower question of an authority sitting in `forbidden`. The partitions
 * are disjoint — `findManifestOverlaps` and the `disjoint` rule enforce it — so a forbidden
 * path is in none of the grants and is reported here. An authority named in NO partition at
 * all is reported for the same reason, and that is the case a forbidden-only check misses
 * entirely: the brief never says the executor may open what it must obey.
 *
 * Paths are compared as EXACT strings, matching `findManifestOverlaps`. A glob is never
 * expanded, so `read: 'guides/**'` does not grant `authority: 'guides/brief.md'`. State a
 * grant as the same literal path the authority carries.
 *
 * @param source - The brief to inspect.
 * @returns Each ungranted authority path once, in authority order; empty when all are granted.
 *
 * @example
 * ```ts
 * import {
 * 	buildBrief,
 * 	buildDirective,
 * 	buildManifest,
 * 	buildReference,
 * 	findUngrantedAuthority,
 * } from '@orkestrel/brief'
 *
 * const draft = buildBrief(buildDirective('debug', 'code', 'Fix the leak.'), {
 * 	authority: [buildReference('AGENTS.md', 'project law')],
 * 	manifest: buildManifest(),
 * })
 * findUngrantedAuthority(draft) // ['AGENTS.md'] — ranked, but no partition opens it
 * ```
 */
export function findUngrantedAuthority(source: Brief): readonly string[] {
	const granted = new Set(
		[...source.manifest.read, ...source.manifest.edit, ...source.manifest.locked].map(
			(entry) => entry.path,
		),
	)
	const ungranted: string[] = []
	for (const path of new Set(source.authority.map((entry) => entry.path))) {
		if (!granted.has(path)) ungranted.push(path)
	}
	return ungranted
}

/**
 * Lists the paths appearing in more than one manifest partition.
 *
 * @remarks
 * Duplicates WITHIN one partition are not an overlap; the partitions must be
 * mutually disjoint, which is what `validateBrief` errors on.
 *
 * Paths are compared as EXACT strings. A glob is never expanded, so `edit: 'app/file.ts'`
 * and `forbidden: 'app/**'` are not reported as an overlap even though a walker would place
 * one inside the other. Disjointness here is a property of the written paths.
 *
 * @param source - The brief to inspect.
 * @returns Each overlapping path once, in first-seen partition order.
 *
 * @example
 * ```ts
 * import {
 * 	buildBrief,
 * 	buildDirective,
 * 	buildManifest,
 * 	buildReference,
 * 	findManifestOverlaps,
 * } from '@orkestrel/brief'
 *
 * const draft = buildBrief(buildDirective('debug', 'code', 'Fix the leak.'), {
 * 	manifest: buildManifest({
 * 		edit: [buildReference('src/core/BriefCompiler.ts', 'the leaking pipeline')],
 * 		locked: [buildReference('src/core/BriefCompiler.ts', 'the published contract')],
 * 	}),
 * })
 * findManifestOverlaps(draft) // ['src/core/BriefCompiler.ts']
 * ```
 */
export function findManifestOverlaps(source: Brief): readonly string[] {
	const partitions: ReadonlyArray<readonly Reference[]> = [
		source.manifest.read,
		source.manifest.edit,
		source.manifest.locked,
		source.manifest.forbidden,
	]
	const groups = Map.groupBy(
		partitions.flatMap((partition) => [...new Set(partition.map((entry) => entry.path))]),
		(path) => path,
	)
	return [...groups].filter(([, entries]) => entries.length > 1).map(([path]) => path)
}

/**
 * Lists the open gaps with no assumption to stand on.
 *
 * @remarks
 * The discipline is exactly one recorded assumption per open gap, so the open gaps past
 * the assumption count are the unpaired ones. A blocking gap is never unpaired — it is
 * a question, not something to assume around.
 *
 * @param source - The brief to inspect.
 * @returns The surplus open gaps, in declaration order.
 *
 * @example
 * ```ts
 * import { buildBrief, buildDirective, buildGap, findUnpairedGaps } from '@orkestrel/brief'
 *
 * const draft = buildBrief(buildDirective('plan', 'ops', 'Plan the release.'), {
 * 	gaps: [buildGap('rules', 'Keep the wording?'), buildGap('output', 'Diff or files?')],
 * 	assumptions: ['Wording is preserved.'],
 * })
 * findUnpairedGaps(draft).length // 1
 * ```
 */
export function findUnpairedGaps(source: Brief): readonly Gap[] {
	return source.gaps.filter((entry) => !entry.blocking).slice(source.assumptions.length)
}

/**
 * Projects a brief into the reasons `Subject` of readiness measures the gate reads.
 *
 * @param source - The brief to measure.
 * @returns A flat record of counts plus the directive's vocabulary values.
 *
 * @example
 * ```ts
 * import { briefToSubject, buildBrief, buildDirective, buildProof } from '@orkestrel/brief'
 *
 * briefToSubject(buildBrief(buildDirective('test', 'code', 'Cover the gate.'), { proofs: [buildProof('x', 'y')] }))
 * // { operation: 'test', domain: 'code', sentences: 1, proofs: 1, … }
 * ```
 */
export function briefToSubject(source: Brief): Subject {
	return {
		operation: source.directive.operation,
		domain: source.directive.domain,
		sentences: countSentences(source.directive.statement),
		authority: source.authority.length,
		gaps: source.gaps.length,
		blocking: findBlockingGaps(source).length,
		unpaired: findUnpairedGaps(source).length,
		outcomes: source.outcomes.length,
		required: source.outcomes.filter((entry) => entry.required).length,
		proofs: source.proofs.length,
		reads: source.manifest.read.length,
		edits: source.manifest.edit.length,
		locks: source.manifest.locked.length,
		bans: source.manifest.forbidden.length,
		overlaps: findManifestOverlaps(source).length,
		ungranted: findUngrantedAuthority(source).length,
		risks: source.risks.length,
		examples: source.examples.length,
	}
}

/**
 * Runs the semantic pass over an already-shape-valid brief.
 *
 * @remarks
 * ERRORS are the structural violations no assumption can paper over: a manifest
 * overlap, an authority no partition grants access to, an empty `proofs` list, and a
 * statement that is not exactly one sentence.
 * WARNINGS are runnable but suspicious: duplicate outcome ranks, an unpaired open gap,
 * and an optional outcome ranked ahead of a required one. Never throws.
 *
 * @param source - The brief to inspect.
 * @returns A reasons `ReasonValidationResult`; `valid` exactly when `errors` is empty.
 *
 * @example
 * ```ts
 * import { buildBrief, buildDirective, buildProof, validateBrief } from '@orkestrel/brief'
 *
 * validateBrief(buildBrief(buildDirective('plan', 'ops', 'Plan the release.'))) // valid: false — no proofs
 * validateBrief(
 * 	buildBrief(buildDirective('plan', 'ops', 'Plan the release.'), { proofs: [buildProof('ok', 'npm test')] }),
 * ) // valid: true
 * ```
 */
export function validateBrief(source: Brief): ReasonValidationResult {
	const errors: string[] = []
	const warnings: string[] = []

	for (const path of findManifestOverlaps(source)) {
		errors.push(`Path "${path}" appears in more than one manifest partition`)
	}
	for (const path of findUngrantedAuthority(source)) {
		errors.push(
			`Authority "${path}" is in no manifest partition that grants access — the executor cannot obey what it cannot open`,
		)
	}
	if (source.proofs.length === 0) {
		errors.push('Brief records no proof — nothing can settle "done"')
	}
	const sentences = countSentences(source.directive.statement)
	if (sentences !== 1) {
		errors.push(
			`Statement holds ${String(sentences)} sentences — a compound statement is two briefs`,
		)
	}

	// One rank read per outcome, so a getter's answer cannot depend on how often the census reads it.
	const ranks = Map.groupBy(
		Array.from(source.outcomes, (entry) => entry.rank),
		(rank) => rank,
	)
	for (const [rank, group] of ranks) {
		if (group.length > 1) {
			warnings.push(`Outcome rank ${String(rank)} is used ${String(group.length)} times`)
		}
	}
	for (const entry of findUnpairedGaps(source)) {
		warnings.push(`Open gap "${entry.field}" has no paired assumption`)
	}
	const required = source.outcomes.filter((entry) => entry.required).map((entry) => entry.rank)
	if (required.length > 0) {
		const floor = Math.min(...required)
		for (const entry of source.outcomes) {
			if (!entry.required && entry.rank < floor) {
				warnings.push(
					`Outcome ${String(entry.rank)} is optional but outranks every required outcome`,
				)
			}
		}
	}

	return { valid: errors.length === 0, errors, warnings }
}

/**
 * Computes the canonical structural digest of a brief's content.
 *
 * @remarks
 * `trace` and `hash` are stripped before digesting, so the value is the identity of what
 * the brief SAYS rather than of a particular pinning. Deterministic across runs — the
 * same interprets `digestValue` the fleet uses everywhere else.
 *
 * @param source - The brief to digest.
 * @returns An eight-hex-digit digest.
 *
 * @example
 * ```ts
 * import { briefToHash, buildBrief, buildDirective, pinBrief } from '@orkestrel/brief'
 *
 * const draft = buildBrief(buildDirective('plan', 'ops', 'Plan the release.'))
 * briefToHash(draft) === briefToHash(pinBrief(draft)) // true — pinning does not move it
 * ```
 */
export function briefToHash(source: Brief): string {
	return digestValue(briefToContent(source))
}

/**
 * Renders the canonical text of exactly what a brief's hash describes.
 *
 * @remarks
 * `trace` and `hash` are stripped, then interprets `canonicalize` renders the rest in a
 * key-order-stable form. Two briefs with the same hash are the same brief only when this
 * text matches — the digest is eight hex digits, so hash equality alone is not identity.
 *
 * @param source - The brief to render.
 * @returns The canonical content text.
 *
 * @example
 * ```ts
 * import { briefToContent, buildBrief, buildDirective, pinBrief } from '@orkestrel/brief'
 *
 * const draft = buildBrief(buildDirective('plan', 'ops', 'Plan the release.'))
 * briefToContent(draft) === briefToContent(pinBrief(draft)) // true — pinning adds no content
 * ```
 */
export function briefToContent(source: Brief): string {
	const { trace: _trace, hash: _hash, ...content } = source
	return canonicalize(content)
}

/**
 * Freezes a value and everything reachable from it.
 *
 * @remarks
 * `Object.freeze` is SHALLOW, so freezing a record leaves every nested array and object
 * writable. A `Briefing` is documented as a replayable record, and a shallow freeze let a
 * consumer rewrite the recorded stage input after the digest describing it was already
 * sealed — the replay and its hash could disagree.
 *
 * Cycles terminate: `structuredClone` preserves them, so a naive walk would not return.
 * Delegates each branch to `freezeBranch` with the shared visited set.
 *
 * Reaches PLAIN objects and arrays, which is the whole of a `Brief` — it is JSON-serializable
 * by contract. A `Map`, `Set`, or typed array is frozen as an object and its CONTENTS are left
 * writable, and `Object.isFrozen` reports `true` for it either way. Nothing this package
 * produces contains one; the limit lands on a caller freezing their own value.
 *
 * @param value - The value to freeze in place; returned for convenience.
 * @returns The same value, deeply frozen.
 *
 * @example
 * ```ts
 * import { freezeDeep } from '@orkestrel/brief'
 *
 * const owned = freezeDeep({ outcomes: [{ rank: 1 }] })
 * Object.isFrozen(owned.outcomes) // true — the nested array too
 * ```
 */
export function freezeDeep<T>(value: T): T {
	return freezeBranch(value, new WeakSet())
}

/**
 * Freezes one branch of a value graph, skipping what the visited set already holds.
 *
 * @param value - The branch to freeze.
 * @param seen - The objects already frozen on this walk; what makes a cycle terminate.
 * @returns The same branch, frozen.
 *
 * @example
 * ```ts
 * import { freezeBranch } from '@orkestrel/brief'
 *
 * freezeBranch({ a: [1] }, new WeakSet()) // frozen, one level of nesting included
 * ```
 */
export function freezeBranch<T>(value: T, seen: WeakSet<object>): T {
	if (!isObject(value)) return value
	if (seen.has(value)) return value
	seen.add(value)
	Object.freeze(value)
	for (const nested of Object.values(value)) freezeBranch(nested, seen)
	return value
}

/**
 * Narrows unknown data to a `Brief`, throwing when it is off-contract.
 *
 * @remarks
 * The throwing half of the intake pair: this returns its argument by IDENTITY after the
 * guard passes, while `parseBrief` returns `undefined` for bad input. It constructs
 * nothing, so it is an assertion rather than a factory. Reserve it for programmer-error
 * contexts where invalidity is a bug.
 *
 * Intake NARROWS, and transfers no ownership. What comes back is the caller's own object,
 * so a member carried on an accessor can answer this guard one way and a later reader
 * another. The division is deliberate: the borrowed-engine law governs values this package
 * pulls across a seam it called, and a value handed in at the door stays the caller's.
 * `snapshotBrief` is the ownership door, and `pinBrief`, `BriefManager`, `briefToMarkdown`,
 * `briefToGoal`, and `briefToDispatch` take it. `briefToSubject`, `briefToContent`, and
 * `briefToTrace` read the value they are handed instead, so a caller reaching one of those
 * directly owns that reading. Pass `assertBrief` a value you already own.
 *
 * @param value - The candidate brief value.
 * @returns The same value, narrowed to satisfy {@link Brief}.
 * @throws {@link BriefError} `INVALID` when `value` fails `isBrief`.
 *
 * @example
 * ```ts
 * import { assertBrief, buildBrief, buildDirective, buildProof } from '@orkestrel/brief'
 *
 * assertBrief(buildBrief(buildDirective('plan', 'ops', 'Plan the release.'), { proofs: [buildProof('x', 'y')] }))
 * assertBrief({ directive: { operation: 'plan', domain: 'ops', statement: 'x.' } }) // throws INVALID
 * ```
 */
export function assertBrief(value: unknown): Brief {
	if (!isBrief(value)) {
		throw new BriefError('INVALID', 'Brief failed the exact-record contract', { field: 'brief' })
	}
	return value
}

/**
 * Returns a fresh brief with `trace` and `hash` derived from its own content.
 *
 * @remarks
 * Deterministic: no clock, no randomness, no run-specific data. Any existing `trace` /
 * `hash` is stripped before the digest, so pinning is idempotent and a re-pin of unchanged
 * content produces the same hash.
 *
 * The snapshot is taken FIRST, before any member is read, so an untrusted input whose getters
 * throw surfaces as this package's coded error rather than as whatever it threw.
 *
 * @param source - The brief to pin.
 * @returns A fresh, pinned, deeply frozen `Brief`.
 * @throws {@link BriefError} `INVALID` when the brief carries data JSON cannot express.
 *
 * @example
 * ```ts
 * import { buildBrief, buildDirective, pinBrief } from '@orkestrel/brief'
 *
 * const pinned = pinBrief(buildBrief(buildDirective('document', 'writing', 'Write the brief guide.')))
 * pinned.hash // an 8-hex-digit structural digest
 * pinned.trace // 'document/writing · outcomes:0 · gaps:0/0 · proofs:0'
 * ```
 */
export function pinBrief(source: Brief): Brief {
	const owned = snapshotBrief(source)
	const { trace: _trace, hash: _hash, ...content } = owned
	const pinned: Brief = {
		...content,
		trace: briefToTrace(owned),
		hash: briefToHash(owned),
	}
	Object.setPrototypeOf(pinned, null)
	return Object.freeze(pinned)
}

/**
 * Renders the one-line census `pinBrief` stamps onto a brief.
 *
 * @remarks
 * Extracted so it has ONE implementation. `pinBrief` derives it and `BriefManager` re-derives
 * it to reconcile an inbound brief's own `trace` against its content — an inbound `trace` is
 * shape-checked rather than verified, and it is the line `briefToMarkdown` prints at the top
 * of the executor's prompt, so a stale one misdescribes the brief where it is most read.
 *
 * @param source - The brief to describe.
 * @returns The census line: operation/domain, outcomes, blocking-over-total gaps, proofs.
 *
 * @example
 * ```ts
 * import { briefToTrace, buildBrief, buildDirective } from '@orkestrel/brief'
 *
 * briefToTrace(buildBrief(buildDirective('document', 'writing', 'Write the guide.')))
 * // 'document/writing · outcomes:0 · gaps:0/0 · proofs:0'
 * ```
 */
export function briefToTrace(source: Brief): string {
	return [
		`${source.directive.operation}/${source.directive.domain}`,
		`outcomes:${String(source.outcomes.length)}`,
		`gaps:${String(findBlockingGaps(source).length)}/${String(source.gaps.length)}`,
		`proofs:${String(source.proofs.length)}`,
	].join(' · ')
}

/**
 * Renders one exemplar as markdown lines.
 *
 * @remarks
 * An `Example`'s two sides are the only brief members permitted to span lines, so a
 * single-line pair renders as one row and a multi-line pair renders as a fenced block.
 * Fencing is what stops the one permissive field from fabricating a heading.
 *
 * @param entry - The exemplar to render.
 * @returns The markdown lines, without a trailing blank.
 *
 * @example
 * ```ts
 * import { buildExample, exampleToLines } from '@orkestrel/brief'
 *
 * exampleToLines(buildExample('<input required>', 'el.validity')) // ['- ` <input required> ` → ` el.validity `']
 * ```
 */
export function exampleToLines(entry: Example): readonly string[] {
	const note = entry.note === undefined ? '' : ` (${entry.note})`
	// The longest unbroken backtick run across both sides, so the delimiter can outrun it.
	const runs = Iterator.from(`${entry.input} ${entry.output}`.matchAll(/`+/gu)).reduce(
		(longest, match) => Math.max(longest, match[0].length),
		0,
	)
	if (!LINE_BREAK_PATTERN.test(entry.input) && !LINE_BREAK_PATTERN.test(entry.output)) {
		// The inline delimiter outruns the content too. A fixed single backtick is closed by an
		// exemplar containing one, which puts the rest of the value outside the code span.
		// CommonMark strips one leading and trailing space, so a padded span survives content
		// that begins or ends with a backtick.
		//
		// Padded, because CommonMark strips exactly one space from each end of a code span, so a
		// padded span returns the exemplar's own boundary spaces — withholding the pad deleted
		// them and silently changed the value the executor reads.
		//
		// The one exception is a side that is ENTIRELY spaces: CommonMark strips a fully-blank
		// span to nothing rather than one space from each end, so padding inflates it while
		// withholding the pad renders it exactly. Decided per side, because one side being blank
		// says nothing about the other.
		const tick = '`'.repeat(runs + 1)
		const inputPad = BLANK_PATTERN.test(entry.input) ? '' : ' '
		const outputPad = BLANK_PATTERN.test(entry.output) ? '' : ' '
		return [
			`- ${tick}${inputPad}${entry.input}${inputPad}${tick} → ${tick}${outputPad}${entry.output}${outputPad}${tick}${note}`,
		]
	}
	// The fence must outrun the content. A fixed three-backtick fence is closed by an
	// exemplar that contains one, which puts the rest of the example back into the
	// document as structure.
	const fence = '`'.repeat(Math.max(3, runs) + 1)
	return [
		`- exemplar${note}`,
		'',
		`  ${fence}text`,
		...entry.input.split(LINE_BREAK_PATTERN).map((line) => `  ${line}`),
		`  ${fence}`,
		'',
		`  ${fence}text`,
		...entry.output.split(LINE_BREAK_PATTERN).map((line) => `  ${line}`),
		`  ${fence}`,
	]
}

/**
 * Projects a brief into the copy-ready agent prompt.
 *
 * @remarks
 * Sections render in authority order, so the executor meets what wins a conflict before what
 * it may touch. Paths are referenced, never inlined — the executor retrieves them. An empty
 * section is omitted entirely, so the rendering carries no filler an executor must read past.
 *
 * @param input - The brief to render.
 * @returns The markdown prompt.
 *
 * @example
 * ```ts
 * import { briefToMarkdown, buildBrief, buildDirective } from '@orkestrel/brief'
 *
 * briefToMarkdown(buildBrief(buildDirective('review', 'code', 'Review the gate rules.')))
 * // '# Brief: Review the gate rules.\n\nreview · code\n\n## Output\n\n- format: markdown\n'
 * ```
 */
export function briefToMarkdown(input: Brief): string {
	const source = snapshotBrief(input)
	const lines: string[] = [`# Brief: ${source.directive.statement}`, '']
	lines.push(`${source.directive.operation} · ${source.directive.domain}`, '')
	if (source.trace !== undefined) lines.push(`Trace: ${source.trace}`, '')
	if (source.hash !== undefined) lines.push(`Hash: ${source.hash}`, '')

	if (source.authority.length > 0) {
		lines.push('## Authority (ranked)', '')
		lines.push(
			...source.authority.map(
				(entry, index) => `${String(index + 1)}. ${entry.path} — ${entry.note}`,
			),
		)
		lines.push('')
	}

	const partitions: ReadonlyArray<readonly [string, readonly Reference[]]> = [
		['Read', source.manifest.read],
		['Edit', source.manifest.edit],
		['Locked', source.manifest.locked],
		['Forbidden', source.manifest.forbidden],
	]
	if (partitions.some((partition) => partition[1].length > 0)) {
		lines.push('## Manifest', '')
		lines.push(
			...partitions.flatMap(([heading, entries]) =>
				entries.length === 0
					? []
					: [
							`### ${heading}`,
							'',
							...entries.map((entry) => `- ${entry.path} — ${entry.note}`),
							'',
						],
			),
		)
	}

	if (source.outcomes.length > 0) {
		lines.push('## Outcomes', '')
		lines.push(
			...source.outcomes.map(
				(entry) =>
					`${String(entry.rank)}. ${entry.text}${entry.required ? ' (required)' : ' (optional)'}`,
			),
		)
		lines.push('')
	}

	const prose: ReadonlyArray<readonly [string, readonly string[]]> = [
		['Rules', source.rules],
		['Invariants', source.invariants],
		['Assumptions', source.assumptions],
	]
	lines.push(
		...prose.flatMap(([heading, entries]) =>
			entries.length === 0
				? []
				: [`## ${heading}`, '', ...entries.map((entry) => `- ${entry}`), ''],
		),
	)

	if (source.givens.length > 0) {
		lines.push('## Givens', '')
		lines.push(
			...source.givens.map((entry) => `- ${entry.category} · ${entry.name}: ${entry.value}`),
		)
		lines.push('')
	}

	if (source.examples.length > 0) {
		lines.push('## Examples', '')
		lines.push(...source.examples.flatMap((entry) => exampleToLines(entry)))
		lines.push('')
	}

	if (source.citations.length > 0) {
		lines.push('## Citations (trust order)', '')
		lines.push(
			...source.citations.map(
				(entry, index) => `${String(index + 1)}. ${entry.name} — ${entry.note} — ${entry.url}`,
			),
		)
		lines.push('')
	}

	if (source.gaps.length > 0) {
		lines.push('## Gaps', '')
		lines.push(
			...source.gaps.map((entry) => {
				const mark = entry.blocking ? 'blocking' : 'open'
				const candidates =
					entry.candidates === undefined ? '' : ` (candidates: ${entry.candidates.join(', ')})`
				return `- [${mark}] ${entry.field}: ${entry.question}${candidates}`
			}),
		)
		lines.push('')
	}

	if (source.risks.length > 0) {
		lines.push('## Risks', '')
		lines.push(
			...source.risks.map((entry) => `- ${entry.severity}: ${entry.text} — ${entry.mitigation}`),
		)
		lines.push('')
	}

	lines.push('## Output', '', `- format: ${source.output.format}`)
	const refinements: ReadonlyArray<readonly [string, readonly string[] | undefined]> = [
		['sections', source.output.sections],
		['include', source.output.include],
		['exclude', source.output.exclude],
	]
	lines.push(
		...refinements.flatMap(([label, entries]) =>
			entries === undefined || entries.length === 0 ? [] : [`- ${label}: ${entries.join(', ')}`],
		),
	)
	lines.push('')

	if (source.proofs.length > 0) {
		lines.push('## Proofs', '')
		lines.push(...source.proofs.map((entry) => `- ${entry.text} — \`${entry.command}\``))
		lines.push('')
	}

	return lines.join('\n')
}

/**
 * Projects a brief into a `/goal` completion condition.
 *
 * @remarks
 * The proofs' commands VERBATIM plus a turn cap — the goal never adds a condition the
 * brief does not carry.
 *
 * @param input - The brief to render.
 * @param turns - The turn cap. Default: `DEFAULT_BRIEF_TURNS`.
 * @returns The one-line completion condition.
 *
 * @example
 * ```ts
 * import { briefToGoal, buildBrief, buildDirective, buildProof } from '@orkestrel/brief'
 *
 * briefToGoal(buildBrief(buildDirective('test', 'code', 'Cover the gate.'), { proofs: [buildProof('x', 'npm test')] }))
 * // 'Done when every proof passes: npm test exits 0. Cap: 16 turns.'
 * ```
 */
export function briefToGoal(input: Brief, turns: number = DEFAULT_BRIEF_TURNS): string {
	// Every projection takes ONE owned reading. A shifting `proofs` getter would otherwise let
	// this emit a command that was not in the reading the contract validated.
	const source = snapshotBrief(input)
	const conditions =
		source.proofs.length === 0
			? 'no proofs recorded'
			: source.proofs.map((entry) => `${entry.command} exits 0`).join('; ')
	return `Done when every proof passes: ${conditions}. Cap: ${String(turns)} turns.`
}

/**
 * Projects a brief into a subagent `Dispatch`.
 *
 * @remarks
 * `edit` is exactly `manifest.edit` — the owned set — so two dispatches whose `edit` sets do
 * not intersect can run concurrently under the same brief without conflict. `locked` and
 * `forbidden` cross unchanged as the do-not-touch sets.
 *
 * `authority` is exactly `brief.authority` in rank order, and it is a separate axis from the
 * permission sets rather than a further partition — a ranked path normally also appears in
 * `read` or `locked`, because the executor has to open what it obeys. It is projected as
 * paths so a machine consumer never has to parse `prompt`, which is written for a model.
 *
 * @param input - The brief to project.
 * @returns The dispatch — the rendered prompt, the ranked authority, and the path sets.
 *
 * @example
 * ```ts
 * import {
 * 	briefToDispatch,
 * 	buildBrief,
 * 	buildDirective,
 * 	buildManifest,
 * 	buildReference,
 * } from '@orkestrel/brief'
 *
 * const draft = buildBrief(buildDirective('migrate', 'code', 'Migrate the stores.'), {
 * 	authority: [buildReference('AGENTS.md', 'project law')],
 * 	manifest: buildManifest({ edit: [buildReference('src/core/stores/**', 'the legacy stores')] }),
 * })
 * briefToDispatch(draft).edit // ['src/core/stores/**']
 * briefToDispatch(draft).authority // ['AGENTS.md']
 * ```
 */
export function briefToDispatch(input: Brief): Dispatch {
	// Both halves derive from ONE owned reading of the caller's value. `briefToMarkdown`
	// snapshots again, but of `source` rather than of `input`, and re-snapshotting an owned
	// frozen record is idempotent — so the prompt and the path arrays cannot disagree. Reading
	// the CALLER's value twice is what let a shifting getter put a row in the prompt that the
	// path arrays do not contain.
	const source = snapshotBrief(input)
	return {
		prompt: briefToMarkdown(source),
		authority: source.authority.map((entry) => entry.path),
		read: source.manifest.read.map((entry) => entry.path),
		edit: source.manifest.edit.map((entry) => entry.path),
		locked: source.manifest.locked.map((entry) => entry.path),
		forbidden: source.manifest.forbidden.map((entry) => entry.path),
	}
}

/**
 * Derives one imperative statement from free text.
 *
 * @remarks
 * Whitespace collapses, the first character uppercases, and a terminator is appended
 * when the text carries none. Nothing else is invented.
 *
 * @param text - The raw request text.
 * @returns The statement, or `undefined` for empty or whitespace-only text.
 *
 * @example
 * ```ts
 * import { deriveStatement } from '@orkestrel/brief'
 *
 * deriveStatement('  clean up   useForm ') // 'Clean up useForm.'
 * deriveStatement('') // undefined
 * ```
 */
export function deriveStatement(text: string): string | undefined {
	if (text.length === 0) return undefined
	const hasLineBreak = LINE_BREAK_PATTERN.test(text)
	const start = hasLineBreak ? text.search(/\S/u) : 0
	if (start === -1) return undefined
	const slice = hasLineBreak ? text.slice(start, Math.min(text.length, start + 4096)) : text
	const lineMatch = hasLineBreak ? LINE_BREAK_PATTERN.exec(slice) : null
	const rawLine = (lineMatch === null ? slice : slice.slice(0, lineMatch.index)).trim()
	const isHeading = /^#{1,6}[ \t]+\S/u.test(rawLine)
	const headingText = isHeading
		? rawLine.replace(/^#{1,6}[ \t]+/u, '').replace(/[ \t]+#+$/u, '')
		: rawLine
	const trimmedLine = collapseWhitespace(headingText)
	if (trimmedLine.length === 0) return undefined
	const sentenceMatch = hasLineBreak || isHeading ? /[.!?]+(?=\s|$)/u.exec(trimmedLine) : null
	const candidate =
		sentenceMatch === null
			? trimmedLine
			: trimmedLine.slice(0, sentenceMatch.index + sentenceMatch[0].length)
	const capitalized = candidate.charAt(0).toUpperCase() + candidate.slice(1)
	return /[.!?]$/u.test(capitalized) ? capitalized : `${capitalized}.`
}

/**
 * Derives a `Directive` from an interprets `Intent` through the caller's vocabularies.
 *
 * @remarks
 * The vocabularies are the CALLER's policy: this maps and never guesses. An action or
 * domain the caller did not map — or mapped to an off-vocabulary value — yields
 * `undefined` rather than an invented directive. Inherited keys never resolve. `Intent.action`
 * and `Intent.domain` are optional, because `classifyIntent` leaves an unmatched axis
 * absent, and an absent axis is unmapped by definition: it yields `undefined` before
 * either vocabulary is read.
 *
 * @param intent - The classified intent from an interpret pipeline.
 * @param text - The text the statement derives from.
 * @param actions - Maps an intent action onto a closed `DirectiveOperation`.
 * @param domains - Maps an intent domain onto a closed `DirectiveDomain`.
 * @returns The derived `Directive`, or `undefined` when either side is unmapped.
 *
 * @example
 * ```ts
 * import { deriveDirective } from '@orkestrel/brief'
 *
 * const intent = { action: 'migrate', domain: 'code', confidence: 1 }
 * deriveDirective(intent, 'migrate the stores', { migrate: 'migrate' }, { code: 'code' })
 * // { operation: 'migrate', domain: 'code', statement: 'Migrate the stores.' }
 * deriveDirective(intent, 'migrate the stores', {}, { code: 'code' }) // undefined
 * ```
 */
export function deriveDirective(
	intent: Intent,
	text: string,
	actions: Readonly<Record<string, DirectiveOperation>>,
	domains: Readonly<Record<string, DirectiveDomain>>,
): Directive | undefined {
	if (intent.action === undefined || intent.domain === undefined) return undefined
	const operationDescriptor = Object.getOwnPropertyDescriptor(actions, intent.action)
	const domainDescriptor = Object.getOwnPropertyDescriptor(domains, intent.domain)
	const operation: unknown =
		operationDescriptor === undefined
			? undefined
			: 'value' in operationDescriptor
				? operationDescriptor.value
				: operationDescriptor.get === undefined
					? undefined
					: Reflect.apply(operationDescriptor.get, actions, [])
	const domain: unknown =
		domainDescriptor === undefined
			? undefined
			: 'value' in domainDescriptor
				? domainDescriptor.value
				: domainDescriptor.get === undefined
					? undefined
					: Reflect.apply(domainDescriptor.get, domains, [])
	if (!isDirectiveOperation(operation) || !isDirectiveDomain(domain)) return undefined
	const statement = deriveStatement(text)
	return statement === undefined ? undefined : buildDirective(operation, domain, statement)
}

/**
 * Derives `Given[]` from an interprets `Entity[]`.
 *
 * @remarks
 * Each entity keeps its provenance category. A nameless entity is dropped; an
 * object value renders through interprets `canonicalize`, so the text is key-order stable.
 *
 * @param entities - The entities an interpret pipeline extracted.
 * @returns One `Given` per named entity, in extraction order.
 *
 * @example
 * ```ts
 * import { deriveGivens } from '@orkestrel/brief'
 *
 * deriveGivens([
 * 	{ name: 'value', value: 3, provenance: { category: 'extracted' }, confidence: 1 },
 * ]) // [{ category: 'extracted', name: 'value', value: '3' }]
 * ```
 */
export function deriveGivens(entities: readonly Entity[]): readonly Given[] {
	return entities
		.filter((entity) => entity.name.length > 0)
		.map((entity) =>
			buildGiven(
				entity.provenance.category,
				entity.name,
				isString(entity.value)
					? entity.value
					: isObject(entity.value)
						? canonicalize(entity.value)
						: String(entity.value),
			),
		)
}

/**
 * Derives `Gap[]` from an interprets `Ambiguity[]`.
 *
 * @remarks
 * A REQUIRED ambiguity becomes a BLOCKING gap — the gate must fail closed on it. The
 * rest stay open, to be answered with a recorded assumption. An array field path flattens
 * through reasons `formatField`. The gap keeps the ambiguity's fault and question text.
 *
 * @param ambiguities - The ambiguities an interpret pipeline surfaced.
 * @returns One `Gap` per ambiguity, in surfacing order.
 *
 * @example
 * ```ts
 * import { deriveGaps } from '@orkestrel/brief'
 *
 * deriveGaps([{ field: 'output', question: 'Diff or files?', candidates: [], required: true }])
 * // [{ field: 'output', question: 'Diff or files?', blocking: true }]
 * ```
 */
export function deriveGaps(ambiguities: readonly Ambiguity[]): readonly Gap[] {
	return ambiguities.map((ambiguity) => {
		const candidates = ambiguity.candidates.filter((candidate) => candidate.length > 0)
		return buildGap(formatField(ambiguity.field), ambiguity.question, {
			blocking: ambiguity.required,
			...(ambiguity.fault === undefined ? {} : { fault: ambiguity.fault }),
			...(candidates.length === 0 ? {} : { candidates }),
		})
	})
}

/**
 * Derives a fresh, deeply frozen unpinned {@link Brief} draft by merging partial section overrides onto `base`.
 *
 * @remarks
 * Stripping `trace` and `hash` keeps the returned draft explicitly unpinned until re-gated and passed through
 * `pinBrief`, while `snapshotBrief` ensures neither `base` nor `changes` shares mutable references with the result.
 *
 * @param base - The source brief to extend.
 * @param changes - Partial authored section overrides conforming to {@link BriefExtension}.
 * @returns A fresh, deeply frozen, unpinned {@link Brief} draft.
 * @throws {@link BriefError} `INVALID` when `base` or `changes` fails contract validation.
 *
 * @example
 * ```ts
 * import { buildBrief, buildDirective, extendBrief, pinBrief } from '@orkestrel/brief'
 *
 * const pinned = pinBrief(buildBrief(buildDirective('plan', 'ops', 'Plan the release.')))
 * const extended = extendBrief(pinned, { rules: ['Verify hashes before release.'] })
 * extended.rules // ['Verify hashes before release.']
 * extended.hash // undefined
 * ```
 */
export function extendBrief(base: Brief, changes: BriefExtension): Brief {
	const owned = snapshotBrief(base)
	const captured = attempt(() => cloneJSONRecord(changes))
	const guard: Guard<BriefExtension> = recordOf(
		{
			directive: isDirective,
			authority: arrayOf(isReference),
			manifest: isManifest,
			outcomes: arrayOf(isOutcome),
			rules: arrayOf(isLine),
			invariants: arrayOf(isLine),
			givens: arrayOf(isGiven),
			examples: arrayOf(isExample),
			assumptions: arrayOf(isLine),
			citations: arrayOf(isCitation),
			gaps: arrayOf(isGap),
			risks: arrayOf(isRisk),
			output: isOutput,
			proofs: arrayOf(isProof),
		},
		true,
	)
	const patch: unknown = captured.success ? captured.value : undefined
	if (!guard(patch)) {
		throw new BriefError('INVALID', 'Brief extension failed the exact-record contract', {
			field: 'changes',
		})
	}
	const draft = buildBrief(patch.directive ?? owned.directive, {
		authority: patch.authority ?? owned.authority,
		manifest: patch.manifest ?? owned.manifest,
		outcomes: patch.outcomes ?? owned.outcomes,
		rules: patch.rules ?? owned.rules,
		invariants: patch.invariants ?? owned.invariants,
		givens: patch.givens ?? owned.givens,
		examples: patch.examples ?? owned.examples,
		assumptions: patch.assumptions ?? owned.assumptions,
		citations: patch.citations ?? owned.citations,
		gaps: patch.gaps ?? owned.gaps,
		risks: patch.risks ?? owned.risks,
		output: patch.output ?? owned.output,
		proofs: patch.proofs ?? owned.proofs,
	})
	return snapshotBrief(draft)
}
