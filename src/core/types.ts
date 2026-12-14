import type { JSONValue, Result } from '@orkestrel/contract'
import type { EmitterErrorHandler, EmitterHooks, EmitterInterface } from '@orkestrel/emitter'

/** Names the access permissions a {@link Reference} grants or forbids on a target. */
export type BriefAccess = 'read' | 'write' | 'lock' | 'deny'

/** Names the verification mechanisms a {@link Proof} supports. */
export type BriefVerifier = 'command' | 'contract' | 'metric' | 'artifact' | 'manual'

/** Names the numeric comparison operators in a {@link BriefClause}. */
export type BriefComparison = 'below' | 'atMost' | 'equals' | 'atLeast' | 'above'

/** Names the existence or confinement conditions a {@link BriefLock} enforces. */
export type BriefLockCondition = 'absent' | 'present' | 'clean' | 'confined'

/** Names the derived lifecycle states of a {@link Brief} folded from its entries. */
export type BriefState = 'blocked' | 'ready' | 'active' | 'done' | 'stopped'

/** Names the append-only entry events accepted by status folding. */
export type BriefEvent = 'settle' | 'ask' | 'decide' | 'note' | 'spend' | 'trip' | 'lock'

/** Names the machine-readable reasons carried by a {@link BriefError}. */
export type BriefErrorCode = 'INVALID' | 'REFUSED' | 'LIMIT' | 'DESTROYED'

/** Names the structural, admission, and grounding fault codes reported without throwing. */
export type BriefFaultCode =
	| 'GOAL_EMPTY'
	| 'OUTCOME_MISSING'
	| 'PROOF_MISSING'
	| 'ID_DUPLICATE'
	| 'TARGET_DUPLICATE'
	| 'DENY_AUTHORITY'
	| 'CONFLICT_ACCESS'
	| 'CAP_INVALID'
	| 'CLAUSE_INVALID'
	| 'LOCK_INVALID'
	| 'CANARY_UNKNOWN'
	| 'OUTCOME_UNKNOWN'
	| 'GAP_UNKNOWN'
	| 'LIMIT_UNKNOWN'
	| 'LIMIT_UNCAPPED'
	| 'LOCK_ABSENT'
	| 'BRIEF_STOPPED'
	| 'TRUNCATED'
	| 'WIRE_MALFORMED'
	| 'WITNESS_INVALID'
	| 'UNGROUNDED'
	| 'CONTRACT_REFUSED'

/** Names the closed verdict literals accepted on small-model wire output. */
export type BriefWireDecision = 'met' | 'unmet' | 'abstain'

/** Configures a constructed {@link BriefError}. */
export interface BriefErrorOptions {
	readonly code?: BriefErrorCode
	readonly context?: Readonly<Record<string, unknown>>
	readonly cause?: unknown
}

/** Represents one numeric threshold predicate over a named metric. */
export interface BriefClause {
	readonly metric: string
	readonly operator: BriefComparison
	readonly value: number
}

/** Represents how completion of an {@link Outcome} is verified without executing shell commands. */
export interface Proof {
	readonly verifier: BriefVerifier
	readonly text: string
	readonly target?: string
	readonly clause?: BriefClause
	readonly canary?: string
}

/** Represents one identifiable deliverable result rather than an imperative step. */
export interface Outcome {
	readonly id: string
	readonly text: string
	readonly proof?: Proof
	readonly optional?: boolean
}

/** Represents one listed path, URL, or resource identifier with its access rule and rationale. */
export interface Reference {
	readonly target: string
	readonly access: BriefAccess
	readonly note: string
	readonly name?: string
	readonly authoritative?: boolean
}

/** Represents one static context fact handed to an executor. */
export interface Given {
	readonly name: string
	readonly value: string
}

/** Represents one input-to-output exemplar removing ambiguity. */
export interface Example {
	readonly input: string
	readonly output: string
	readonly note?: string
}

/** Represents one unresolved question blocking readiness until decided or assumed. */
export interface Gap {
	readonly id: string
	readonly question: string
	readonly candidates?: readonly string[]
	readonly assumption?: string
}

/** Represents one existence or confinement invariant for a {@link Limit}. */
export interface BriefLock {
	readonly target: string
	readonly condition: BriefLockCondition
}

/** Represents one pre-registered boundary covering budgets, abort clauses, or locks. */
export interface Limit {
	readonly id: string
	readonly text: string
	readonly cap?: number
	readonly unit?: string
	readonly clauses?: readonly BriefClause[]
	readonly lock?: BriefLock
}

/** Represents an immutable, sparse work contract and boundary specification. */
export interface Brief {
	readonly goal: string
	readonly outcomes: readonly Outcome[]
	readonly references?: readonly Reference[]
	readonly rules?: readonly string[]
	readonly givens?: readonly Given[]
	readonly examples?: readonly Example[]
	readonly gaps?: readonly Gap[]
	readonly limits?: readonly Limit[]
	readonly context?: string
	readonly output?: string
	readonly parent?: string
}

/** Records verification evidence and raw metric observations for one {@link Outcome}. */
export interface SettleEntry {
	readonly event: 'settle'
	readonly outcome: string
	readonly met: boolean
	readonly evidence: string
	readonly truncated?: boolean
	readonly artifact?: string
	readonly metrics?: Readonly<Record<string, number>>
}

/** Records an open blocking question raised during execution, wire admission, or persistence failure. */
export interface AskEntry {
	readonly event: 'ask'
	readonly id: string
	readonly question: string
	readonly candidates?: readonly string[]
}

/** Records a decision resolving one open or assumed {@link Gap}. */
export interface DecideEntry {
	readonly event: 'decide'
	readonly gap: string
	readonly answer: string
}

/** Records a concise progress observation for the volatile status desk. */
export interface NoteEntry {
	readonly event: 'note'
	readonly text: string
}

/** Records numeric consumption against a capped {@link Limit}. */
export interface SpendEntry {
	readonly event: 'spend'
	readonly limit: string
	readonly amount: number
}

/** Records an observed breach triggering an uncapped or external {@link Limit}. */
export interface TripEntry {
	readonly event: 'trip'
	readonly limit: string
	readonly evidence: string
}

/** Records whether a guarded {@link Limit} lock condition held during inspection. */
export interface LockEntry {
	readonly event: 'lock'
	readonly limit: string
	readonly satisfied: boolean
	readonly evidence?: string
}

/** Discriminates all append-only progress entries recorded against a {@link Brief}. */
export type BriefEntry =
	| SettleEntry
	| AskEntry
	| DecideEntry
	| NoteEntry
	| SpendEntry
	| TripEntry
	| LockEntry

/** Represents the derived status of one {@link Outcome}. */
export interface OutcomeStatus {
	readonly id: string
	readonly state: 'open' | 'met' | 'unmet'
	readonly evidence?: string
	readonly artifact?: string
}

/** Represents the derived status of one {@link Gap}. */
export interface GapStatus {
	readonly id: string
	readonly state: 'open' | 'assumed' | 'decided'
	readonly answer?: string
}

/** Represents the derived consumption and trip status of one {@link Limit}. */
export interface LimitStatus {
	readonly id: string
	readonly spent: number
	readonly remaining?: number
	readonly tripped: boolean
	readonly evidence?: string
}

/** Represents the deterministic status folded from a {@link Brief} and its entries. */
export interface BriefStatus {
	readonly state: BriefState
	readonly outcomes: readonly OutcomeStatus[]
	readonly gaps: readonly GapStatus[]
	readonly limits: readonly LimitStatus[]
	readonly notes: readonly string[]
}

/** Represents one structural, admission, or grounding refusal returned without throwing. */
export interface BriefFault {
	readonly code: BriefFaultCode
	readonly field: string
	readonly message: string
}

/** Projects scalar measures from a {@link Brief} and its entries for external policy consumers. */
export interface BriefMeasure {
	readonly state: BriefState
	readonly outcomes: number
	readonly required: number
	readonly met: number
	readonly unmet: number
	readonly open: number
	readonly gaps: number
	readonly unresolved: number
	readonly limits: number
	readonly tripped: number
	readonly faults: number
}

/** Represents a portable content-addressed {@link Brief} and its ordered entry log. */
export interface BriefRecord {
	readonly brief: Brief
	readonly hash: string
	readonly entries: readonly BriefEntry[]
}

/** Projects a {@link Brief} into a cache-stable contract prompt, volatile desk, scopes, and caps. */
export interface Dispatch {
	readonly contract: string
	readonly desk: string
	readonly authority: readonly string[]
	readonly read: readonly string[]
	readonly write: readonly string[]
	readonly lock: readonly string[]
	readonly deny: readonly string[]
	readonly policies: ReadonlyArray<{
		readonly access: BriefAccess
		readonly operation: 'read' | 'write'
		readonly verdict: 'allow' | 'deny'
		readonly targets: readonly string[]
		readonly reason: string
	}>
	readonly bound: {
		readonly turns?: number
		readonly tokens?: number
		readonly hours?: number
		readonly ms?: number
	}
}

/** Represents one settled claim record assignable to external `@orkestrel/memory` stores. */
export interface BriefClaim {
	readonly subject: string
	readonly field: string
	readonly value: string
	readonly confidence: number
}

/** Projects a {@link Brief} and status into JSON records for external `@orkestrel/memory` commit calls. */
export interface BriefCommit {
	readonly artifact: {
		readonly category: 'brief'
		readonly name: string
		readonly hash: string
		readonly parent?: string
		readonly payload: JSONValue
	}
	readonly episode?: {
		readonly session: string
		readonly category: 'brief'
		readonly payload: JSONValue
	}
	readonly claims: readonly BriefClaim[]
}

/** Projects a {@link Brief} into a strict `@orkestrel/workflow` phase definition plus per-task metadata. */
export interface BriefPhase {
	readonly definition: {
		readonly id: string
		readonly name: string
		readonly description: string
		readonly tasks: ReadonlyArray<{
			readonly id: string
			readonly name: string
			readonly description: string
			readonly behavior?: string
		}>
		readonly concurrency?: number
		readonly bail?: boolean
	}
	readonly metadata: Readonly<Record<string, Readonly<Record<string, JSONValue>>>>
}

/** Supplies an external `@orkestrel/workflow` `WorkflowResult` snapshot for projection into entries. */
export interface BriefWorkflowInput {
	readonly results: ReadonlyArray<{
		readonly task: string | { readonly id: string }
		readonly status: string
		readonly result?: Result<unknown, { readonly origin: string; readonly message: string }>
		readonly failure?: { readonly origin: string; readonly message: string }
	}>
	readonly fault?: {
		readonly checkpoint: string
		readonly message: string
		readonly task?: string
		readonly attempt?: number
	}
}

/** Configures {@link createEntryContract} event filtering for a target brief. */
export interface EntryContractOptions {
	readonly events?: readonly BriefEvent[]
}

/** Configures a bounded closed-schema micro-ticket projected for small or scratch models. */
export interface TicketOptions {
	readonly schema: string
	readonly fields: readonly string[]
	readonly sources: readonly string[]
	readonly ceiling?: number
	readonly outcome?: string
}

/** Represents one token-bounded prompt unit formatted for scratch and small models. */
export interface Ticket {
	readonly schema: string
	readonly fields: readonly string[]
	readonly sources: readonly string[]
	readonly prompt: string
	readonly tokens: number
	readonly ceiling: number
	readonly outcome?: string
}

/** Discriminates pre-JSON witness lines parsed from a scratch or small model completion. */
export type BriefWitness =
	| {
			readonly witness: 'check'
			readonly field: string
			readonly left: string
			readonly right: string
			readonly relation: 'same' | 'differ'
	  }
	| { readonly witness: 'readings'; readonly field: string; readonly values: readonly string[] }

/** Represents the parsed structured lines of one scratch or small model completion. */
export interface BriefWire {
	readonly witnesses: readonly BriefWitness[]
	readonly record?: Readonly<Record<string, unknown>>
	readonly decision?: BriefWireDecision
}

/** Represents the fail-closed admission result of validating one wire completion. */
export type BriefWireAdmission =
	| { readonly verdict: 'accepted'; readonly entry: SettleEntry; readonly faults: readonly [] }
	| { readonly verdict: 'abstained'; readonly gap: Gap; readonly faults: readonly BriefFault[] }
	| { readonly verdict: 'refused'; readonly faults: readonly BriefFault[]; readonly gap?: Gap }

/** Declares the push observation events emitted by a {@link BriefTrackerInterface}. */
export type BriefTrackerEventMap = {
	readonly settle: readonly [entry: SettleEntry]
	readonly ask: readonly [entry: AskEntry]
	readonly decide: readonly [entry: DecideEntry]
	readonly note: readonly [entry: NoteEntry]
	readonly spend: readonly [entry: SpendEntry]
	readonly limit: readonly [entry: TripEntry | LockEntry]
	readonly trip: readonly [limit: LimitStatus]
	readonly complete: readonly [status: BriefStatus]
	readonly destroy: readonly []
}

/** Configures {@link BriefTrackerInterface} creation with initial entries and hooks. */
export interface BriefTrackerOptions {
	readonly entries?: readonly BriefEntry[]
	readonly on?: EmitterHooks<BriefTrackerEventMap>
	readonly error?: EmitterErrorHandler
}

/** Declares the observable stateful tracker holding a {@link Brief} and its append-only entries. */
export interface BriefTrackerInterface {
	readonly emitter: EmitterInterface<BriefTrackerEventMap>
	readonly brief: Brief
	readonly hash: string
	readonly entries: readonly BriefEntry[]
	readonly status: BriefStatus
	/** Validates and appends one raw entry, returning the next status. */
	add(entry: BriefEntry): BriefStatus
	/** Captures an immutable snapshot of the tracked brief, hash, and entries. */
	snapshot(): BriefRecord
	/** Releases entries and tears down the emitter idempotently. */
	destroy(): void
}
