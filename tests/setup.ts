import type { MatrixCase, MatrixSubject, MatrixValue, StateScenario } from '@orkestrel/test'
import {
	briefShape,
	buildGap,
	citationShape,
	createBriefCompiler,
	createBriefManager,
	directiveShape,
	exampleShape,
	findUnmetRules,
	gapShape,
	givenShape,
	isBrief,
	isCitation,
	isDirective,
	isExample,
	isGap,
	isGiven,
	isManifest,
	isOutcome,
	isOutput,
	isProof,
	isReference,
	isRisk,
	manifestShape,
	outcomeShape,
	outputShape,
	proofShape,
	referenceShape,
	riskShape,
	textShape,
	lineShape,
	isText,
	isLine,
} from '@src/core'
import { attempt, createContract } from '@orkestrel/contract'
import type {
	Brief,
	BriefErrorCode,
	BriefInput,
	BriefManagerInterface,
	Directive,
	Manifest,
	Outcome,
	Reference,
} from '@src/core'
import type {
	Ambiguity,
	Entity,
	FieldRecord,
	Intent,
	Interpretation,
	InterpretInterface,
	InterpretTurnOptions,
	StageFailure,
	StageRecord,
} from '@orkestrel/interpret'
import type {
	Check,
	CheckState,
	EvaluatorInterface,
	LogicalResult,
	ReasonInterface,
	ReasonRefusal,
	ReasonResult,
	RuleResult,
} from '@orkestrel/reason'
import {
	buildBrief,
	buildDirective,
	buildManifest,
	buildOutcome,
	buildProof,
	buildReference,
	isBriefError,
} from '@src/core'
import { createInterpret } from '@orkestrel/interpret'
import { numberShape, objectShape } from '@orkestrel/contract'
import { createQuantitativeDefinition, createReason } from '@orkestrel/reason'
import {
	buildMatrixSubjects,
	captureError,
	createHostileValues,
	filterMatrixDistinct,
} from '@orkestrel/test'

/** Holds the single rule result the counting and stable engines agree on for a first read. */
export const FIRST_RULE: RuleResult = Object.freeze({
	id: 'ready',
	state: 'met',
	checks: Object.freeze([]),
	premises: Object.freeze(['met'] as const),
})

/** Holds the refused rule a captured shifting verdict must retain. */
export const CAPTURED_RULE: RuleResult = Object.freeze({
	id: 'captured',
	state: 'unmet',
	checks: Object.freeze([]),
	premises: Object.freeze(['unmet'] as const),
})

/** Returns the canonical valid directive every fixture builds on. */
export function buildReadyDirective(): Directive {
	return buildDirective('refactor', 'code', 'Refactor useForm to native browser form APIs.')
}

/** Returns a manifest whose partitions are populated and disjoint. */
export function buildReadyManifest(): Manifest {
	return buildManifest({
		read: [buildReference('AGENTS.md', 'project law')],
		edit: [buildReference('src/browser/composables/useForm.ts', 'the composable being refactored')],
		locked: [buildReference('src/browser/types.ts', 'the published contract')],
		forbidden: [buildReference('app/**', 'out of scope')],
	})
}

/**
 * Returns a gate-passing brief: one sentence, a required outcome, a proof, disjoint partitions.
 * Override any section to build the near-miss a specific assertion needs.
 */
export function buildReadyBrief(overrides?: Partial<Omit<Brief, 'directive'>>): Brief {
	return buildBrief(buildReadyDirective(), {
		manifest: buildReadyManifest(),
		outcomes: [buildOutcome(1, 'useForm uses native FormData with no behavior change')],
		proofs: [buildProof('type-check and lint pass', 'npm run check')],
		...overrides,
	})
}

/** Returns a `BriefInput` the gate passes: a directive, a disjoint manifest, one outcome, one proof. */
export function buildReadyInput(): BriefInput {
	return {
		directive: buildReadyDirective(),
		manifest: buildReadyManifest(),
		outcomes: [buildOutcome(1, 'useForm uses native FormData with no behavior change')],
		proofs: [buildProof('type-check and lint pass', 'npm run check')],
	}
}

/**
 * Returns a real interpret pipeline driven by an injected extractor.
 *
 * @remarks
 * `createInterpret`'s `extractor` option is the package's own documented injection seam,
 * so nothing project-owned is replaced. Pass `matched: false` to register no recipe,
 * which is how the pipeline raises its own required ambiguity.
 */
export function buildInterpret(
	action: string,
	domain: string,
	matched: boolean,
): InterpretInterface {
	return createInterpret({
		extractor: {
			extract: () => ({ intent: { action, domain, confidence: 1 }, numbers: [3] }),
		},
		recipes: matched
			? [
					{
						id: 'migration',
						name: 'Migration',
						domain,
						intents: [action],
						mappings: [{ entity: 'count', aliases: ['stores'], field: 'count' }],
						shape: objectShape({ count: numberShape() }),
						computations: [],
						definition: createQuantitativeDefinition('migration', 'Migration', []),
					},
				]
			: [],
	})
}

/**
 * Returns an interpret engine whose `interpret` throws, for driving the `interpret`
 * stage's failure.
 *
 * @remarks
 * A boundary stub, not a fake: every other member delegates to a REAL `createInterpret`
 * instance, so nothing project-owned is reimplemented. Only the one method under test is
 * scripted.
 *
 * A throwing extractor does not reach `BriefCompiler` — `@orkestrel/interpret` contains its
 * own stage failures and returns a degraded `Interpretation` rather than throwing. So
 * `INTERPRET_FAILED` is reachable only through a FOREIGN `InterpretInterface`, which
 * `BriefCompilerOptions.interpret` publishes as a seam. This is that caller.
 */
export function buildFailingInterpret(): InterpretInterface {
	const real = createInterpret()
	return {
		get emitter() {
			return real.emitter
		},
		get narrator() {
			return real.narrator
		},
		interpret: () => {
			throw new Error('the interpret engine failed')
		},
		add: (recipe) => {
			real.add(recipe)
		},
		// `remove` is an overload set, which an object literal cannot restate: an arrow
		// delegating to all three arms returns `boolean | void` and matches no arm. A bound
		// reference carries the whole set and keeps the real engine as its receiver.
		remove: real.remove.bind(real),
		recipe: (id) => real.recipe(id),
		recipes: () => real.recipes(),
		describe: (definition) => real.describe(definition),
		narrate: real.narrate.bind(real),
		amend: real.amend.bind(real),
		destroy: () => {
			real.destroy()
		},
	}
}

class DelegatingInterpret implements InterpretInterface {
	readonly #real: InterpretInterface
	readonly #handleSingle: (text: string, options?: InterpretTurnOptions) => Interpretation
	readonly #handleBatch:
		| ((texts: readonly string[], options?: InterpretTurnOptions) => readonly Interpretation[])
		| undefined

	constructor(
		real: InterpretInterface,
		handleSingle: (text: string, options?: InterpretTurnOptions) => Interpretation,
		handleBatch?: (
			texts: readonly string[],
			options?: InterpretTurnOptions,
		) => readonly Interpretation[],
	) {
		this.#real = real
		this.#handleSingle = handleSingle
		this.#handleBatch = handleBatch
	}

	get emitter() {
		return this.#real.emitter
	}

	get narrator() {
		return this.#real.narrator
	}

	interpret(texts: readonly string[], options?: InterpretTurnOptions): readonly Interpretation[]
	interpret(text: string, options?: InterpretTurnOptions): Interpretation
	interpret(
		input: string | readonly string[],
		options?: InterpretTurnOptions,
	): Interpretation | readonly Interpretation[] {
		if (typeof input === 'string') return this.#handleSingle(input, options)
		if (this.#handleBatch !== undefined) return this.#handleBatch(input, options)
		return input.map((segment) => this.#handleSingle(segment, options))
	}

	add(recipe: Parameters<InterpretInterface['add']>[0]): void {
		this.#real.add(recipe)
	}

	remove(ids: readonly string[]): boolean
	remove(id: string): boolean
	remove(): void
	remove(idOrIds?: string | readonly string[]): boolean | void {
		if (idOrIds === undefined) return this.#real.remove()
		if (typeof idOrIds === 'string') return this.#real.remove(idOrIds)
		return this.#real.remove(idOrIds)
	}

	recipe(id: string) {
		return this.#real.recipe(id)
	}

	recipes() {
		return this.#real.recipes()
	}

	describe(definition: Parameters<InterpretInterface['describe']>[0]) {
		return this.#real.describe(definition)
	}

	narrate: InterpretInterface['narrate'] = (...args) =>
		Reflect.apply(this.#real.narrate, this.#real, args)

	amend: InterpretInterface['amend'] = (...args) =>
		Reflect.apply(this.#real.amend, this.#real, args)

	destroy(): void {
		this.#real.destroy()
	}
}

/** Returns a delegating interpret engine whose single or batch interpretation handlers are overridden. */
export function buildDelegatingInterpret(
	real: InterpretInterface,
	handleSingle: (text: string, options?: InterpretTurnOptions) => Interpretation,
	handleBatch?: (
		texts: readonly string[],
		options?: InterpretTurnOptions,
	) => readonly Interpretation[],
): InterpretInterface {
	return new DelegatingInterpret(real, handleSingle, handleBatch)
}

/**
 * Returns an interpret engine whose entity carries whatever value the caller names.
 *
 * @remarks
 * A boundary stub: every member delegates to a REAL `createInterpret`, and only the returned
 * `Interpretation` is decorated. `Entity.value` is declared `unknown` by
 * `@orkestrel/interpret`, so a function or a class instance is a CONFORMING value — which is
 * the point. It also always raises one required ambiguity, so a brief built from it is
 * genuinely under-specified and the gate must refuse it.
 *
 * @param value - The entity value to carry; pass a non-JSON value to drive the ownership
 *   boundary's clone fallback.
 */
export function buildForeignInterpret(value: unknown): InterpretInterface {
	const real = createInterpret({
		extractor: {
			extract: () => ({
				intent: { action: 'migrate', domain: 'code', confidence: 1 },
				numbers: [],
			}),
		},
	})
	return new DelegatingInterpret(real, (text, options) => ({
		...real.interpret(text, options),
		entities: [{ name: 'callback', value, provenance: { category: 'computed' }, confidence: 1 }],
		ambiguities: [{ field: 'output', question: 'Diff or files?', candidates: [], required: true }],
	}))
}

/**
 * Implements a conforming `Interpretation` carried entirely by prototype getters — the
 * class satisfies the interface, and `structuredClone` keeps own members only, so the
 * compiler's ownership copy arrives with every member missing. The vector the
 * interpret-stage guard exists for: type-valid at the engine, malformed after the clone.
 */
export class AccessorInterpretation {
	get text(): string {
		return 'migrate the stores'
	}

	get normalized(): string {
		return 'migrate the stores'
	}

	get intent(): Intent {
		return { action: 'migrate', domain: 'code', confidence: 1 }
	}

	get entities(): readonly Entity[] {
		return []
	}

	get mappings(): readonly FieldRecord[] {
		return []
	}

	get ambiguities(): readonly Ambiguity[] {
		return []
	}

	get prompt(): string {
		return ''
	}

	get stages(): readonly StageRecord[] {
		return []
	}

	get failures(): readonly StageFailure[] {
		return []
	}

	get repairs(): readonly [] {
		return []
	}
	get defaulted(): readonly [] {
		return []
	}

	get confidence(): number {
		return 1
	}

	get digest(): string {
		return 'accessor'
	}
}

/**
 * Implements a conforming supplied interpretation whose prototype getters change after
 * their first read. The compiler must draft from one captured view rather than guard one
 * reading and draft another.
 */
export class ShiftingAccessorInterpretation implements Interpretation {
	#text = 0
	#intent = 0
	#entities = 0
	#digest = 0

	get text(): string {
		this.#text += 1
		return this.#text === 1 ? 'migrate the captured stores' : 'audit the forged stores'
	}

	get normalized(): string {
		return 'migrate the captured stores'
	}

	get intent(): Intent {
		this.#intent += 1
		return this.#intent === 1
			? { action: 'migrate', domain: 'code', confidence: 1 }
			: { action: 'audit', domain: 'ops', confidence: 1 }
	}

	get entities(): readonly Entity[] {
		this.#entities += 1
		return [
			{
				name: 'reading',
				value: this.#entities === 1 ? 'captured' : 'forged',
				provenance: { category: 'computed' },
				confidence: 1,
			},
		]
	}

	get mappings(): readonly FieldRecord[] {
		return []
	}

	get ambiguities(): readonly Ambiguity[] {
		return []
	}

	get prompt(): string {
		return ''
	}

	get stages(): readonly StageRecord[] {
		return []
	}

	get failures(): readonly StageFailure[] {
		return []
	}

	get repairs(): readonly [] {
		return []
	}
	get defaulted(): readonly [] {
		return []
	}

	get confidence(): number {
		return 1
	}

	get digest(): string {
		this.#digest += 1
		return this.#digest === 1 ? 'captured' : 'forged'
	}
}

/**
 * Implements a conforming engine interpretation with shifting prototype getters and a
 * function-valued `Entity.value`. The entity member forces the clone fallback and names
 * the retained leaf.
 */
export class ShiftingForeignInterpretation implements Interpretation {
	#text = 0
	#intent = 0
	#digest = 0
	readonly entities: readonly Entity[] = Object.freeze([
		Object.freeze({
			name: 'callback',
			value: Math.max,
			provenance: Object.freeze({ category: 'computed' }),
			confidence: 1,
		}),
	])

	get text(): string {
		this.#text += 1
		return this.#text === 1 ? 'migrate the captured stores' : 'audit the forged stores'
	}

	get normalized(): string {
		return 'migrate the captured stores'
	}

	get intent(): Intent {
		this.#intent += 1
		return this.#intent === 1
			? { action: 'migrate', domain: 'code', confidence: 1 }
			: { action: 'audit', domain: 'ops', confidence: 1 }
	}

	get mappings(): readonly FieldRecord[] {
		return []
	}

	get ambiguities(): readonly Ambiguity[] {
		return []
	}

	get prompt(): string {
		return ''
	}

	get stages(): readonly StageRecord[] {
		return []
	}

	get failures(): readonly StageFailure[] {
		return []
	}

	get repairs(): readonly [] {
		return []
	}
	get defaulted(): readonly [] {
		return []
	}

	get confidence(): number {
		return 1
	}

	get digest(): string {
		this.#digest += 1
		return this.#digest === 1 ? 'captured' : 'forged'
	}
}

/** Returns a borrowed engine that yields the shifting function-valued interpretation. */
export function buildShiftingInterpret(): InterpretInterface {
	return new DelegatingInterpret(createInterpret(), () => new ShiftingForeignInterpretation())
}

/**
 * Returns a borrowed engine whose `interpret` yields a CONFORMING class-instance
 * `Interpretation` that the ownership clone cannot carry — see
 * {@link AccessorInterpretation}. Every other member delegates to a real engine.
 */
export function buildAccessorInterpret(): InterpretInterface {
	return new DelegatingInterpret(createInterpret(), () => new AccessorInterpretation())
}

/**
 * Values a total guard must refuse without throwing.
 *
 * @remarks
 * Spreads `@orkestrel/test`'s `createHostileValues` corpus — the self-referential record, the throwing
 * proxies and getter, the sparse array, and the rest — so a guard that walks structure or reads
 * a key naively fails here rather than in production. The scalar refusals and the null-prototype
 * record with an own `__proto__` key stay local: the corpus's null-prototype record is empty,
 * so it does not carry that control.
 */
export function buildAdversarialValues(): readonly unknown[] {
	const hostile: Record<string, unknown> = Object.create(null)
	hostile['__proto__'] = { polluted: true }
	return [
		undefined,
		null,
		0,
		Number.NaN,
		-0,
		'',
		'brief',
		true,
		[],
		[1, 2],
		{},
		...createHostileValues(),
		hostile,
		new Map(),
		new Set(),
		Symbol('brief'),
		() => undefined,
	]
}

/**
 * Reads a caught value's `BriefErrorCode` without branching at the assertion site.
 *
 * @remarks
 * Returns `undefined` for anything that is not a `BriefError`, so one unconditional
 * `expect` covers both the narrowing and the code.
 */
export function readBriefCode(error: unknown): BriefErrorCode | undefined {
	return isBriefError(error) ? error.code : undefined
}

/**
 * Returns an evaluator that reports every check met.
 *
 * @remarks
 * `createLogicalReasoner`'s `evaluator` is `@orkestrel/reason`'s own published injection
 * point, so this drives the REAL reasoner over a permissive check oracle rather than
 * replacing any project-owned behaviour. It is the engine a caller could legitimately pass
 * through `BriefCompilerOptions.reason`, and the reason readiness cannot be delegated to it.
 */
export function buildPermissiveEvaluator(): EvaluatorInterface {
	return {
		id: 'permissive',
		evaluate: (check: Check) => ({ check, state: 'met', actual: true }),
		batch: (checks: readonly Check[]) =>
			checks.map((check) => ({ check, state: 'met', actual: true })),
	}
}

/**
 * Returns a reasons engine whose verdict answers differently on every read after the first.
 *
 * @remarks
 * Registered through `createReason`'s published `reasoners` seam, so the REAL engine runs and
 * only the verdict it yields is scripted. Every member except `reasoning` is a counting
 * getter — `reasoning` cannot vary without lying about its literal type, and the other six
 * carry the property.
 *
 * Pair with `buildStableReason`, which returns each member's FIRST answer as static data. Two
 * briefings that compare equal prove `BriefCompiler` read the foreign verdict exactly once.
 */
export function buildCountingReason(): ReasonInterface {
	// One counter PER MEMBER. A single shared counter would only ever give the first member
	// read its first answer, which measures read ORDER rather than read count.
	const reads = { conclusion: 0, rules: 0, count: 0, success: 0, trace: 0, refusals: 0 }
	return createReason({
		reasoners: [
			{
				id: 'counting',
				reasoning: 'logical',
				supports: () => true,
				validate: () => ({ valid: true, errors: [], warnings: [] }),
				reason: () => ({
					reasoning: 'logical',
					faults: [],
					repairs: [],
					defaulted: [],
					get conclusion() {
						reads.conclusion += 1
						return reads.conclusion === 1 ? 'met' : 'unmet'
					},
					get rules() {
						reads.rules += 1
						return reads.rules === 1 ? [FIRST_RULE] : []
					},
					get count() {
						reads.count += 1
						return reads.count === 1 ? 1 : 99
					},
					get success() {
						reads.success += 1
						return reads.success === 1
					},
					get trace() {
						reads.trace += 1
						return reads.trace === 1 ? ['ready'] : []
					},
					get refusals() {
						reads.refusals += 1
						return reads.refusals === 1 ? [] : [{ cause: 'silent' as const }]
					},
				}),
			},
		],
	})
}

/**
 * Returns the static twin of `buildCountingReason` — each member's first answer, as plain
 * data.
 */
export function buildStableReason(): ReasonInterface {
	return createReason({
		reasoners: [
			{
				id: 'stable',
				reasoning: 'logical',
				supports: () => true,
				validate: () => ({ valid: true, errors: [], warnings: [] }),
				reason: () => ({
					reasoning: 'logical',
					faults: [],
					repairs: [],
					defaulted: [],
					conclusion: 'met',
					rules: [FIRST_RULE],
					count: 1,
					success: true,
					trace: ['ready'],
					refusals: [],
				}),
			},
		],
	})
}

/** Returns a reasons engine whose uncloneable logical result shifts after its captured answers. */
export function buildShiftingReason(): ReasonInterface {
	return createReason({
		reasoners: [
			{
				id: 'shifting',
				reasoning: 'logical',
				supports: () => true,
				validate: () => ({ valid: true, errors: [], warnings: [] }),
				reason: () => new ShiftingLogicalResult(),
			},
		],
	})
}

/**
 * Implements a logical result whose function member forces capture and whose declared
 * getters shift.
 */
export class ShiftingLogicalResult implements LogicalResult {
	#conclusion = 0
	#rules = 0
	readonly leaf = Math.max

	get faults(): readonly [] {
		return []
	}
	get repairs(): readonly [] {
		return []
	}
	get defaulted(): readonly [] {
		return []
	}

	get reasoning(): 'logical' {
		return 'logical'
	}

	get conclusion(): CheckState {
		this.#conclusion += 1
		return this.#conclusion >= 3 ? 'met' : 'unmet'
	}

	get rules(): readonly RuleResult[] {
		this.#rules += 1
		return this.#rules === 1 ? [CAPTURED_RULE] : []
	}

	get count(): number {
		return 1
	}

	get success(): boolean {
		return false
	}

	get trace(): readonly string[] {
		return []
	}

	get refusals(): readonly ReasonRefusal[] {
		return []
	}
}

/** Returns a reasons engine that refuses through `conclusion` alone and names no failing rule. */
export function buildSilentReason(): ReasonInterface {
	return createReason({
		reasoners: [
			{
				id: 'silent',
				reasoning: 'logical',
				supports: () => true,
				validate: () => ({ valid: true, errors: [], warnings: [] }),
				reason: () => ({
					reasoning: 'logical',
					faults: [],
					repairs: [],
					defaulted: [],
					conclusion: 'unmet',
					rules: [],
					count: 0,
					success: true,
					trace: [],
					refusals: [],
				}),
			},
		],
	})
}

/**
 * Reads a reasoner verdict's conclusion without narrowing at the assertion site.
 *
 * @remarks
 * `ReasonResult` is a union and only the logical arm carries `conclusion`, so this returns
 * `undefined` for any other reasoning — which makes a wrong-arm result fail the assertion
 * rather than silently skip it.
 */
export function readConclusion(result: ReasonResult): CheckState | undefined {
	return result.reasoning === 'logical' ? result.conclusion : undefined
}

/** Reads a caught `BriefError`'s `context`, or `undefined` for any other value. */
export function readErrorContext(error: unknown): Readonly<Record<string, unknown>> | undefined {
	return isBriefError(error) ? error.context : undefined
}

/**
 * Returns a `Record` whose prototype carries the mapping, so a lookup that ignores ownership
 * resolves a key the caller never declared.
 */
export function buildInheritedActions(): Readonly<Record<string, 'migrate'>> {
	const parent: Record<string, 'migrate'> = { migrate: 'migrate' }
	const child: Record<string, 'migrate'> = Object.create(parent)
	return child
}

/** Counts reads made by one accessor fixture. */
export class BriefReadCounter {
	#count = 0

	get count(): number {
		return this.#count
	}

	next(): number {
		return ++this.#count
	}
}

/** Builds the prototype accessor captured by the ownership proof. */
export function buildCapturePrototype(reads: BriefReadCounter): object {
	return {
		get answer() {
			return reads.next() === 1 ? 'captured' : 'forged'
		},
	}
}

/** Builds an input whose own enumerable outcomes change after its initial read. */
export function buildChangingInput(reads: BriefReadCounter): BriefInput {
	return {
		directive: buildReadyDirective(),
		proofs: [buildProof('x', 'npm test')],
		get outcomes(): readonly Outcome[] {
			return reads.next() === 1
				? [buildOutcome(1, 'first')]
				: [buildOutcome(1, 'first'), buildOutcome(2, 'second')]
		},
	}
}

/** Builds an input whose own enumerable text accessor throws. */
export function buildUnreadableInput(): BriefInput {
	return {
		directive: buildReadyDirective(),
		proofs: [buildProof('x', 'npm test')],
		outcomes: [buildOutcome(1, 'x')],
		get text(): string {
			throw new TypeError('hostile text getter')
		},
	}
}

/** Builds the reference accessor used to test snapshot refusal. */
export function buildReferenceGetter(reads: BriefReadCounter): Reference {
	return {
		note: 'the leaking pipeline',
		get path() {
			return reads.next() === 2 ? 'safe.ts\n- forged.ts — forged' : 'safe.ts'
		},
	}
}

/** Builds the action mapping with an own enumerable accessor. */
export function buildActionGetter(reads: BriefReadCounter): Readonly<Record<string, 'migrate'>> {
	return {
		get migrate(): 'migrate' {
			reads.next()
			return 'migrate'
		},
	}
}

/** Builds the domain mapping with an own enumerable accessor. */
export function buildDomainGetter(reads: BriefReadCounter): Readonly<Record<string, 'code'>> {
	return {
		get code(): 'code' {
			reads.next()
			return 'code'
		},
	}
}

/** Builds a value that refuses string conversion. */
export function buildThrowingConversion(): unknown {
	return {
		toString() {
			throw new Error('conversion throws')
		},
	}
}

/** Builds a brief from the known hash-collision corpus. */
export function buildCollisionBrief(statement: string): Brief {
	return buildBrief(buildDirective('plan', 'ops', statement), {
		proofs: [buildProof('x', 'npm test')],
	})
}

/** Collects every manager operation that teardown must refuse. */
export function collectDestroyedCalls(
	registry: BriefManagerInterface,
): ReadonlyArray<() => unknown> {
	return [
		() => registry.count,
		() => registry.has('x'),
		() => registry.brief('x'),
		() => registry.briefs(),
		() => registry.locate('x'),
		() => registry.snapshot(),
		() => registry.add(buildReadyBrief()),
		() => registry.remove('x'),
	]
}

/** Returns the callable marker supplied to a foreign interpretation. */
export function readBriefMarker(): string {
	return 'marker'
}

/** Builds the foreign leaf values whose ownership must preserve gate decisions. */
export function buildForeignReadings(): readonly unknown[] {
	return [' a string ', () => 'anything']
}

/** Pairs each section shape with its structural guard and canonical controls. */

export const BRIEF_SECTION_CASES = [
	{
		name: 'directive',
		shape: directiveShape,
		guard: isDirective,
		accepted: { operation: 'refactor', domain: 'code', statement: 'Refactor useForm.' },
		refused: { operation: 'improve', domain: 'code', statement: 'Refactor useForm.' },
	},
	{
		name: 'reference',
		shape: referenceShape,
		guard: isReference,
		accepted: { path: 'src/core/types.ts', note: 'the published contract' },
		refused: { path: '', note: 'the published contract' },
	},
	{
		name: 'manifest',
		shape: manifestShape,
		guard: isManifest,
		accepted: { read: [], edit: [], locked: [], forbidden: [] },
		refused: { read: [], edit: [], locked: [] },
	},
	{
		name: 'outcome',
		shape: outcomeShape,
		guard: isOutcome,
		accepted: { rank: 1, text: 'the tests pass', required: true },
		refused: { rank: 0, text: 'the tests pass', required: true },
	},
	{
		name: 'given',
		shape: givenShape,
		guard: isGiven,
		accepted: { category: 'convention', name: 'indentation', value: 'tabs' },
		refused: { category: 'convention', name: '', value: 'tabs' },
	},
	{
		name: 'example',
		shape: exampleShape,
		guard: isExample,
		accepted: { input: '<input required>', output: 'el.validity' },
		refused: { input: '<input required>', output: '' },
	},
	{
		name: 'citation',
		shape: citationShape,
		guard: isCitation,
		accepted: { name: 'MDN', url: 'https://developer.mozilla.org/', note: 'native validity' },
		refused: { name: 'MDN', url: 'https://developer.mozilla.org/', note: '' },
	},
	{
		name: 'gap',
		shape: gapShape,
		guard: isGap,
		accepted: { field: 'output', question: 'Diff or files?', blocking: true },
		refused: { field: 'output', question: 'Diff or files?', blocking: 'yes' },
	},
	{
		name: 'risk',
		shape: riskShape,
		guard: isRisk,
		accepted: { severity: 'medium', text: 'subtle drift', mitigation: 'assert in tests' },
		refused: { severity: 'critical', text: 'subtle drift', mitigation: 'assert in tests' },
	},
	{
		name: 'output',
		shape: outputShape,
		guard: isOutput,
		accepted: { format: 'diff' },
		refused: { format: 'patch' },
	},
	{
		name: 'proof',
		shape: proofShape,
		guard: isProof,
		accepted: { text: 'tests pass', command: 'npm test' },
		refused: { text: 'tests pass', command: '' },
	},
]

/** Declares each shape beside its structural guard and admission direction. */
export const BRIEF_CONTRACT_CASES = [
	...BRIEF_SECTION_CASES,
	{ name: 'text', shape: textShape, guard: isText, accepted: '', refused: '\n' },
	{ name: 'line', shape: lineShape, guard: isLine, accepted: 'line', refused: '' },
	{ name: 'brief', shape: briefShape, guard: isBrief, accepted: buildReadyBrief(), refused: {} },
].map((row) => ({
	...row,
	direction: 'is implies guard',
	project: undefined,
	wire: createContract(row.shape),
}))

/** Names the readiness condition values used to exhaustively drive the readiness matrix. */
export const BRIEF_READINESS_AXES: Readonly<Record<string, readonly MatrixValue[]>> = Object.freeze(
	{
		blocking: Object.freeze([0, 1]),
		outcomes: Object.freeze([0, 1]),
		required: Object.freeze([0, 1]),
		proofs: Object.freeze([0, 1]),
		overlaps: Object.freeze([0, 1]),
		ungranted: Object.freeze([0, 1]),
		sentences: Object.freeze([0, 1, 2]),
		verdict: Object.freeze(['met', 'unmet', 'unread', 'missing']),
	},
)

/** Maps prose vocabulary in the readiness matrix rationale to required condition columns. */
export const BRIEF_READINESS_SPOKEN: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[new RegExp('\\bblocking gap', 'iu'), Object.freeze(['blocking'])],
	[new RegExp('\\boutcomes?\\b', 'iu'), Object.freeze(['outcomes'])],
	[new RegExp('\\brequired\\b', 'iu'), Object.freeze(['required'])],
	[new RegExp('\\bproofs?\\b', 'iu'), Object.freeze(['proofs'])],
	[new RegExp('\\boverlaps?\\b', 'iu'), Object.freeze(['overlaps'])],
	[new RegExp('\\bungranted\\b', 'iu'), Object.freeze(['ungranted'])],
	[new RegExp('\\bsentences?\\b', 'iu'), Object.freeze(['sentences'])],
	[new RegExp('\\bverdict\\b', 'iu'), Object.freeze(['verdict'])],
])

/** Lists the complete declared lifecycle states of `BriefManager`. */
export const BRIEF_MANAGER_STATES: readonly string[] = Object.freeze([
	'empty',
	'populated',
	'destroyed',
])

/** Lists the complete declared operation doors of `BriefManager`. */
export const BRIEF_MANAGER_EVENTS: readonly string[] = Object.freeze([
	'addValid',
	'addInvalid',
	'removeMatch',
	'removeAll',
	'read',
	'destroy',
])

/** Lists the initial lifecycle states of `BriefManager`. */
export const BRIEF_MANAGER_INITIAL: readonly string[] = Object.freeze(['empty'])

/** Lists the terminal lifecycle states of `BriefManager`. */
export const BRIEF_MANAGER_TERMINAL: readonly string[] = Object.freeze(['destroyed'])

/** Lists the guard assignments checked across every `BriefManager` transition cell. */
export const BRIEF_MANAGER_GUARDS: readonly MatrixSubject[] = Object.freeze([
	Object.freeze({ last: true }),
	Object.freeze({ last: false }),
])

/** Maps prose vocabulary in the manager matrix rationale to required condition columns. */
export const BRIEF_MANAGER_SPOKEN: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[new RegExp('\\blast\\b', 'iu'), Object.freeze(['last'])],
	[new RegExp('\\bempty\\b|\\bpopulated\\b|\\bdestroyed\\b', 'iu'), Object.freeze(['from'])],
])

/** Builds a real `Brief` matching the measure counts in a readiness matrix subject. */
export function buildReadinessSubjectBrief(subject: MatrixSubject): Brief {
	const statement =
		subject.sentences === 0
			? ''
			: subject.sentences === 1
				? 'Refactor useForm to native browser form APIs.'
				: 'Refactor useForm. Update its tests.'
	const overlapRef = buildReference('src/shared.ts', 'shared reference')
	const authorityRef = buildReference('AGENTS.md', 'project law')
	const manifest =
		subject.overlaps === 1
			? buildManifest({ edit: [overlapRef], locked: [overlapRef] })
			: buildManifest({
					read: subject.ungranted === 1 ? [] : [authorityRef],
					edit: [buildReference('src/browser/composables/useForm.ts', 'implementation')],
				})
	const outcomes =
		subject.outcomes === 0
			? []
			: [buildOutcome(1, 'useForm uses native FormData', subject.required === 1)]
	return buildBrief(buildDirective('refactor', 'code', statement), {
		authority: subject.ungranted === 1 ? [authorityRef] : [],
		manifest,
		outcomes,
		gaps: subject.blocking === 1 ? [buildGap('output', 'Diff or files?', { blocking: true })] : [],
		proofs: subject.proofs === 1 ? [buildProof('type-check passes', 'npm run check')] : [],
	})
}

/** Builds a real `ReasonInterface` producing the verdict conclusion requested by a matrix subject. */
export function buildReasonerForVerdict(
	verdict: MatrixValue | undefined,
): ReasonInterface | undefined {
	if (verdict === undefined || verdict === 'met') return undefined
	if (verdict === 'unmet') return buildSilentReason()
	return createReason({
		reasoners: [
			{
				id: String(verdict),
				reasoning: 'logical',
				supports: () => true,
				validate: () => ({ valid: true, errors: [], warnings: [] }),
				reason: () => {
					if (verdict === 'missing') throw new Error('gate failed')
					return {
						reasoning: 'logical',
						faults: [],
						repairs: [],
						defaulted: [],
						conclusion: 'unread',
						rules: [],
						count: 0,
						success: true,
						trace: [],
						refusals: [],
					}
				},
			},
		],
	})
}

/** Drives `findUnmetRules` and `BriefCompiler.compile` on one readiness subject. */
export function observeReadinessSubject(subject: MatrixSubject): MatrixCase {
	const draft = buildReadinessSubjectBrief(subject)
	const unmet = findUnmetRules(draft)
	const reason = buildReasonerForVerdict(subject.verdict)
	const compiler = createBriefCompiler(reason === undefined ? undefined : { reason })
	try {
		const briefing = compiler.compile({
			directive: draft.directive,
			authority: draft.authority,
			manifest: draft.manifest,
			outcomes: draft.outcomes,
			gaps: draft.gaps,
			proofs: draft.proofs,
		})
		return {
			subject,
			observed: {
				emitted: briefing.brief === undefined ? 'blocked' : 'yes',
				specified: unmet.includes('specified') ? 'unmet' : 'met',
				aimed: unmet.includes('aimed') ? 'unmet' : 'met',
				proven: unmet.includes('proven') ? 'unmet' : 'met',
				disjoint: unmet.includes('disjoint') ? 'unmet' : 'met',
				granted: unmet.includes('granted') ? 'unmet' : 'met',
				single: unmet.includes('single') ? 'unmet' : 'met',
			},
		}
	} finally {
		compiler.destroy()
		reason?.destroy()
	}
}

/** Builds distinct real readiness cases covering every feasible brief measure combination. */
export function buildReadinessCases(): readonly MatrixCase[] {
	const subjects = buildMatrixSubjects(BRIEF_READINESS_AXES).filter(
		(subject) => !(subject.outcomes === 0 && Number(subject.required) > 0),
	)
	return filterMatrixDistinct(subjects.map(observeReadinessSubject))
}

/** Executes one matrix event against a prepared `BriefManager` and returns its observable outcome. */
export function executeManagerEvent(
	manager: BriefManagerInterface,
	event: MatrixValue | undefined,
	firstId: string,
): string {
	if (event === 'addValid') {
		const failure = captureError(() => {
			manager.add(buildReadyBrief({ rules: ['Third brief.'] }))
		})
		return failure === undefined ? 'stored' : 'refused'
	}
	if (event === 'addInvalid') {
		const forged = { ...buildReadyBrief(), hash: 'deadbeef' }
		const failure = captureError(() => {
			manager.add(forged)
		})
		return failure === undefined ? 'stored' : 'refused'
	}
	if (event === 'removeMatch') {
		const outcome = attempt(() => manager.remove(firstId))
		if (!outcome.success) return 'refused'
		return outcome.value ? 'removed' : 'unchanged'
	}
	if (event === 'removeAll') {
		const before = attempt(() => manager.count)
		const failure = captureError(() => {
			manager.remove()
		})
		if (!before.success || failure !== undefined) return 'refused'
		return before.value > 0 ? 'removed' : 'unchanged'
	}
	if (event === 'read') {
		const failure = captureError(() => {
			manager.briefs()
		})
		return failure === undefined ? 'answered' : 'refused'
	}
	if (event === 'destroy') {
		const already = captureError(() => manager.has(firstId)) !== undefined
		manager.destroy()
		return already ? 'noop' : 'destroyed'
	}
	return 'unchanged'
}

/** Drives a real `BriefManager` through one `(from, event, last)` transition cell. */
export function observeManagerTransition(subject: MatrixSubject): MatrixCase {
	const manager = createBriefManager()
	const first = buildReadyBrief()
	const second = buildReadyBrief({ rules: ['Keep tests deterministic.'] })
	const firstId = manager.add(first).id
	const secondId = manager.add(second).id
	if (subject.from === 'empty') {
		manager.remove()
	} else if (subject.from === 'populated' && subject.last === true) {
		manager.remove(secondId)
	} else if (subject.from === 'destroyed') {
		manager.destroy()
	}

	const result = executeManagerEvent(manager, subject.event, firstId)
	const probe = captureError(() => manager.has(firstId))
	const to =
		readBriefCode(probe) === 'DESTROYED' ? 'destroyed' : manager.count > 0 ? 'populated' : 'empty'
	manager.destroy()
	return { subject, observed: { to, result } }
}

/** Builds distinct real transition cases covering every `(from, event, last)` tuple on `BriefManager`. */
export function buildManagerCases(): readonly MatrixCase[] {
	const subjects = buildMatrixSubjects({
		from: BRIEF_MANAGER_STATES,
		event: BRIEF_MANAGER_EVENTS,
		last: Object.freeze([true, false]),
	})
	return filterMatrixDistinct(subjects.map(observeManagerTransition))
}

/** Holds the live manager context driven by sequential `StateScenario` transitions. */
export interface BriefManagerScenarioContext {
	readonly manager: BriefManagerInterface
	readonly firstId: string
	readonly secondId: string
}

/** Builds sequential `StateScenario` transitions proving live `BriefManager` door sequences. */
export function buildManagerScenarios(): ReadonlyArray<
	StateScenario<string, string, BriefManagerScenarioContext>
> {
	return [
		{
			transition: {
				name: 'empty -> populated via addValid',
				from: 'empty',
				event: 'addValid',
				to: 'populated',
			},
			arrange: () => undefined,
			act: (context) => {
				context.manager.add(buildReadyBrief())
			},
			assert: (context) => {
				if (context.manager.count !== 1) throw new Error('Expected populated count of 1')
			},
		},
		{
			transition: {
				name: 'populated -> empty via removeMatch(last)',
				from: 'populated',
				event: 'removeMatch',
				to: 'empty',
			},
			arrange: (context) => {
				context.manager.add(buildReadyBrief(), { id: context.firstId })
			},
			act: (context) => {
				context.manager.remove(context.firstId)
			},
			assert: (context) => {
				if (context.manager.count !== 0) throw new Error('Expected empty count of 0')
			},
		},
		{
			transition: {
				name: 'populated -> destroyed via destroy',
				from: 'populated',
				event: 'destroy',
				to: 'destroyed',
			},
			arrange: (context) => {
				context.manager.add(buildReadyBrief(), { id: context.firstId })
			},
			act: (context) => {
				context.manager.destroy()
			},
			assert: (context) => {
				const failure = captureError(() => context.manager.has(context.firstId))
				if (readBriefCode(failure) !== 'DESTROYED') {
					throw new Error('Expected DESTROYED refusal after destroy')
				}
			},
		},
	]
}
