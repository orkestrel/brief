import type { AuditFault } from '@orkestrel/contract'
import type { EmitterErrorHandler, EmitterHooks, EmitterInterface } from '@orkestrel/emitter'
import type { Interpretation, InterpretInterface, RecordOptions } from '@orkestrel/interpret'
import type { LogicalResult, ReasonInterface, Subject } from '@orkestrel/reason'

/**
 * Names the closed vocabulary of what a brief asks for.
 *
 * @remarks
 * A request that fits none of these is mis-scoped rather than a missing literal. Compose
 * with `literalOf(DIRECTIVE_OPERATIONS)` or `parseEnum(value, DIRECTIVE_OPERATIONS)`.
 */
export type DirectiveOperation =
	| 'create'
	| 'refactor'
	| 'debug'
	| 'extract'
	| 'migrate'
	| 'explain'
	| 'review'
	| 'optimize'
	| 'audit'
	| 'test'
	| 'document'
	| 'plan'

/** Names the closed vocabulary of the subject matter a brief operates on. */
export type DirectiveDomain =
	| 'code'
	| 'writing'
	| 'research'
	| 'analysis'
	| 'design'
	| 'data'
	| 'ops'
	| 'other'

/** Names the closed vocabulary of deliverable shapes. */
export type OutputFormat = 'markdown' | 'json' | 'code' | 'diff' | 'prose'

/** Names the closed vocabulary of risk severities. */
export type RiskSeverity = 'low' | 'medium' | 'high'

/** Names the fixed compilation phases, in pipeline order. */
export type BriefStage = 'interpret' | 'draft' | 'gate' | 'pin'

/**
 * Names the machine-readable reasons a {@link BriefError} carries.
 *
 * @remarks
 * Inside `compile` every stage failure is CONTAINED: the `*_FAILED` codes and `BLOCKED`
 * mark it on the {@link Briefing} rather than throwing.
 *
 * `INTERPRET_FAILED` needs a FOREIGN `InterpretInterface`. `@orkestrel/interpret` contains
 * its own stage failures and returns a degraded `Interpretation` rather than throwing, so
 * the default engine never raises it; `BriefCompilerOptions.interpret` is the seam a caller
 * reaches it through. Other codes also reach a throw, from methods outside that containment —
 * `INVALID` from `assertBrief`, `snapshotBrief`, and `pinBrief`; `DESTROYED` from any method
 * after `destroy()`; and `GATE_FAILED` from `BriefCompiler.gate` when a borrowed reasoner
 * returns a non-logical result OR throws its own error, which is translated rather than
 * leaked so that every throw out of this module stays a `BriefError` an `isBriefError` catch
 * can narrow.
 */
export type BriefErrorCode =
	| 'INTERPRET_FAILED'
	| 'DRAFT_FAILED'
	| 'GATE_FAILED'
	| 'PIN_FAILED'
	| 'BLOCKED'
	| 'INVALID'
	| 'DESTROYED'

/**
 * States what the brief directs, in one imperative sentence.
 *
 * @remarks
 * A compound `statement` is two briefs — `validateBrief` errors on more than one sentence.
 */
export interface Directive {
	readonly operation: DirectiveOperation
	readonly domain: DirectiveDomain
	readonly statement: string
}

/**
 * Represents one referenced path and why it is listed.
 *
 * @remarks
 * The ONE path record. A reference means different things in different containers, and the
 * container is what says which: `Brief.authority` ranks its entries so index 0 wins every
 * conflict, and each `Manifest` partition states a permission. The record itself carries no
 * classifier, because a second label on the row would restate what the container already
 * fixed — and the label this package used to carry was one repository's document taxonomy
 * rather than a domain.
 *
 * `note` is required. A path with no rationale is interpretation left to do, which is the
 * one thing a brief exists to remove.
 */
export interface Reference {
	readonly path: string
	readonly note: string
}

/**
 * Represents the disjoint file partitions of a brief.
 *
 * @remarks
 * `read` order is the reading order. A path in more than one partition is a
 * `validateBrief` error, found by `findManifestOverlaps`.
 */
export interface Manifest {
	readonly read: readonly Reference[]
	readonly edit: readonly Reference[]
	readonly locked: readonly Reference[]
	readonly forbidden: readonly Reference[]
}

/**
 * Represents one ranked outcome — a result, never a step.
 *
 * @remarks
 * `required: true` gates "done"; a demoted outcome is desirable but not blocking.
 */
export interface Outcome {
	readonly rank: number
	readonly text: string
	readonly required: boolean
}

/** Represents one context fact handed to the executor — a convention, a version, a constraint value. */
export interface Given {
	readonly category: string
	readonly name: string
	readonly value: string
}

/** Represents one input to output exemplar — the ambiguity remover that leaves the least to interpret. */
export interface Example {
	readonly input: string
	readonly output: string
	readonly note?: string
}

/**
 * Represents one external source — what it is called, where it lives, and why it is cited.
 *
 * @remarks
 * List ORDER is the trust order; there is no per-entry weight.
 *
 * The off-repository twin of {@link Reference}: `note` says why the entry is listed, in both.
 * It carries `name` where a reference does not because a path is already readable and a URL
 * is not, so the name is the citation's readable half rather than a classifier in disguise.
 *
 * It carries no classifier for a different reason than a reference does. A reference has none
 * because its container already fixes what it is; a citation has none because the closed
 * vocabulary earlier revisions held — `docs`, `spec`, `api`, `standard` — was a document taxonomy no
 * mechanism read, and its members were not disjoint, so a page documenting an API or a
 * specification that is also a standard forced an arbitrary choice.
 *
 * `url` is validated as a single line and NOT as a URL, so `url: 'docs'` is on-contract. That
 * is a limit rather than an oversight: constraining it needs a `pattern` on `citationShape`,
 * and the shape DSL's seeded generator builds a random alphanumeric string and throws when it
 * fails the pattern — so any pattern requiring a scheme's colon makes `createBriefContract()`
 * ungeneratable for the whole brief. Constraining only the guard would leave the guard and the
 * compiled shape disagreeing, which is the parity this package holds in lockstep. Keeping the
 * guard, the compiled shape, the generator, and `createBriefContract()` working beats one
 * stricter member.
 *
 * The cost lands on one migration: `buildCitation` takes `(name, url, note)` where the 0.0.6
 * release took `(name, role, url)` — strings in the same positions either way, so a stale call
 * still compiles and still passes the guard, and only renders wrong.
 */
export interface Citation {
	readonly name: string
	readonly url: string
	readonly note: string
}

/**
 * Represents one unknown the brief has not resolved.
 *
 * @remarks
 * `blocking: true` means no safe default exists and the gate must fail closed. An
 * open gap proceeds on a narrow recorded assumption instead.
 * `fault` carries the interpretation door's audit refusal when one supplied the question.
 */
export interface Gap {
	readonly fault?: AuditFault
	readonly field: string
	readonly question: string
	readonly blocking: boolean
	readonly candidates?: readonly string[]
}

/** Represents one pre-empted risk and the mitigation that answers it. */
export interface Risk {
	readonly severity: RiskSeverity
	readonly text: string
	readonly mitigation: string
}

/**
 * Represents the closed shape of the deliverable.
 *
 * @remarks
 * `format` is required; `sections` / `include` / `exclude` refine it.
 */
export interface Output {
	readonly format: OutputFormat
	readonly sections?: readonly string[]
	readonly include?: readonly string[]
	readonly exclude?: readonly string[]
}

/**
 * Represents one mechanical, transcript-provable check.
 *
 * @remarks
 * Give `command` a clear exit signal; it becomes the `/goal` condition verbatim.
 */
export interface Proof {
	readonly text: string
	readonly command: string
}

/**
 * Represents the closed execution contract — a rough request with every implicit decision resolved.
 *
 * @remarks
 * `trace` and `hash` are DERIVED by `pinBrief`. The `buildBrief` builder cannot set them, so
 * nothing this package produces authors them.
 *
 * They are still SHAPE-checked rather than verified on the way in: `isBrief` and `parseBrief`
 * accept any single-line string, because that is what lets a pinned brief round-trip through
 * JSON and back. So an inbound brief's `hash` is not proof of its content — re-derive it with
 * `briefToHash` if the source is untrusted. `BriefManager` does exactly that, and refuses a
 * record whose stored hash contradicts its content.
 */
export interface Brief {
	readonly directive: Directive
	readonly authority: readonly Reference[]
	readonly manifest: Manifest
	readonly outcomes: readonly Outcome[]
	readonly rules: readonly string[]
	readonly invariants: readonly string[]
	readonly givens: readonly Given[]
	readonly examples: readonly Example[]
	readonly assumptions: readonly string[]
	readonly citations: readonly Citation[]
	readonly gaps: readonly Gap[]
	readonly risks: readonly Risk[]
	readonly output: Output
	readonly proofs: readonly Proof[]
	readonly trace?: string
	readonly hash?: string
}

/**
 * Represents one `compile()` input.
 *
 * @remarks
 * `text`, `interpretation`, and the caller-authored sections are SEPARATE classes of input.
 * `text` or `segments` selects the interpret stage (`segments` supplies pre-split sections
 * directly so multi-page specs compile beyond single-turn text limits; a single oversized
 * `text` is split deterministically at heading or paragraph boundaries). When both `segments`
 * and `text` are supplied, `segments` takes precedence and `text` is ignored; an empty
 * `segments` array supplies zero chunks and skips the interpret stage cleanly. `interpretation`
 * supplies that stage's result directly: with neither `text` nor non-empty `segments` it
 * drives `deriveDirective`, `deriveGivens`, and `deriveGaps` without running the language pipeline
 * at all, and with `text` or `segments` present it is also the FALLBACK the draft uses when
 * the interpret engine throws. Every remaining key is a caller-authored section merged OVER
 * whatever the draft derived.
 *
 * Supplying both `text` (or `segments`) and `interpretation` is therefore meaningful: the
 * engine's result wins when it succeeds, and the supplied one carries the compile when it
 * does not.
 */
export interface BriefInput {
	readonly text?: string
	readonly segments?: readonly string[]
	readonly interpretation?: Interpretation
	readonly directive?: Directive
	readonly authority?: readonly Reference[]
	readonly manifest?: Manifest
	readonly outcomes?: readonly Outcome[]
	readonly rules?: readonly string[]
	readonly invariants?: readonly string[]
	readonly givens?: readonly Given[]
	readonly examples?: readonly Example[]
	readonly assumptions?: readonly string[]
	readonly citations?: readonly Citation[]
	readonly gaps?: readonly Gap[]
	readonly risks?: readonly Risk[]
	readonly output?: Output
	readonly proofs?: readonly Proof[]
}

/**
 * Records the `interpret` phase snapshot — raw text or segments in, an `Interpretation` out.
 *
 * @remarks
 * `output` is absent exactly when `error` is present, which is what makes the phase
 * failure derivable rather than stored twice. `outputs` is absent on `error` and on single-turn
 * unsplit `text` compiles, and holds each chunk's ordered `Interpretation` alongside merged
 * primary `output` on segmented or auto-split compiles.
 */
export interface InterpretStageRecord {
	readonly stage: 'interpret'
	readonly input: string | readonly string[]
	readonly output?: Interpretation
	readonly outputs?: readonly Interpretation[]
	readonly error?: string
}

/** Records the `draft` phase snapshot — the caller's input in, an unpinned `Brief` out. */
export interface DraftStageRecord {
	readonly stage: 'draft'
	readonly input: BriefInput
	readonly output?: Brief
	readonly error?: string
}

/** Records the `gate` phase snapshot — the readiness `Subject` in, the reasoner's verdict out. */
export interface GateStageRecord {
	readonly stage: 'gate'
	readonly input: Subject
	readonly output?: LogicalResult
	readonly error?: string
}

/** Records the `pin` phase snapshot — the drafted `Brief` in, the pinned `Brief` out. */
export interface PinStageRecord {
	readonly stage: 'pin'
	readonly input: Brief
	readonly output?: Brief
	readonly error?: string
}

/**
 * Represents one pipeline phase, discriminated by `stage`.
 *
 * @remarks
 * Narrowing on `stage` types both payloads exactly, so a consumer reads a replay without
 * a type assertion. A phase failed exactly when `error` is present.
 */
export type BriefStageRecord =
	| InterpretStageRecord
	| DraftStageRecord
	| GateStageRecord
	| PinStageRecord

/** Represents a visible marker for a phase that failed. */
export interface BriefStageFailure {
	readonly stage: BriefStage
	readonly code: BriefErrorCode
	readonly message: string
}

/**
 * Represents the full, replayable outcome of one `compile()` call.
 *
 * @remarks
 * `brief` is present exactly when the compile completed, so it is ALSO the completeness
 * test — there is no `complete` flag, because a second stored fact is free to disagree
 * with the first. `questions` carries what the caller must answer when it is absent.
 *
 * Nor is the caller's `text` echoed back. It is the caller's own value on the direct
 * path, and `interpretation.text` on the interpret path, so storing it here would be one
 * fact in two places. `interpretation` and `verdict` are the originating packages' own
 * types — import them from `@orkestrel/interpret` and `@orkestrel/reason`. When the input
 * ran segmented or split across chunks, `interpretations` carries every chunk's ordered
 * `Interpretation` snapshot alongside merged `interpretation`.
 *
 * `digest` identifies this OUTCOME — the brief, the questions, and the failures together — so
 * two identical compiles share it and a refused compile has one the same way a complete one does.
 * It is not `Brief.hash`, which identifies the brief's content alone and exists only on an
 * emitted brief. Key a cache of compile results by `digest`; key a registry of briefs by
 * `hash`.
 */
export interface Briefing {
	readonly interpretation?: Interpretation
	readonly interpretations?: readonly Interpretation[]
	readonly brief?: Brief
	readonly questions: readonly Gap[]
	readonly verdict?: LogicalResult
	readonly stages: readonly BriefStageRecord[]
	readonly failures: readonly BriefStageFailure[]
	readonly digest: string
}

/**
 * Represents the subagent projection of a brief.
 *
 * @remarks
 * PERMISSION and PRECEDENCE are orthogonal axes rather than one flat partition set.
 * PERMISSION is `read`, `edit`, `locked`, and `forbidden`, with `edit` the owned set two
 * concurrent dispatches must not intersect on and `locked` and `forbidden` do-not-touch.
 * PRECEDENCE is `authority`, in ranked order, index 0 winning every conflict.
 *
 * `authority` therefore OVERLAPS the permission arrays by design: a ranked path ALWAYS also
 * sits in `read`, `edit`, or `locked`, because the executor has to open what it obeys, and
 * the `granted` gate rule refuses a brief where it does not. Read the permission arrays to
 * decide what may be touched and `authority` to decide what wins. Never union the permission
 * arrays with `authority` — that was already wrong before `authority` existed, because
 * `forbidden` is an exclusion rather than a grant.
 * `authority` is a path list rather than a rendered section because a machine consumer must
 * reach mandatory authority without parsing `prompt`, which is written for a model.
 *
 * The permission arrays are mutually disjoint in a GATED brief — `findManifestOverlaps`
 * measures it and the `disjoint` rule refuses on it. `briefToDispatch` is a pure projection
 * and runs no gate, so projecting an unvetted draft can produce arrays that intersect. Gate
 * before you dispatch, or treat disjointness as unproven.
 */
export interface Dispatch {
	readonly prompt: string
	readonly authority: readonly string[]
	readonly read: readonly string[]
	readonly edit: readonly string[]
	readonly locked: readonly string[]
	readonly forbidden: readonly string[]
}

/** Represents a versioned, content-hashed `Brief` inside a {@link BriefManagerInterface}. */
export interface BriefRecord {
	readonly id: string
	readonly brief: Brief
	readonly version: number
	readonly hash: string
}

/** Supplies partial section overrides to derive a new unpinned {@link Brief} draft with {@link extendBrief}. */
export interface BriefExtension {
	readonly directive?: Directive
	readonly authority?: readonly Reference[]
	readonly manifest?: Manifest
	readonly outcomes?: readonly Outcome[]
	readonly rules?: readonly string[]
	readonly invariants?: readonly string[]
	readonly givens?: readonly Given[]
	readonly examples?: readonly Example[]
	readonly assumptions?: readonly string[]
	readonly citations?: readonly Citation[]
	readonly gaps?: readonly Gap[]
	readonly risks?: readonly Risk[]
	readonly output?: Output
	readonly proofs?: readonly Proof[]
}

/** Captures the portable serialized state of a {@link BriefManagerInterface}. */
export interface BriefManagerSnapshot {
	readonly records: readonly BriefRecord[]
}

/**
 * Declares the `BriefCompiler`'s push observation surface.
 *
 * @remarks
 * `compile` carries the `Briefing` the call produced, `block` carries the blocking `Gap` list
 * that stopped emission, `error` carries the thrown value, and `destroy` carries nothing.
 */
export type BriefCompilerEventMap = {
	readonly compile: readonly [briefing: Briefing]
	readonly block: readonly [questions: readonly Gap[]]
	readonly error: readonly [error: unknown]
	readonly destroy: readonly []
}

/**
 * Represents the input to `createBriefCompiler`.
 *
 * @remarks
 * `interpret` and `reason` are BORROWED when supplied — the compiler destroys only
 * engines it created itself. `actions` and `domains` map an interpret `Intent`'s free
 * strings onto the closed directive vocabularies; an unmapped value drafts no directive. The gate
 * is FIXED: readiness is this package's contract, not a caller setting.
 *
 * A borrowed engine is the caller's own code, not an attacker, and this package does not
 * treat it as one. The line is OWNERSHIP, and it produces obligations worth stating because
 * none of them is enforced in code:
 *
 * - Every value a borrowed engine returns is OWNED AT ARRIVAL — copied where a structured
 *   clone can carry it, captured into a frozen plain view where it cannot — and read once,
 *   where that copy or capture takes the reading. The captured view is what the `Briefing`
 *   replays, exactly as the clone arm always produced: a member the caller's prototype
 *   carries, outside the published contract, does not survive capture, and it never survived
 *   a structured clone either. What the engine does with its own object afterwards cannot
 *   reach a `Briefing`.
 * - Both returns are shape-checked with their packages' published guards — reasons' logical
 *   result guard for the verdict, interprets' interpretation guard at both of the interpret
 *   stage's doors. A malformed value at either door records `INTERPRET_FAILED` instead of
 *   escaping `compile` as a raw throw, and a supplied interpretation whose snapshot copy
 *   loses prototype-carried members is captured rather than refused.
 * - Neither engine is narrowed past its published contract. `Entity.value` is `unknown` and
 *   `LogicalResult` is an interface a class instance satisfies, so a value JSON cannot
 *   express is on-contract: its uncloneable leaves keep their identity inside the captured
 *   view rather than being refused.
 * - `actions` and `domains` are read as option slots ONCE, at construction, so replacing
 *   either property on the options object afterwards changes nothing. The map each slot
 *   names is dereferenced on every `compile`, and each lookup captures its mapping once
 *   through the own descriptor. Mutating a map between calls therefore changes what the next
 *   call derives, while a mapping that answers differently on a second read cannot change
 *   what one call already derived.
 *
 * Whether the engine is correct, and whether it answers the same way twice, remain the
 * caller's own problem.
 */
export interface BriefCompilerOptions {
	readonly interpret?: InterpretInterface
	readonly reason?: ReasonInterface
	readonly actions?: Readonly<Record<string, DirectiveOperation>>
	readonly domains?: Readonly<Record<string, DirectiveDomain>>
	readonly on?: EmitterHooks<BriefCompilerEventMap>
	readonly error?: EmitterErrorHandler
}

/** Declares the compilation orchestrator contract. */
export interface BriefCompilerInterface {
	/** Holds the typed emitter carrying `compile`, `block`, `error`, and `destroy`. */
	readonly emitter: EmitterInterface<BriefCompilerEventMap>
	/** Holds the interpret pipeline the `interpret` stage delegates to, owned or borrowed. */
	readonly interpret: InterpretInterface
	/** Holds the reasoner the gate evaluates its `LogicalDefinition` on, owned or borrowed. */
	readonly reason: ReasonInterface
	/**
	 * Runs the `interpret` → `draft` → `gate` → `pin` pipeline over a `BriefInput`, returning a
	 * complete or visible-incomplete result.
	 *
	 * @remarks
	 * Synchronous, and it never throws for a brief it cannot emit: a blocking gap, a refused
	 * gate, and a thrown stage each record their cause on `failures` and leave `brief` absent.
	 *
	 * @param input - The caller's text, interpretation, and authored sections.
	 * @returns The `Briefing` for this call, complete exactly when `brief` is present.
	 */
	compile(input: BriefInput): Briefing
	/**
	 * Evaluates one brief's readiness through the reasons gate — `briefToSubject` against
	 * `buildGateDefinition()`.
	 *
	 * @param brief - The brief to measure.
	 * @returns The reasoner's traceable verdict, whose `conclusion` is the state of the `ready` fact.
	 */
	gate(brief: Brief): LogicalResult
	/**
	 * Tears the orchestrator down idempotently — owned engines first, the emitter last.
	 *
	 * @remarks
	 * Emits `destroy` between the two, and releases only the engines it created. Every method
	 * except this one throws `BriefError('DESTROYED', …)` afterwards.
	 */
	destroy(): void
}

/**
 * Declares the `BriefManager`'s push observation surface.
 *
 * @remarks
 * `add` and `remove` each carry the record id the store minted from the brief's content hash,
 * and `destroy` carries nothing.
 */
export type BriefManagerEventMap = {
	readonly add: readonly [id: string]
	readonly remove: readonly [id: string]
	readonly destroy: readonly []
}

/** Represents the input to `createBriefManager`. */
export interface BriefManagerOptions {
	/** Optional portable snapshot used to restore prior records and hash indexes without emitting `add` events. */
	readonly snapshot?: BriefManagerSnapshot
	readonly briefs?: readonly Brief[]
	readonly on?: EmitterHooks<BriefManagerEventMap>
	readonly error?: EmitterErrorHandler
}

/**
 * Declares the brief registry contract.
 *
 * @remarks
 * The array overload of `remove` is declared FIRST so an id list resolves to the batch
 * form. `add` takes the fleet's own `RecordOptions` from `@orkestrel/interpret`;
 * omit its `id` and the record is keyed by the brief's own content hash, so re-adding
 * unchanged content is a version no-op.
 */
export interface BriefManagerInterface {
	/** Holds the typed emitter carrying `add`, `remove`, and `destroy`. */
	readonly emitter: EmitterInterface<BriefManagerEventMap>
	/** Holds how many records are registered. */
	readonly count: number
	/**
	 * Reports whether a brief with the given id is registered.
	 *
	 * @param id - The record id to look for.
	 * @returns True if a record carries that id; false otherwise.
	 */
	has(id: string): boolean
	/**
	 * Looks up one registered brief record by id.
	 *
	 * @param id - The record id to read.
	 * @returns The record, or `undefined` when no record carries that id.
	 */
	brief(id: string): BriefRecord | undefined
	/**
	 * Lists every registered brief record.
	 *
	 * @returns The records, in registration order.
	 */
	briefs(): readonly BriefRecord[]
	/**
	 * Registers one brief from its data, minting the id from its content hash when none is given.
	 *
	 * @remarks
	 * Emits `add`. `version` bumps only when the content hash moves, so re-adding unchanged
	 * content is a no-op that keeps the record it already had.
	 *
	 * @param brief - The brief to register.
	 * @param options - An explicit `id` to key the record by.
	 * @returns The registered record.
	 */
	add(brief: Brief, options?: RecordOptions): BriefRecord
	/**
	 * Removes the listed briefs by id, one brief by id, or every brief.
	 *
	 * @remarks
	 * Emits `remove` once per removed id. The array overload is declared first so an id list
	 * resolves to the batch form, which reports `true` only when every listed id was present.
	 *
	 * @param ids - The record ids to remove.
	 * @returns True when every listed id was registered; false otherwise.
	 */
	remove(ids: readonly string[]): boolean
	remove(id: string): boolean
	remove(): void
	/**
	 * Looks up all registered brief records carrying `hash`.
	 *
	 * @param hash - The structural content digest to match.
	 * @returns Matching records in registration order; empty when absent.
	 */
	locate(hash: string): readonly BriefRecord[]
	/**
	 * Captures a portable snapshot of every registered brief record.
	 *
	 * @returns A deeply cloned snapshot preserving record ids, briefs, versions, and hashes.
	 */
	snapshot(): BriefManagerSnapshot
	/**
	 * Tears the registry down idempotently — the collection first, the emitter last.
	 *
	 * @remarks
	 * Emits `destroy` between the two. Every method except this one throws
	 * `BriefError('DESTROYED', …)` afterwards.
	 */
	destroy(): void
}
