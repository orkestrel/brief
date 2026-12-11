import type { EmitterErrorHandler, EmitterHooks, EmitterInterface } from '@orkestrel/emitter'
import type {
	Ambiguity,
	ClarifierInterface,
	Entity,
	FormatterInterface,
	GeneratorInterface,
	Interpretation,
	InterpretInterface,
	NumberRefusal,
	Recipe,
	StageFailure,
} from '@orkestrel/interpret'
import type { LogicalDefinition, LogicalResult, ReasonInterface } from '@orkestrel/reason'
import type {
	Brief,
	BriefInput,
	Briefing,
	BriefStageFailure,
	BriefStageRecord,
	BriefCompilerEventMap,
	BriefCompilerInterface,
	BriefCompilerOptions,
	DirectiveDomain,
	DirectiveOperation,
	Gap,
} from './types.js'
import { Emitter } from '@orkestrel/emitter'
import {
	canonicalize,
	compileEntities,
	createClarifier,
	createFormatter,
	createGenerator,
	createInterpret,
	createNarrator,
	digestValue,
	findEntityField,
	INTERPRET_TEXT_LIMIT,
	isInterpretation,
	scanNumbers,
	variablesOf,
} from '@orkestrel/interpret'
import {
	attempt,
	errorToMessage,
	holds,
	isArray,
	isFunction,
	isObject,
	isRecord,
	isString,
	optionalOption,
	optionFaultToError,
	pickDefined,
	resolveOptions,
} from '@orkestrel/contract'
import {
	createLogicalReasoner,
	createReason,
	formatField,
	isLogicalResult,
} from '@orkestrel/reason'
import { captureValue, snapshotBrief } from './cloners.js'
import { INTERPRETATION_MEMBERS } from './constants.js'
import { BriefError } from './errors.js'
import {
	briefToSubject,
	buildBrief,
	buildGap,
	buildGateDefinition,
	buildManifest,
	buildOutput,
	deriveGaps,
	deriveDirective,
	deriveGivens,
	findBlockingGaps,
	findUnmetRules,
	freezeDeep,
	pinBrief,
} from './helpers.js'

/**
 * Implements the compilation orchestrator — the `[interpret, draft, gate, pin]` pipeline.
 *
 * @remarks
 * `compile` is genuinely SYNCHRONOUS and never throws for a brief it cannot emit: a
 * blocking gap, a refused gate, and a thrown stage all yield a visible INCOMPLETE
 * `Briefing`. It owns the engines it created and BORROWS the ones passed in, so
 * `destroy()` releases only what it made.
 * The gate requires `conclusion: 'met'`; `unmet` and `unread` both refuse emission.
 *
 * @example
 * ```ts
 * import { BriefCompiler, buildDirective, buildProof } from '@orkestrel/brief'
 *
 * const compiler = new BriefCompiler()
 * const briefing = compiler.compile({
 * 	directive: buildDirective('audit', 'code', 'Audit the barrel for undocumented exports.'),
 * 	outcomes: [{ rank: 1, text: 'every export appears in the guide', required: true }],
 * 	proofs: [buildProof('parity passes', 'npm run test:guides')],
 * })
 * briefing.brief !== undefined // true — the presence of the brief IS the completeness test
 * compiler.destroy()
 * ```
 */
export class BriefCompiler implements BriefCompilerInterface {
	readonly #emitter: Emitter<BriefCompilerEventMap>
	readonly #interpret: InterpretInterface
	readonly #reason: ReasonInterface
	readonly #ownInterpret: boolean
	readonly #ownReason: boolean
	readonly #actions: Readonly<Record<string, DirectiveOperation>>
	readonly #domains: Readonly<Record<string, DirectiveDomain>>
	readonly #gate: LogicalDefinition = freezeDeep(buildGateDefinition())
	readonly #clarifier: ClarifierInterface
	readonly #formatter: FormatterInterface
	readonly #generator: GeneratorInterface = createGenerator()
	#destroyed = false

	constructor(options?: BriefCompilerOptions) {
		const resolved = resolveOptions(
			options,
			{
				interpret: optionalOption((value): value is InterpretInterface =>
					holds(
						() =>
							isObject(value) &&
							!isArray(value) &&
							isFunction(Reflect.get(value, 'interpret')) &&
							isFunction(Reflect.get(value, 'add')) &&
							isFunction(Reflect.get(value, 'remove')) &&
							isFunction(Reflect.get(value, 'destroy')),
					),
				),
				reason: optionalOption((value): value is ReasonInterface =>
					holds(
						() =>
							isObject(value) &&
							!isArray(value) &&
							isFunction(Reflect.get(value, 'reason')) &&
							isFunction(Reflect.get(value, 'destroy')),
					),
				),
				actions: optionalOption((value): value is Readonly<Record<string, DirectiveOperation>> =>
					holds(() => isRecord(value)),
				),
				domains: optionalOption((value): value is Readonly<Record<string, DirectiveDomain>> =>
					holds(() => isRecord(value)),
				),
				on: optionalOption((value): value is EmitterHooks<BriefCompilerEventMap> =>
					holds(() => isRecord(value)),
				),
				error: optionalOption((value): value is EmitterErrorHandler => isFunction(value)),
			},
			{
				door: 'BriefCompiler',
				refuse: (fault) => {
					const detail = optionFaultToError(fault, 'BriefCompiler')
					return new BriefError('INVALID', detail.message, {
						faults: [fault],
						...(detail.cause === undefined ? {} : { cause: detail.cause }),
					})
				},
			},
		)
		const borrowedInterpret = resolved.interpret
		const borrowedReason = resolved.reason
		const emitterAttempt = attempt(
			() =>
				new Emitter<BriefCompilerEventMap>(pickDefined({ on: resolved.on, error: resolved.error })),
		)
		if (!emitterAttempt.success) {
			throw new BriefError('INVALID', errorToMessage(emitterAttempt.error), {
				field: 'on',
				cause: emitterAttempt.error,
			})
		}
		this.#emitter = emitterAttempt.value
		const narrator = createNarrator()
		this.#clarifier = createClarifier({ narrator })
		this.#formatter = createFormatter({ narrator })
		this.#ownInterpret = borrowedInterpret === undefined
		this.#ownReason = borrowedReason === undefined
		this.#interpret = borrowedInterpret ?? createInterpret()
		this.#reason = borrowedReason ?? createReason({ reasoners: [createLogicalReasoner()] })
		this.#actions = resolved.actions ?? {}
		this.#domains = resolved.domains ?? {}
	}

	get emitter(): EmitterInterface<BriefCompilerEventMap> {
		return this.#emitter
	}

	get interpret(): InterpretInterface {
		return this.#interpret
	}

	get reason(): ReasonInterface {
		return this.#reason
	}

	compile(input: BriefInput): Briefing {
		this.#refuseDestroyed()
		const stages: BriefStageRecord[] = []
		const failures: BriefStageFailure[] = []

		// ONE reading of the caller's object, taken first and used by every following stage. Reading
		// it again per stage let a getter answer differently each time, so the replay could
		// describe a compilation that did not happen — and a getter that THREW escaped `compile`
		// as a foreign error, which this contains into the same visible refusal as any other
		// stage failure.
		const taken = attempt(() => this.#snapshot(input))
		if (!taken.success) {
			const message = errorToMessage(taken.error)
			stages.push(Object.freeze({ stage: 'draft', input: {}, error: message }))
			failures.push(Object.freeze({ stage: 'draft', code: 'DRAFT_FAILED', message }))
			this.#emitter.emit('error', taken.error)
			return this.#refuse(undefined, undefined, undefined, [], undefined, stages, failures)
		}
		const owned = taken.value

		const read = this.#read(owned, input, stages, failures)
		const interpretation = read.primary
		const interpretations = read.outputs
		this.#recordDegradedFailures(interpretation, interpretations, failures)

		const drafted = attempt(() =>
			this.#draft(
				owned,
				interpretation,
				interpretations,
				this.#unresolved(interpretation, interpretations, failures),
			),
		)
		if (!drafted.success) {
			const message = errorToMessage(drafted.error)
			stages.push(Object.freeze({ stage: 'draft', input: owned, error: message }))
			failures.push(Object.freeze({ stage: 'draft', code: 'DRAFT_FAILED', message }))
			this.#emitter.emit('error', drafted.error)
			return this.#refuse(
				interpretation,
				interpretations,
				undefined,
				[],
				undefined,
				stages,
				failures,
			)
		}
		const draft = drafted.value
		stages.push(Object.freeze({ stage: 'draft', input: owned, output: draft }))

		const questions = findBlockingGaps(draft)
		const subject = Object.freeze(briefToSubject(draft))
		// `gate` owns the verdict at arrival, so it is already this compiler's own frozen value —
		// no second reading here. Contained, because a borrowed engine's throw must not escape.
		const ruled = attempt(() => this.gate(draft))
		if (ruled.success) {
			stages.push(Object.freeze({ stage: 'gate', input: subject, output: ruled.value }))
		} else {
			const message = errorToMessage(ruled.error)
			stages.push(Object.freeze({ stage: 'gate', input: subject, error: message }))
			failures.push(Object.freeze({ stage: 'gate', code: 'GATE_FAILED', message }))
			this.#emitter.emit('error', ruled.error)
		}
		const verdict = ruled.success ? ruled.value : undefined

		// Readiness is decided HERE, from the measures, before the verdict is consulted. The
		// reasoner is borrowed — `BriefCompilerOptions.reason` is a documented seam — so its verdict
		// narrates and never decides: a supplied engine can add detail to a refusal and can
		// never turn one into a pass.
		const unready = findUnmetRules(draft)
		if (unready.length > 0 || verdict === undefined || verdict.conclusion !== 'met') {
			const refusal = this.#blockage(questions, unready, verdict)
			if (refusal !== undefined) failures.push(Object.freeze(refusal))
			return this.#refuse(
				interpretation,
				interpretations,
				draft,
				questions,
				verdict,
				stages,
				failures,
			)
		}

		const stamped = attempt(() => pinBrief(draft))
		if (!stamped.success) {
			const message = errorToMessage(stamped.error)
			stages.push(Object.freeze({ stage: 'pin', input: draft, error: message }))
			failures.push(Object.freeze({ stage: 'pin', code: 'PIN_FAILED', message }))
			this.#emitter.emit('error', stamped.error)
			return this.#refuse(
				interpretation,
				interpretations,
				draft,
				questions,
				verdict,
				stages,
				failures,
			)
		}
		const pinned = stamped.value
		stages.push(Object.freeze({ stage: 'pin', input: draft, output: pinned }))

		const briefing: Briefing = Object.freeze({
			...(interpretation === undefined ? {} : { interpretation }),
			...(interpretations === undefined ? {} : { interpretations }),
			brief: pinned,
			questions: Object.freeze([]),
			verdict,
			stages: Object.freeze([...stages]),
			failures: Object.freeze([...failures]),
			digest: digestValue({ brief: pinned, questions: [], failures }),
		})
		this.#emitter.emit('compile', briefing)
		return briefing
	}

	gate(brief: Brief): LogicalResult {
		this.#refuseDestroyed()
		// The reasoner is BORROWED, so it can throw its own foreign error — a `ReasonError` from
		// an engine the caller already destroyed, for one. Every throw out of this module is a
		// `BriefError` that `isBriefError` narrows, so a foreign throw is translated rather than
		// leaked.
		// OWNED at arrival, then validated on the owned copy — one reading of the foreign value,
		// the law `compile` already applies to the caller's input. Validating one reading and
		// recording another let a getter bless a shape the pipeline never saw.
		const ruled = attempt(() =>
			this.#own(this.#reason.reason(briefToSubject(brief), this.#gate), [
				'reasoning',
				'conclusion',
				'rules',
				'count',
				'success',
				'trace',
				'refusals',
				'faults',
				'repairs',
				'defaulted',
			]),
		)
		if (!ruled.success) {
			throw new BriefError('GATE_FAILED', errorToMessage(ruled.error), {
				stage: 'gate',
				field: 'reason',
			})
		}
		const verdict = ruled.value
		// Guard the WHOLE value, not one field. The reasoner is borrowed, so its return is
		// foreign data however well-typed the interface is: reading `.reasoning` off `undefined`
		// threw a raw TypeError where the contract promises `GATE_FAILED`, and a result that
		// claimed `reasoning: 'logical'` without a `rules` array crashed the caller of this
		// method instead. reason's published `isLogicalResult` is total, so every malformed
		// shape lands here.
		if (!isLogicalResult(verdict)) {
			throw new BriefError('GATE_FAILED', 'The gate reasoner returned a non-logical result', {
				stage: 'gate',
				field: 'reasoning',
			})
		}
		return verdict
	}

	destroy(): void {
		if (this.#destroyed) return
		this.#destroyed = true
		if (this.#ownInterpret) this.#interpret.destroy()
		if (this.#ownReason) this.#reason.destroy()
		this.#emitter.emit('destroy')
		this.#emitter.destroy()
	}

	// THE reading of the caller's input — taken once, deep, and shared by every stage. A
	// per-field copy left the members aliased, and a second reading let a getter answer
	// differently, so there is exactly one and no fallback that re-reads. The freeze is DEEP
	// because `Object.freeze` alone left every nested array writable, so a consumer could
	// rewrite the recorded stage input after the digest describing it was sealed. Throws for
	// an input that cannot be cloned; `compile` contains that into a visible refusal.
	#snapshot(input: BriefInput): BriefInput {
		return freezeDeep(structuredClone(input))
	}

	// THE ownership boundary for every value a BORROWED engine returns. `Briefing` is documented
	// as replayable, and a foreign object is neither ours nor stable — it may be pooled, mutated
	// later, or handed to another caller.
	//
	// It NEVER narrows past the foreign contract, which is the law the verdict guards already
	// follow. `structuredClone` accepts JSON and a little more; the contracts here are wider —
	// `Entity.value` is declared `unknown`, and `LogicalResult` is an interface a class instance
	// satisfies. Cloning unconditionally therefore FAILED a stage for a type-conforming engine
	// result, and for the interpret stage that failure deleted the derived blocking gaps and let
	// an under-specified brief through the gate.
	//
	// So: clone when the value permits it, which also breaks the alias, and otherwise capture a
	// plain view that materializes the published members once while retaining uncloneable leaves.
	// Every later read is of that frozen view. What is never acceptable is refusing the value.
	#own(value: unknown, members: readonly string[]): unknown {
		const cloned = attempt(() => structuredClone(value))
		return cloned.success ? freezeDeep(cloned.value) : captureValue(value, members)
	}

	// The interpret stage. Skipped entirely when the input carries no text, in which case
	// a caller-supplied interpretation still reaches the draft. Both doors are guarded with
	// interpret's published `isInterpretation` before anything dereferences `intent`,
	// `entities`, or `ambiguities`: the engine is borrowed, and a malformed return threw a
	// raw TypeError out of `compile` where the contract promises INTERPRET_FAILED. The
	// supplied-interpretation door shares the guard for the caller a type system cannot
	// see — a JS consumer or a replayed value — at the cost of one total check.
	#fail(
		stageInput: string | readonly string[],
		error: unknown,
		input: BriefInput,
		raw: BriefInput,
		stages: BriefStageRecord[],
		failures: BriefStageFailure[],
	): {
		readonly primary: Interpretation | undefined
		readonly outputs: readonly Interpretation[] | undefined
	} {
		const message = errorToMessage(error)
		stages.push(Object.freeze({ stage: 'interpret', input: stageInput, error: message }))
		failures.push(Object.freeze({ stage: 'interpret', code: 'INTERPRET_FAILED', message }))
		this.#emitter.emit('error', error)
		return { primary: this.#supplied(input, raw, stages, failures), outputs: undefined }
	}

	#read(
		input: BriefInput,
		raw: BriefInput,
		stages: BriefStageRecord[],
		failures: BriefStageFailure[],
	): {
		readonly primary: Interpretation | undefined
		readonly outputs: readonly Interpretation[] | undefined
	} {
		const segments = input.segments
		if (segments !== undefined) {
			if (!isArray(segments)) {
				return this.#fail(
					'segments',
					new BriefError('INTERPRET_FAILED', 'BriefInput.segments must be an array of strings', {
						stage: 'interpret',
						field: 'segments',
					}),
					input,
					raw,
					stages,
					failures,
				)
			}
			if (segments.length === 0) {
				return { primary: this.#supplied(input, raw, stages, failures), outputs: undefined }
			}
			const chunks: string[] = []
			for (let i = 0; i < segments.length; i += 1) {
				const segment = segments[i]
				if (!Object.hasOwn(segments, i) || !isString(segment)) {
					return this.#fail(
						'segments',
						new BriefError('INTERPRET_FAILED', 'BriefInput.segments must contain only strings', {
							stage: 'interpret',
							field: 'segments',
						}),
						input,
						raw,
						stages,
						failures,
					)
				}
				for (const piece of BriefCompiler.#chunk(segment)) chunks.push(piece)
			}
			return this.#readBatch(chunks, input, raw, stages, failures)
		}
		const text = input.text
		if (text !== undefined) {
			if (isString(text) && text.length > INTERPRET_TEXT_LIMIT) {
				const chunks = BriefCompiler.#chunk(text)
				return this.#readBatch(chunks, input, raw, stages, failures)
			}
			// Owned for the same reason the verdict is: the engine is borrowed and its
			// `Interpretation` is foreign data the briefing then carries as a replay.
			const read = attempt(() => this.#own(this.#interpret.interpret(text), INTERPRETATION_MEMBERS))
			if (read.success && isInterpretation(read.value)) {
				stages.push(Object.freeze({ stage: 'interpret', input: text, output: read.value }))
				return { primary: read.value, outputs: undefined }
			}
			const stageInput = isString(text) ? text : 'text'
			const error = read.success
				? new BriefError(
						'INTERPRET_FAILED',
						'The interpret engine returned a non-interpretation result',
						{ stage: 'interpret' },
					)
				: read.error
			return this.#fail(stageInput, error, input, raw, stages, failures)
		}
		return { primary: this.#supplied(input, raw, stages, failures), outputs: undefined }
	}

	#readBatch(
		chunks: readonly string[],
		input: BriefInput,
		raw: BriefInput,
		stages: BriefStageRecord[],
		failures: BriefStageFailure[],
	): {
		readonly primary: Interpretation | undefined
		readonly outputs: readonly Interpretation[] | undefined
	} {
		const stageInput: readonly string[] = Object.freeze([...chunks])
		const read = attempt<readonly Interpretation[] | undefined>(() => {
			if (stageInput.length === 1) {
				const batch = this.#interpret.interpret(stageInput)
				if (!isArray(batch) || batch.length !== 1 || !Object.hasOwn(batch, 0)) return undefined
				const only = this.#own(batch[0], INTERPRETATION_MEMBERS)
				return isInterpretation(only) ? [only] : undefined
			}
			const head = stageInput[0]
			if (head === undefined) return undefined
			const first = this.#own(this.#interpret.interpret(head), INTERPRETATION_MEMBERS)
			if (!isInterpretation(first)) return undefined
			const rest = this.#interpret.interpret(stageInput.slice(1), { previous: first })
			if (!isArray(rest) || rest.length !== stageInput.length - 1) return undefined
			const list: Interpretation[] = [first]
			for (let i = 0; i < rest.length; i += 1) {
				if (!Object.hasOwn(rest, i)) return undefined
				const item = this.#own(rest[i], INTERPRETATION_MEMBERS)
				if (!isInterpretation(item)) return undefined
				list.push(item)
			}
			return list
		})
		if (read.success && read.value !== undefined) {
			const ownedOutputs: readonly Interpretation[] = Object.freeze(read.value)
			const settled = attempt(() => this.#settle(ownedOutputs))
			if (settled.success) {
				stages.push(
					Object.freeze({
						stage: 'interpret',
						input: stageInput,
						output: settled.value,
						outputs: ownedOutputs,
					}),
				)
				return { primary: settled.value, outputs: ownedOutputs }
			}
			return this.#fail(stageInput, settled.error, input, raw, stages, failures)
		}
		const error = read.success
			? new BriefError(
					'INTERPRET_FAILED',
					'The interpret engine returned a non-interpretation result',
					{ stage: 'interpret' },
				)
			: read.error
		return this.#fail(stageInput, error, input, raw, stages, failures)
	}

	#supplied(
		input: BriefInput,
		raw: BriefInput,
		stages: BriefStageRecord[],
		failures: BriefStageFailure[],
	): Interpretation | undefined {
		const supplied = input.interpretation
		if (supplied === undefined || isInterpretation(supplied)) return supplied
		// The snapshot's clone keeps own members only, so a conforming interpretation carried
		// by prototype accessors arrives here empty. Capture the live value into a plain view;
		// no later read remains attached to the caller's accessors.
		const live = raw.interpretation
		const captured = attempt(() => captureValue(live, INTERPRETATION_MEMBERS))
		if (captured.success && isInterpretation(captured.value)) return captured.value
		const message = 'The supplied interpretation does not satisfy the published shape'
		stages.push(Object.freeze({ stage: 'interpret', input: 'interpretation', error: message }))
		failures.push(Object.freeze({ stage: 'interpret', code: 'INTERPRET_FAILED', message }))
		return undefined
	}

	#settle(outputs: readonly Interpretation[]): Interpretation {
		if (outputs.length === 1) {
			const single = outputs[0]
			if (single !== undefined) return single
		}
		const anchor = BriefCompiler.#anchor(outputs)
		const anchorRecipeId = anchor.recipe
		const recipeAttempt =
			anchorRecipeId === undefined
				? undefined
				: attempt(() => this.#interpret.recipe(anchorRecipeId))
		const recipe =
			recipeAttempt !== undefined && recipeAttempt.success ? recipeAttempt.value : undefined
		const settled = new Map<
			string,
			{ readonly entity: Entity; readonly digest: string; readonly candidates: string[] }
		>()
		const conflicted = new Map<string, string[]>()
		const negated = new Set<string>()
		const allRefusals: NumberRefusal[] = []
		const fallbackEntities: Entity[] = []

		for (let i = 0; i < outputs.length; i += 1) {
			const output = outputs[i]
			if (output === undefined) continue
			const collected = BriefCompiler.#extract(output, anchor, recipe)
			for (const refusal of collected.refusals) {
				allRefusals.push(refusal)
				if (
					refusal.field !== undefined &&
					(refusal.reason === 'conflict' || refusal.reason === 'negation')
				) {
					const refKey = formatField(refusal.field)
					if (refusal.reason === 'conflict') {
						const existing = settled.get(refKey)
						const list = conflicted.get(refKey) ?? [...(existing?.candidates ?? [])]
						if (!list.includes(refusal.text)) list.push(refusal.text)
						conflicted.set(refKey, list)
					} else {
						negated.add(refKey)
					}
				}
			}
			for (const entity of collected.entities) {
				const fieldKey = formatField(findEntityField(entity, recipe?.mappings ?? []))
				const digest = digestValue(entity.value)
				const display = BriefCompiler.#display(entity.value)
				if (entity.provenance.detail === 'revision') {
					settled.set(fieldKey, { entity, digest, candidates: [display] })
					conflicted.delete(fieldKey)
					negated.delete(fieldKey)
					continue
				}
				const existing = settled.get(fieldKey)
				if (existing === undefined) {
					settled.set(fieldKey, { entity, digest, candidates: [display] })
					continue
				}
				if (
					!BriefCompiler.#equivalent(existing.entity.value, existing.digest, entity.value, digest)
				) {
					const list = conflicted.get(fieldKey) ?? [...existing.candidates]
					if (!list.includes(display)) list.push(display)
					conflicted.set(fieldKey, list)
				}
			}
			if (recipe === undefined && output === anchor) {
				for (const entity of output.entities) {
					if (entity.provenance.category !== 'extracted') fallbackEntities.push(entity)
				}
			}
		}

		for (const fieldKey of negated) {
			const existing = settled.get(fieldKey)
			if (existing !== undefined && !conflicted.has(fieldKey)) {
				conflicted.set(fieldKey, [...existing.candidates])
			}
		}

		const cleanExtracted: Entity[] = []
		for (const [fieldKey, entry] of settled) {
			if (!conflicted.has(fieldKey)) cleanExtracted.push(entry.entity)
		}
		return this.#finalize(
			anchor,
			recipe,
			cleanExtracted,
			fallbackEntities,
			settled,
			conflicted,
			allRefusals,
			outputs,
		)
	}

	#finalize(
		anchor: Interpretation,
		recipe: Recipe | undefined,
		cleanExtracted: readonly Entity[],
		fallbackEntities: readonly Entity[],
		settled: ReadonlyMap<
			string,
			{ readonly entity: Entity; readonly digest: string; readonly candidates: string[] }
		>,
		conflicted: ReadonlyMap<string, readonly string[]>,
		allRefusals: readonly NumberRefusal[],
		outputs: readonly Interpretation[],
	): Interpretation {
		const { subject: _dropSubject, ...anchorBase } = anchor
		if (recipe !== undefined) {
			const tainted = BriefCompiler.#taint(conflicted, cleanExtracted, recipe)
			const effectiveRecipe: Recipe =
				tainted.size === 0 || recipe.computations.length === 0
					? recipe
					: {
							...recipe,
							computations: recipe.computations.filter(
								(computation) => !BriefCompiler.#covered(formatField(computation.field), tainted),
							),
						}
			const clarified = this.#clarifier.clarify(
				cleanExtracted,
				effectiveRecipe,
				undefined,
				anchor.intent,
				[],
				allRefusals,
			)
			const entities = clarified.entities.filter(
				(entity) =>
					!BriefCompiler.#covered(formatField(findEntityField(entity, recipe.mappings)), tainted),
			)
			const baseAmbiguities = clarified.ambiguities.filter(
				(ambiguity) => !BriefCompiler.#covered(formatField(ambiguity.field), tainted),
			)
			const repairs = clarified.repairs.filter(
				(repair) => !BriefCompiler.#covered(formatField(repair.path), tainted),
			)
			const defaulted = clarified.defaulted.filter(
				(field) => !BriefCompiler.#covered(formatField(field), tainted),
			)
			const conflictAmbiguities = BriefCompiler.#conflicts(conflicted)
			const ambiguities: readonly Ambiguity[] = [...baseAmbiguities, ...conflictAmbiguities]
			const formatted = this.#formatter.format(anchor.intent, recipe, entities, ambiguities)
			if (ambiguities.some((ambiguity) => ambiguity.required)) {
				return freezeDeep({
					...anchorBase,
					entities,
					ambiguities,
					definition: recipe.definition,
					mappings: [],
					confidence: 0,
					prompt: formatted.prompt,
					repairs,
					defaulted,
					digest: digestValue({
						text: anchor.text,
						recipeId: recipe.id,
						version: anchor.version,
						subject: undefined,
						definition: recipe.definition,
					}),
				})
			}
			const generated = this.#generator.generate(entities, recipe)
			return freezeDeep({
				...anchorBase,
				entities,
				ambiguities,
				subject: generated.subject,
				definition: generated.definition,
				mappings: generated.mappings,
				confidence: generated.confidence,
				prompt: formatted.prompt,
				repairs,
				defaulted,
				digest: digestValue({
					text: anchor.text,
					recipeId: recipe.id,
					version: anchor.version,
					subject: generated.subject,
					definition: generated.definition,
				}),
			})
		}

		const mergedEntities = [
			...cleanExtracted,
			...fallbackEntities.filter(
				(entity) => !conflicted.has(formatField(findEntityField(entity, []))),
			),
		]
		const ambiguities: Ambiguity[] = []
		const seenAmbiguities = new Set<string>()
		for (const output of outputs) {
			for (const ambiguity of output.ambiguities) {
				const fieldKey = formatField(ambiguity.field)
				if (conflicted.has(fieldKey)) continue
				if (
					(ambiguity.fault?.reason === 'missing' || ambiguity.candidates.length === 0) &&
					settled.has(fieldKey)
				) {
					continue
				}
				const dedupKey = `${fieldKey}\0${ambiguity.question}`
				if (seenAmbiguities.has(dedupKey)) continue
				seenAmbiguities.add(dedupKey)
				ambiguities.push(ambiguity)
			}
		}
		for (const entry of BriefCompiler.#conflicts(conflicted)) ambiguities.push(entry)
		const retainedSubject = ambiguities.some((ambiguity) => ambiguity.required)
			? undefined
			: anchor.subject
		return freezeDeep({
			...anchorBase,
			entities: mergedEntities,
			ambiguities,
			...(retainedSubject === undefined
				? { mappings: [], confidence: 0 }
				: { subject: retainedSubject }),
		})
	}

	static #anchor(outputs: readonly Interpretation[]): Interpretation {
		const byRecipe = outputs.find((entry) => entry.recipe !== undefined)
		if (byRecipe !== undefined) return byRecipe
		const byIntent = outputs.find(
			(entry) => entry.intent.action !== undefined && entry.intent.domain !== undefined,
		)
		if (byIntent !== undefined) return byIntent
		const byAction = outputs.find((entry) => entry.intent.action !== undefined)
		if (byAction !== undefined) return byAction
		const first = outputs[0]
		if (first !== undefined) return first
		throw new BriefError('INTERPRET_FAILED', 'No interpretation output was produced', {
			stage: 'interpret',
		})
	}

	static #extract(
		output: Interpretation,
		anchor: Interpretation,
		recipe: Recipe | undefined,
	): { readonly entities: readonly Entity[]; readonly refusals: readonly NumberRefusal[] } {
		if (
			output.recipe !== undefined &&
			anchor.recipe !== undefined &&
			output.recipe === anchor.recipe
		) {
			return {
				entities: output.entities.filter((entity) => entity.provenance.category === 'extracted'),
				refusals: output.refusals?.items ?? [],
			}
		}
		if (
			output.recipe !== undefined &&
			anchor.recipe !== undefined &&
			output.recipe !== anchor.recipe
		) {
			return { entities: [], refusals: [] }
		}
		if (output.recipe === undefined && recipe !== undefined) {
			const subNorms = BriefCompiler.#chunk(output.normalized)
			const entities: Entity[] = []
			const refusals: NumberRefusal[] = []
			for (const sub of subNorms) {
				const compiled = compileEntities(scanNumbers(sub), recipe.mappings, sub, recipe.shape)
				for (const entity of compiled.entities) entities.push(entity)
				if (compiled.refusals !== undefined) {
					for (const item of compiled.refusals.items) refusals.push(item)
				}
			}
			return { entities, refusals }
		}
		if (output.recipe === undefined && anchor.recipe !== undefined) {
			return { entities: [], refusals: [] }
		}
		return {
			entities: output.entities.filter((entity) => entity.provenance.category === 'extracted'),
			refusals: output.refusals?.items ?? [],
		}
	}

	static #equivalent(
		left: unknown,
		leftDigest: string,
		right: unknown,
		rightDigest: string,
	): boolean {
		if (leftDigest !== rightDigest) return false
		if (
			typeof left === 'function' ||
			typeof right === 'function' ||
			typeof left === 'symbol' ||
			typeof right === 'symbol'
		) {
			return Object.is(left, right)
		}
		return true
	}

	static #covered(fieldKey: string, tainted: ReadonlySet<string>): boolean {
		if (tainted.has(fieldKey)) return true
		for (const key of tainted) {
			if (fieldKey.startsWith(`${key}.`)) return true
		}
		return false
	}

	static #taint(
		conflicted: ReadonlyMap<string, readonly string[]>,
		cleanExtracted: readonly Entity[],
		recipe: Recipe,
	): ReadonlySet<string> {
		const tainted = new Set<string>(conflicted.keys())
		if (tainted.size === 0 || recipe.computations.length === 0) return tainted
		const stated = new Set(
			cleanExtracted.map((entity) => formatField(findEntityField(entity, recipe.mappings))),
		)
		for (let pass = 0; pass < recipe.computations.length; pass += 1) {
			const before = tainted.size
			for (const computation of recipe.computations) {
				const target = formatField(computation.field)
				if (tainted.has(target) || stated.has(target)) continue
				const deps = variablesOf(computation.expression)
				if (deps.some((name) => BriefCompiler.#covered(name, tainted))) tainted.add(target)
			}
			if (tainted.size === before) break
		}
		return tainted
	}

	static #display(value: unknown): string {
		return isString(value) ? value : isObject(value) ? canonicalize(value) : String(value)
	}

	static #conflicts(conflicted: ReadonlyMap<string, readonly string[]>): readonly Ambiguity[] {
		const list: Ambiguity[] = []
		for (const [field, rawCandidates] of conflicted) {
			const candidates = [...rawCandidates].filter((entry) => entry.length > 0)
			list.push({
				field,
				question:
					candidates.length > 1
						? `Conflicting values for ${field} across sections (${candidates.join(' vs ')})`
						: `Conflicting or negated values for ${field} across sections`,
				candidates,
				required: true,
			})
		}
		return list
	}

	static #chunk(text: string): readonly string[] {
		const limit = INTERPRET_TEXT_LIMIT
		if (text.length <= limit) return [text]
		const chunks: string[] = []
		const cap = text.length
		let start = 0
		for (let step = 0; step < cap; step += 1) {
			if (start >= cap) break
			const end = BriefCompiler.#bound(text, start, limit)
			chunks.push(text.slice(start, end))
			start = end
		}
		return chunks
	}

	static #bound(text: string, start: number, limit: number): number {
		if (text.length - start <= limit) return text.length
		const raw = start + limit
		const high = text.charCodeAt(raw - 1)
		const low = text.charCodeAt(raw)
		const maxEnd =
			high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff ? raw - 1 : raw
		const halfMin = start + Math.floor(limit / 2)
		const quarterMin = start + Math.floor(limit / 4)
		const headingCut = BriefCompiler.#heading(text, halfMin, maxEnd)
		if (headingCut > start) return headingCut
		const crlfPara = text.lastIndexOf('\r\n\r\n', maxEnd - 4)
		const crlfCut =
			crlfPara !== -1 && crlfPara + 4 >= quarterMin && crlfPara + 4 <= maxEnd ? crlfPara + 4 : -1
		const lfPara = text.lastIndexOf('\n\n', maxEnd - 2)
		const lfCut =
			lfPara !== -1 && lfPara + 2 >= quarterMin && lfPara + 2 <= maxEnd ? lfPara + 2 : -1
		const paraCut = Math.max(crlfCut, lfCut)
		if (paraCut > start) return paraCut
		const nl = text.lastIndexOf('\n', maxEnd - 1)
		if (nl !== -1 && nl + 1 >= quarterMin && nl + 1 <= maxEnd) return nl + 1
		const sp = text.lastIndexOf(' ', maxEnd - 1)
		const tab = text.lastIndexOf('\t', maxEnd - 1)
		const ws = Math.max(sp, tab)
		if (ws !== -1 && ws + 1 >= quarterMin && ws + 1 <= maxEnd) return ws + 1
		return maxEnd > start ? maxEnd : raw
	}

	static #heading(text: string, minStart: number, maxEnd: number): number {
		const bound = maxEnd - minStart
		let pos = maxEnd - 2
		let found = -1
		for (let step = 0; step < bound; step += 1) {
			if (pos < minStart - 1 || found !== -1) break
			const nl = text.lastIndexOf('\n#', pos)
			if (nl === -1 || nl + 1 < minStart) break
			const next = text.slice(nl + 1, Math.min(text.length, nl + 9))
			if (/^#{1,6}[ \t]/u.test(next) && nl + 1 <= maxEnd) found = nl + 1
			pos = nl - 1
		}
		return found
	}

	// The one place a refusal is coded. Blocking gaps ALWAYS produce `BLOCKED`, including
	// when the gate itself threw and left no verdict to report rules from.
	#blockage(
		questions: readonly Gap[],
		unready: readonly string[],
		verdict: LogicalResult | undefined,
	): BriefStageFailure | undefined {
		if (questions.length > 0) {
			return {
				stage: 'gate',
				code: 'BLOCKED',
				message: `${String(questions.length)} blocking gap(s)`,
			}
		}
		// The measured refusal is named first, because it is the one that decided.
		if (unready.length > 0) {
			return { stage: 'gate', code: 'BLOCKED', message: `Gate refused: ${unready.join(', ')}` }
		}
		if (verdict === undefined) return undefined
		const refused = verdict.rules
			.filter((entry) => entry.state !== 'met')
			.map((entry) => entry.id)
			.join(', ')
		// A borrowed engine may refuse through `conclusion` alone and name no failing rule, which
		// rendered as `Gate refused: ` — a refusal with the cause cut off. The refusal is correct
		// and this is the one case where the supplied engine is the sole decider, so say so.
		if (refused.length === 0) {
			return {
				stage: 'gate',
				code: 'BLOCKED',
				message: 'Gate refused: the supplied reasoner named no failing rule',
			}
		}
		return { stage: 'gate', code: 'BLOCKED', message: `Gate refused: ${refused}` }
	}

	// The blocking gap a CONTAINED interpret failure owes the brief.
	//
	// Containing that failure is right, but it silently deleted what the stage would have
	// produced: `deriveGaps(interpretation.ambiguities)`. With the ambiguities gone,
	// `findBlockingGaps` was empty, `findUnmetRules` dropped `specified`, the gate passed, and
	// `compile` emitted a pinned brief for a request it had correctly refused a moment earlier.
	// A failure that removes evidence must never read as evidence of readiness.
	//
	// Empty when an interpretation survived — a caller-supplied `BriefInput.interpretation`
	// carries its own ambiguities, so nothing was lost.
	#unresolved(
		interpretation: Interpretation | undefined,
		interpretations: readonly Interpretation[] | undefined,
		failures: readonly BriefStageFailure[],
	): readonly Gap[] {
		const degraded = BriefCompiler.#stageCrashes(interpretation, interpretations).length > 0
		if (interpretation !== undefined && !degraded) return []
		if (!degraded && !failures.some((entry) => entry.stage === 'interpret')) return []
		return [
			buildGap(
				'gaps',
				'The interpret stage failed, so the request is unread and its unknowns are unknown',
				{
					blocking: true,
				},
			),
		]
	}

	#recordDegradedFailures(
		primary: Interpretation | undefined,
		outputs: readonly Interpretation[] | undefined,
		failures: BriefStageFailure[],
	): void {
		for (const entry of BriefCompiler.#stageCrashes(primary, outputs)) {
			failures.push(
				Object.freeze({
					stage: 'interpret',
					code: 'INTERPRET_FAILED',
					message: `${entry.stage} (${entry.code}): ${entry.message}`,
				}),
			)
		}
	}

	static #stageCrashes(
		primary: Interpretation | undefined,
		outputs: readonly Interpretation[] | undefined,
	): readonly StageFailure[] {
		const source = outputs ?? (primary === undefined ? [] : [primary])
		const crashes: StageFailure[] = []
		for (const output of source) {
			for (const entry of output.failures) {
				if (entry.code !== 'NO_RECIPE' && entry.code !== 'LOW_CONFIDENCE') crashes.push(entry)
			}
		}
		return crashes
	}

	// The draft stage. Derived sections come first and caller sections merge OVER them,
	// so the user is never overridden; derived and caller gaps and givens accumulate.
	#draft(
		input: BriefInput,
		interpretation: Interpretation | undefined,
		interpretations: readonly Interpretation[] | undefined,
		unresolved: readonly Gap[],
	): Brief {
		const leadText =
			interpretations === undefined
				? interpretation?.text
				: BriefCompiler.#lead(interpretations, interpretation)
		const derived =
			interpretation === undefined || leadText === undefined
				? undefined
				: deriveDirective(interpretation.intent, leadText, this.#actions, this.#domains)
		const subject = input.directive ?? derived
		if (subject === undefined) {
			throw new BriefError(
				'DRAFT_FAILED',
				'No directive: supply BriefInput.directive, or map the intent through the actions and domains vocabularies',
				{ stage: 'draft', field: 'directive' },
			)
		}
		// Snapshot at the draft, not only at the pin. A drafted brief adopts the caller's
		// arrays, and it is what `Briefing.stages` records — a replay that changes when the
		// caller mutates their own input afterwards is not a replay.
		return snapshotBrief(
			buildBrief(subject, {
				authority: input.authority ?? [],
				manifest: input.manifest ?? buildManifest(),
				outcomes: input.outcomes ?? [],
				rules: input.rules ?? [],
				invariants: input.invariants ?? [],
				givens: [
					...(interpretation === undefined ? [] : deriveGivens(interpretation.entities)),
					...(input.givens ?? []),
				],
				examples: input.examples ?? [],
				assumptions: input.assumptions ?? [],
				citations: input.citations ?? [],
				gaps: [
					...(interpretation === undefined ? [] : deriveGaps(interpretation.ambiguities)),
					...unresolved,
					...(input.gaps ?? []),
				],
				risks: input.risks ?? [],
				output: input.output ?? buildOutput('markdown'),
				proofs: input.proofs ?? [],
			}),
		)
	}

	static #lead(
		outputs: readonly Interpretation[],
		anchor: Interpretation | undefined,
	): string | undefined {
		const firstNonEmpty = outputs.find((entry) => entry.text.trim().length > 0)
		return firstNonEmpty?.text ?? anchor?.text
	}

	// The one incomplete result shape: no brief, the questions visible, `block` emitted.
	#refuse(
		interpretation: Interpretation | undefined,
		interpretations: readonly Interpretation[] | undefined,
		draft: Brief | undefined,
		questions: readonly Gap[],
		verdict: LogicalResult | undefined,
		stages: readonly BriefStageRecord[],
		failures: readonly BriefStageFailure[],
	): Briefing {
		// Frozen exactly as the complete path is. The incomplete briefing is this package's
		// headline artifact — the visible refusal — so it must not be the mutable one: a
		// `failures.pop()` would drop the `BLOCKED` marker the `digest` already attests to.
		// ONE frozen array, carried by the briefing AND handed to every listener. Emitting the
		// caller-reachable `questions` instead gave observers a mutable array that was not the
		// briefing's: one listener could rewrite what the next was handed, and neither reached
		// the record the digest attests to. Observation is a side-channel, so it reads exactly
		// what the briefing carries and can change nothing.
		const asked = Object.freeze([...questions])
		const briefing: Briefing = Object.freeze({
			...(interpretation === undefined ? {} : { interpretation }),
			...(interpretations === undefined ? {} : { interpretations }),
			questions: asked,
			...(verdict === undefined ? {} : { verdict }),
			stages: Object.freeze([...stages]),
			failures: Object.freeze([...failures]),
			// The DRAFT is digested, for the reason the pinned brief is on the complete path.
			// Digesting only `questions` and `failures` gave every ordinary refusal one digest —
			// two entirely different requests refused for "no proofs" were indistinguishable, in
			// the member documented as identifying the outcome and offered as a cache key.
			digest: digestValue({
				...(draft === undefined ? {} : { brief: draft }),
				questions,
				failures,
			}),
		})
		this.#emitter.emit('block', asked)
		return briefing
	}

	// Every method except the getters and `destroy` refuses a destroyed compiler.
	#refuseDestroyed(): void {
		if (this.#destroyed) throw new BriefError('DESTROYED', 'BriefCompiler has been destroyed')
	}
}
