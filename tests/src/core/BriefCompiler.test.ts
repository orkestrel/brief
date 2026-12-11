import type { Briefing, Gap } from '@src/core'
import type { Interpretation } from '@orkestrel/interpret'
import {
	BriefReadCounter,
	buildChangingInput,
	buildDelegatingInterpret,
	buildUnreadableInput,
	buildThrowingConversion,
	buildForeignReadings,
} from '../../setup.js'
import {
	BriefCompiler,
	briefToSubject,
	buildDirective,
	buildGap,
	buildGateDefinition,
	buildManifest,
	buildOutcome,
	buildProof,
	buildReference,
	createBriefCompiler,
	INTERPRETATION_MEMBERS,
	isBriefError,
} from '@src/core'
import { numberShape, objectShape, optionalShape } from '@orkestrel/contract'
import {
	createExtractor,
	createInterpret,
	INTERPRET_TEXT_LIMIT,
	isInterpretation,
} from '@orkestrel/interpret'
import {
	createDeductiveDefinition,
	createLogicalDefinition,
	createLogicalReasoner,
	createOperation,
	createQuantitativeDefinition,
	createReason,
	createSymbolicDefinition,
	createVariable,
} from '@orkestrel/reason'
import { captureError, createRecorder } from '@orkestrel/test'
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
	buildReadyBrief,
	buildInterpret,
	buildPermissiveEvaluator,
	buildReadyInput,
	AccessorInterpretation,
	ShiftingAccessorInterpretation,
	buildAccessorInterpret,
	buildCountingReason,
	buildFailingInterpret,
	buildForeignInterpret,
	buildSilentReason,
	buildShiftingInterpret,
	buildShiftingReason,
	buildStableReason,
	buildReadyDirective,
	readBriefCode,
} from '../../setup.js'

describe('BriefCompiler pipeline', () => {
	it('names only unmet and unread rules in a borrowed refusal', () => {
		const reason = createReason({
			reasoners: [
				{
					id: 'rules',
					reasoning: 'logical',
					supports: () => true,
					validate: () => ({ valid: true, errors: [], warnings: [] }),
					reason: () => ({
						reasoning: 'logical',
						conclusion: 'unmet',
						count: 1,
						rules: (['met', 'unmet', 'unread'] as const).map((state) => ({
							id: state,
							state,
							premises: [],
							checks: [],
						})),
						success: true,
						trace: [],
						refusals: [],
						faults: [],
						repairs: [],
						defaulted: [],
					}),
				},
			],
		})
		const compiler = createBriefCompiler({ reason })
		try {
			const briefing = compiler.compile(buildReadyInput())
			expect(briefing.verdict?.rules).toHaveLength(3)
			expect(briefing.brief).toBeUndefined()
			expect(briefing.failures[0]?.message).toBe('Gate refused: unmet, unread')
		} finally {
			compiler.destroy()
			reason.destroy()
		}
	})

	it('refuses borrowed unmet and unread conclusions on a ready brief', () => {
		for (const conclusion of ['unmet', 'unread'] as const) {
			const reason = createReason({
				reasoners: [
					{
						id: 'refusal',
						reasoning: 'logical',
						supports: () => true,
						validate: () => ({ valid: true, errors: [], warnings: [] }),
						reason: () => ({
							reasoning: 'logical',
							conclusion,
							rules: [],
							count: 0,
							success: true,
							trace: [],
							refusals: [],
							faults: [],
							repairs: [],
							defaulted: [],
						}),
					},
				],
			})
			const compiler = createBriefCompiler({ reason })
			try {
				const briefing = compiler.compile(buildReadyInput())
				expect(briefing.verdict?.conclusion).toBe(conclusion)
				expect(briefing.brief).toBeUndefined()
				expect(briefing.failures[0]?.code).toBe('BLOCKED')
			} finally {
				compiler.destroy()
				reason.destroy()
			}
		}
	})

	it('skips the interpret stage when the input carries no text', () => {
		const compiler = createBriefCompiler()
		const briefing = compiler.compile(buildReadyInput())
		expect(briefing.stages.map((record) => record.stage)).toStrictEqual(['draft', 'gate', 'pin'])
		expect(briefing.interpretation).toBeUndefined()
		expect(briefing.brief).toBeDefined()
		compiler.destroy()
	})

	it('runs all four stages when the input carries text', () => {
		const compiler = createBriefCompiler({
			interpret: buildInterpret('migrate', 'code', true),
			actions: { migrate: 'migrate' },
			domains: { code: 'code' },
		})
		const briefing = compiler.compile({
			text: 'migrate the 3 stores to the new driver seam',
			outcomes: [buildOutcome(1, 'all three stores implement the driver seam')],
			proofs: [buildProof('the core project passes', 'npm run test:src:core')],
		})
		expect(briefing.stages.map((record) => record.stage)).toStrictEqual([
			'interpret',
			'draft',
			'gate',
			'pin',
		])
		expect(briefing.stages.every((record) => record.error === undefined)).toBe(true)
		// The text lives on the interpretation, not echoed onto the briefing.
		expect(briefing.interpretation?.text).toBe('migrate the 3 stores to the new driver seam')
		expect(briefing.interpretation?.intent.action).toBe('migrate')
		expect(briefing.brief?.directive).toEqual({
			operation: 'migrate',
			domain: 'code',
			statement: 'Migrate the 3 stores to the new driver seam.',
		})
		expect(briefing.brief?.givens).toEqual([{ category: 'extracted', name: 'count', value: '3' }])
		expect(briefing.brief).toBeDefined()
		compiler.destroy()
	})

	it('pins the emitted brief', () => {
		const compiler = createBriefCompiler()
		const briefing = compiler.compile(buildReadyInput())
		expect(briefing.brief?.hash).toMatch(/^[0-9a-f]{8}$/u)
		expect(briefing.brief?.trace).toBe('refactor/code · outcomes:1 · gaps:0/0 · proofs:1')
		compiler.destroy()
	})

	it('produces the same briefing for the same input', () => {
		const compiler = createBriefCompiler()
		const first = compiler.compile(buildReadyInput())
		const second = compiler.compile(buildReadyInput())
		expect(first.digest).toBe(second.digest)
		expect(first.brief).toEqual(second.brief)
		compiler.destroy()
	})

	it('merges caller sections over the derived draft and accumulates gaps and givens', () => {
		const compiler = createBriefCompiler({
			interpret: buildInterpret('migrate', 'code', true),
			actions: { migrate: 'migrate' },
			domains: { code: 'code' },
		})
		const briefing = compiler.compile({
			text: 'migrate the 3 stores',
			directive: buildDirective('plan', 'ops', 'Plan the store migration.'),
			givens: [{ category: 'convention', name: 'indentation', value: 'tabs' }],
			gaps: [buildGap('rules', 'Keep the wording?')],
			assumptions: ['Wording is preserved.'],
			outcomes: [buildOutcome(1, 'the plan lands')],
			proofs: [buildProof('checks pass', 'npm run check')],
		})
		expect(briefing.brief?.directive).toEqual({
			operation: 'plan',
			domain: 'ops',
			statement: 'Plan the store migration.',
		})
		expect(briefing.brief?.givens).toEqual([
			{ category: 'extracted', name: 'count', value: '3' },
			{ category: 'convention', name: 'indentation', value: 'tabs' },
		])
		expect(briefing.brief?.gaps).toEqual([
			{ field: 'rules', question: 'Keep the wording?', blocking: false },
		])
		compiler.destroy()
	})

	it('records each stage input and output', () => {
		const compiler = createBriefCompiler()
		const briefing = compiler.compile(buildReadyInput())
		const gateRecord = briefing.stages.find((record) => record.stage === 'gate')
		expect(gateRecord?.input).toEqual(briefToSubject(briefing.brief ?? buildReadyBrief()))
		expect(gateRecord?.output).toBe(briefing.verdict)
		expect(briefing.stages.find((record) => record.stage === 'pin')?.output).toBe(briefing.brief)
	})
})

describe('BriefCompiler fail-closed paths', () => {
	it('blocks on a blocking gap, carrying the questions and no brief', () => {
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({
			...buildReadyInput(),
			gaps: [
				buildGap('output', 'Diff or full files?', { blocking: true, candidates: ['diff', 'code'] }),
			],
		})
		expect(briefing.brief).toBeUndefined()
		expect(briefing.brief).toBeUndefined()
		expect(briefing.questions).toEqual([
			{
				field: 'output',
				question: 'Diff or full files?',
				blocking: true,
				candidates: ['diff', 'code'],
			},
		])
		expect(briefing.failures).toStrictEqual([
			{ stage: 'gate', code: 'BLOCKED', message: '1 blocking gap(s)' },
		])
		expect(briefing.verdict?.conclusion).toBe('unmet')
		expect(briefing.verdict?.trace.length).toBeGreaterThan(0)
		expect(briefing.stages.map((record) => record.stage)).toStrictEqual(['draft', 'gate'])
		compiler.destroy()
	})

	it('refuses an unready brief even when a borrowed reasoner answers met to everything', () => {
		// The engine is BORROWED through a documented option, so its verdict narrates and never
		// decides. `evaluator` is @orkestrel/reason's own published injection point, so this
		// drives the real reasoner rather than replacing project-owned behaviour — and it is
		// the control the previous version of this test lacked: it supplied the DEFAULT engine,
		// which refuses these briefs anyway, so it would have passed with the guard deleted.
		const permissive = createReason({
			reasoners: [createLogicalReasoner({ evaluator: buildPermissiveEvaluator() })],
		})
		const compiler = createBriefCompiler({ reason: permissive })

		const verdict = compiler.gate(buildReadyBrief({ proofs: [] }))
		expect(verdict.conclusion).toBe('met') // the engine really does say yes

		for (const unready of [
			{ ...buildReadyInput(), proofs: [] },
			{ ...buildReadyInput(), outcomes: [] },
			{ ...buildReadyInput(), gaps: [buildGap('output', 'Diff or files?', { blocking: true })] },
			{
				...buildReadyInput(),
				directive: buildDirective('plan', 'ops', 'Do one thing. Then another.'),
			},
		]) {
			const briefing = compiler.compile(unready)
			expect(briefing.brief).toBeUndefined()
			expect(briefing.brief).toBeUndefined()
			expect(briefing.failures.map((entry) => entry.code)).toStrictEqual(['BLOCKED'])
		}

		// The control: the same permissive engine still emits a genuinely ready brief.
		expect(compiler.compile(buildReadyInput()).brief).toBeDefined()
		compiler.destroy()
		permissive.destroy()
	})

	it('freezes the INCOMPLETE briefing as hard as the complete one', () => {
		// The refusal is this package's headline artifact, and it was the mutable one: nothing
		// in the incomplete path was frozen, so `failures.pop()` dropped the BLOCKED marker the
		// digest already attested to.
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({
			...buildReadyInput(),
			gaps: [buildGap('output', 'Diff or files?', { blocking: true })],
		})
		expect(briefing.brief).toBeUndefined()
		expect(Object.isFrozen(briefing)).toBe(true)
		expect(Object.isFrozen(briefing.stages)).toBe(true)
		expect(Object.isFrozen(briefing.failures)).toBe(true)
		expect(Object.isFrozen(briefing.questions)).toBe(true)
		// Each record too: freezing the array alone still lets a member be swapped.
		for (const record of briefing.stages) expect(Object.isFrozen(record)).toBe(true)
		compiler.destroy()
	})

	it('freezes every stage record on the complete path too', () => {
		const compiler = createBriefCompiler()
		const briefing = compiler.compile(buildReadyInput())
		expect(briefing.brief).toBeDefined()
		for (const record of briefing.stages) expect(Object.isFrozen(record)).toBe(true)
		compiler.destroy()
	})

	it('freezes each failure, not only the array that holds them', () => {
		// `digest` attests to `failures`, so a writable member moves what the digest describes.
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
		})
		expect(briefing.failures.length).toBeGreaterThan(0)
		for (const failure of briefing.failures) expect(Object.isFrozen(failure)).toBe(true)
		compiler.destroy()
	})

	it('reads the caller input exactly once, so the replay cannot describe another call', () => {
		// Reading per stage let a getter answer differently each time: the draft record said it
		// was handed one outcome while its own output carried two.
		const reads = new BriefReadCounter()
		const shifting = buildChangingInput(reads)
		const compiler = createBriefCompiler()
		const briefing = compiler.compile(shifting)
		const drafted = briefing.stages.find((record) => record.stage === 'draft')
		expect(reads.count).toBe(1)
		expect(drafted?.input.outcomes).toHaveLength(1)
		expect(drafted?.output?.outcomes).toHaveLength(1)
		expect(briefing.brief?.outcomes).toHaveLength(1)
		compiler.destroy()
	})

	it('contains a throwing getter instead of letting a foreign error escape', () => {
		// `compile` promises it never throws for a brief it cannot emit. A getter on the input
		// used to propagate straight out as whatever it threw.
		const hostile = buildUnreadableInput()
		const compiler = createBriefCompiler()
		const briefing = compiler.compile(hostile)
		expect(briefing.brief).toBeUndefined()
		expect(briefing.brief).toBeUndefined()
		expect(briefing.failures.map((entry) => entry.code)).toStrictEqual(['DRAFT_FAILED'])
		expect(briefing.failures[0]?.message).toContain('hostile text getter')
		compiler.destroy()
	})

	it('records a thrown value that cannot be read as a non-empty failure message', () => {
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
			get text(): string {
				throw buildThrowingConversion()
			},
		})
		expect(briefing.brief).toBeUndefined()
		expect(briefing.failures).toStrictEqual([
			{ stage: 'draft', code: 'DRAFT_FAILED', message: 'unknown failure' },
		])
		expect(briefing.stages).toStrictEqual([{ stage: 'draft', input: {}, error: 'unknown failure' }])
		compiler.destroy()
	})

	it('records a thrown error with an empty message as a non-empty failure message', () => {
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
			get text(): string {
				throw new Error('')
			},
		})
		expect(briefing.failures).toStrictEqual([
			{ stage: 'draft', code: 'DRAFT_FAILED', message: 'unknown failure' },
		])
		compiler.destroy()
	})

	it('records an input the caller cannot move after the call', () => {
		const outcomes = [buildOutcome(1, 'shipped')]
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({ ...buildReadyInput(), outcomes })
		const drafted = briefing.stages.find((record) => record.stage === 'draft')
		outcomes.push(buildOutcome(2, 'forged'))
		// Both halves of the record, not only the output the earlier version checked.
		expect(drafted?.input.outcomes).toHaveLength(1)
		expect(drafted?.output?.outcomes).toHaveLength(1)
		expect(Object.isFrozen(briefing)).toBe(true)
		expect(Object.isFrozen(briefing.stages)).toBe(true)
		compiler.destroy()
	})

	it('records a replay that a later mutation of the caller input cannot change', () => {
		const outcomes = [buildOutcome(1, 'shipped')]
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({ ...buildReadyInput(), outcomes })
		const drafted = briefing.stages.find((record) => record.stage === 'draft')
		const before = drafted?.output?.outcomes.length
		outcomes.push(buildOutcome(2, 'forged'))
		expect(drafted?.output?.outcomes.length).toBe(before)
		expect(drafted?.output?.outcomes).toHaveLength(1)
		compiler.destroy()
	})

	it('names the unmet rules when the gate refuses for another reason', () => {
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
		})
		expect(briefing.brief).toBeUndefined()
		expect(briefing.questions).toEqual([])
		// The MEASURED refusal, named from findUnmetRules — the rules that actually decided, without
		// the derived conjunction they roll up into.
		expect(briefing.failures[0]?.message).toBe('Gate refused: proven')
		compiler.destroy()
	})

	it('refuses a brief whose authority no manifest partition opens', () => {
		// The cross-section check the merged `Reference` makes possible: `authority` and every
		// manifest partition hold one record type, so the two are comparable by path. Driven
		// through `compile` rather than the leaf, because the gate is where it has to bite.
		const compiler = createBriefCompiler()
		// Banned outright.
		const banned = compiler.compile({
			directive: buildReadyDirective(),
			authority: [buildReference('AGENTS.md', 'project law')],
			manifest: buildManifest({ forbidden: [buildReference('AGENTS.md', 'out of scope')] }),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		expect(banned.brief).toBeUndefined()
		expect(banned.failures[0]?.message).toBe('Gate refused: granted')
		// Never granted at all. A forbidden-only check let this compile, projecting an authority
		// the executor has no permission to open — the emptiest possible manifest, and the whole
		// reason the rule is "every authority is granted" rather than "none is forbidden".
		const ungranted = compiler.compile({
			directive: buildReadyDirective(),
			authority: [buildReference('AGENTS.md', 'project law')],
			manifest: buildManifest(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		expect(ungranted.brief).toBeUndefined()
		expect(ungranted.failures[0]?.message).toBe('Gate refused: granted')
		// The control: granted by `locked`, and it compiles.
		const allowed = compiler.compile({
			directive: buildReadyDirective(),
			authority: [buildReference('AGENTS.md', 'project law')],
			manifest: buildManifest({ locked: [buildReference('AGENTS.md', 'read, never written')] }),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		expect(allowed.brief).toBeDefined()
		compiler.destroy()
	})

	it('reads each constructor option exactly once, so ownership cannot invert', () => {
		// `compile` already takes ONE reading of its input because a second lets a getter answer
		// differently. The constructor did not: it decided ownership from read one and stored
		// read two, so a borrowed engine could be destroyed and a self-made one leaked.
		//
		// Driven with two REAL engines rather than an undefined-then-engine getter: under
		// `exactOptionalPropertyTypes` a getter typed `InterpretInterface | undefined` is not
		// assignable to the options, so the undefined vector needs a cast or an untyped JS
		// caller. The one-reading property is what the fix establishes, and this pins it
		// directly and type-validly.
		const first = createInterpret()
		const second = createInterpret()
		const reads = new BriefReadCounter()
		const compiler = new BriefCompiler({
			get interpret() {
				return reads.next() === 1 ? first : second
			},
		})
		expect(reads.count).toBe(1)
		// The stored engine IS the one ownership was decided from. Reading twice stored the
		// second answer while deciding from the first.
		expect(compiler.interpret).toBe(first)
		compiler.destroy()
		first.destroy()
		second.destroy()

		// The control: a plainly-supplied engine is read once and borrowed.
		const borrowed = createInterpret()
		const plainReads = new BriefReadCounter()
		const third = new BriefCompiler({
			get interpret() {
				plainReads.next()
				return borrowed
			},
		})
		expect(plainReads.count).toBe(1)
		expect(third.interpret).toBe(borrowed)
		third.destroy()
		borrowed.destroy()
	})

	it('records a deeply frozen stage input, so the replay cannot be rewritten', () => {
		// `Briefing` is documented as the replayable outcome and its `digest` attests to what
		// the stages hold. A shallow freeze left every nested array writable, so a consumer
		// could rewrite the recorded input after the digest describing it was sealed.
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		const drafted = briefing.stages.find((record) => record.stage === 'draft')
		expect(drafted?.stage).toBe('draft')
		const recorded = drafted?.stage === 'draft' ? drafted.input : undefined
		expect(recorded).toBeDefined()
		expect(Object.isFrozen(recorded)).toBe(true)
		// The nested array is the half a shallow freeze left writable.
		expect(recorded?.outcomes).toHaveLength(1)
		expect(Object.isFrozen(recorded?.outcomes)).toBe(true)
		expect(Object.isFrozen(recorded?.outcomes?.[0])).toBe(true)
		compiler.destroy()
	})

	it('hands every block listener the same frozen array the briefing carries', () => {
		// Observation is a side-channel: a listener reads what the briefing holds and can change
		// nothing. Emitting a separate mutable array let one listener rewrite what the next was
		// handed, and neither saw the record the digest attests to.
		const compiler = createBriefCompiler()
		const seen: Array<readonly Gap[]> = []
		compiler.emitter.on('block', (questions) => {
			seen.push(questions)
		})
		compiler.emitter.on('block', (questions) => {
			seen.push(questions)
		})
		const briefing = compiler.compile({
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
			gaps: [buildGap('output', 'Diff or files?', { blocking: true })],
		})
		expect(seen).toHaveLength(2)
		expect(seen[0]).toBe(briefing.questions)
		expect(seen[1]).toBe(briefing.questions)
		expect(Object.isFrozen(briefing.questions)).toBe(true)
		compiler.destroy()
	})

	it('owns the verdict it records, rather than aliasing the borrowed engine', () => {
		// The verdict comes from a BORROWED engine, and nothing in `ReasonInterface` promises a
		// fresh object per call. An engine pooling one mutable result rewrote the verdict of a
		// briefing already returned, so the recorded value is cloned and frozen like the draft
		// input — a `Briefing` is documented as replayable.
		const compiler = createBriefCompiler()
		const briefing = compiler.compile(buildReadyInput())
		expect(briefing.verdict).toBeDefined()
		expect(Object.isFrozen(briefing.verdict)).toBe(true)
		expect(Object.isFrozen(briefing.verdict?.rules)).toBe(true)
		expect(Object.isFrozen(briefing.verdict?.rules[0])).toBe(true)
		const recorded = briefing.stages.find((entry) => entry.stage === 'gate')
		expect(Object.isFrozen(recorded?.stage === 'gate' ? recorded.output : undefined)).toBe(true)
		compiler.destroy()
	})

	it('translates a borrowed reasoner throwing into a BriefError', () => {
		// Guide clause 7: every throw out of this module is a `BriefError` an `isBriefError`
		// catch narrows. A borrowed engine the caller already destroyed throws its OWN error,
		// which leaked straight through `gate`.
		const borrowed = createReason({ reasoners: [createLogicalReasoner()] })
		const compiler = createBriefCompiler({ reason: borrowed })
		borrowed.destroy()
		const failure = captureError(() => compiler.gate(buildReadyBrief()))
		expect(isBriefError(failure)).toBe(true)
		expect(readBriefCode(failure)).toBe('GATE_FAILED')
		// And `compile` still contains it rather than throwing.
		const briefing = compiler.compile(buildReadyInput())
		expect(briefing.brief).toBeUndefined()
		expect(briefing.failures[0]?.code).toBe('GATE_FAILED')
		compiler.destroy()
	})

	it('reads a borrowed verdict exactly once, whatever the engine answers on a second read', () => {
		// The property, not the symptom. A foreign object's read COUNT is this package's
		// decision, so a briefing must not depend on it: `gate` owns the verdict at arrival and
		// validates the owned copy, so every later read is of this compiler's own frozen value.
		//
		// Driven with an engine whose every verdict member is a counting getter, and compared
		// against a static engine returning each member's FIRST answer. Equal briefings mean one
		// reading — and it covers every member at once, including ones added later.
		const counted = createBriefCompiler({ reason: buildCountingReason() })
		const first = counted.compile(buildReadyInput())
		counted.destroy()

		const stable = createBriefCompiler({ reason: buildStableReason() })
		const second = stable.compile(buildReadyInput())
		stable.destroy()

		expect(first.verdict).toStrictEqual(second.verdict)
		expect(first.brief !== undefined).toBe(second.brief !== undefined)
		expect(first.failures).toStrictEqual(second.failures)
	})

	it('uses one captured conclusion and rule set from an uncloneable shifting verdict', () => {
		const compiler = createBriefCompiler({ reason: buildShiftingReason() })
		const briefing = compiler.compile(buildReadyInput())
		expect(briefing.brief).toBeUndefined()
		expect(briefing.verdict?.conclusion).toBe('unmet')
		expect(briefing.verdict?.rules.map((entry) => entry.id)).toStrictEqual(['captured'])
		expect(briefing.failures[0]?.message).toBe('Gate refused: captured')
		compiler.destroy()
	})

	it('names the cause when a borrowed reasoner refuses without naming a rule', () => {
		// The one case where the supplied engine is the sole decider rendered as
		// `Gate refused: ` — a refusal with its cause cut off.
		const compiler = createBriefCompiler({ reason: buildSilentReason() })
		const briefing = compiler.compile(buildReadyInput())
		expect(briefing.brief).toBeUndefined()
		expect(briefing.failures[0]?.message).toBe(
			'Gate refused: the supplied reasoner named no failing rule',
		)
		compiler.destroy()
	})

	it('digests a refused outcome by its draft, so two different refusals differ', () => {
		// `digest` is documented as identifying the outcome and offered as a cache key. Digesting
		// only questions and failures gave EVERY ordinary refusal one value — two entirely
		// different requests refused for "no proofs" were indistinguishable.
		const compiler = createBriefCompiler()
		const shared = { outcomes: [buildOutcome(1, 'x')] }
		const one = compiler.compile({ ...shared, directive: buildReadyDirective() })
		const two = compiler.compile({
			...shared,
			directive: buildDirective('plan', 'ops', 'Plan the release.'),
		})
		expect(one.brief).toBeUndefined()
		expect(two.brief).toBeUndefined()
		expect(one.failures).toStrictEqual(two.failures)
		expect(one.digest).not.toBe(two.digest)
		// The control: the same request refused twice keeps one digest.
		expect(compiler.compile({ ...shared, directive: buildReadyDirective() }).digest).toBe(
			one.digest,
		)
		compiler.destroy()
	})

	it('owns a foreign value without narrowing it, so a non-JSON entity cannot slip the gate', () => {
		// The fail-open this boundary exists to prevent. `Entity.value` is declared `unknown`, so
		// a function is a CONFORMING value — but the ownership boundary cloned unconditionally,
		// the clone threw, the interpret stage was contained as failed, and with the
		// interpretation went the ambiguities it had derived. `findBlockingGaps` was empty, the
		// gate passed, and a brief was emitted for a request the same code refused a moment
		// earlier with a JSON-expressible value in the same field.
		//
		// The following runs must be INDISTINGUISHABLE. That is the property; the refusal is
		// only how it shows.
		const readings = buildForeignReadings().map((value) => {
			const compiler = createBriefCompiler({
				interpret: buildForeignInterpret(value),
				actions: { migrate: 'migrate' },
				domains: { code: 'code' },
			})
			const briefing = compiler.compile({
				text: 'migrate the stores',
				directive: buildReadyDirective(),
				outcomes: [buildOutcome(1, 'x')],
				proofs: [buildProof('x', 'npm test')],
			})
			compiler.destroy()
			return {
				emitted: briefing.brief !== undefined,
				questions: briefing.questions.length,
				read: briefing.interpretation !== undefined,
				codes: briefing.failures.map((entry) => entry.code),
			}
		})
		expect(readings[0]).toStrictEqual({
			emitted: false,
			questions: 1,
			read: true,
			codes: ['BLOCKED'],
		})
		expect(readings[1]).toStrictEqual(readings[0])
	})

	it('refuses a conforming engine result the ownership clone cannot carry, with a coded failure', () => {
		// A class instance satisfies `Interpretation` through prototype getters, and
		// `structuredClone` keeps own members only, so the owned copy arrives with every member
		// missing. Before the stage guarded with interprets' published `isInterpretation`, the
		// draft dereferenced `intent` off that empty copy and threw a raw TypeError out of
		// `compile`; the stage instead records INTERPRET_FAILED and the refusal names the unread
		// request.
		const compiler = createBriefCompiler({
			interpret: buildAccessorInterpret(),
			actions: { migrate: 'migrate' },
			domains: { code: 'code' },
		})
		const briefing = compiler.compile({
			text: 'migrate the stores',
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		compiler.destroy()
		expect(briefing.failures[0]?.stage).toBe('interpret')
		expect(briefing.failures[0]?.code).toBe('INTERPRET_FAILED')
		const record = briefing.stages.find((entry) => entry.stage === 'interpret')
		expect(record?.stage === 'interpret' ? record.error : undefined).toBe(
			'The interpret engine returned a non-interpretation result',
		)
		expect(briefing.brief).toBeUndefined()
		expect(briefing.questions[0]?.blocking).toBe(true)
	})

	it('captures a supplied prototype-accessor interpretation instead of refusing it', () => {
		// The whole-input snapshot clone-drops prototype members before the supplied-door
		// guard runs, so a CONFORMING class-instance interpretation arrived empty and was
		// refused — a wrong refusal against a valid caller. The capture fallback materializes
		// the published members into a frozen view: the published contract is wider than the
		// whole-input copy mechanism.
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({
			interpretation: new AccessorInterpretation(),
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		compiler.destroy()
		expect(briefing.interpretation?.digest).toBe('accessor')
		expect(briefing.failures.map((entry) => entry.code)).not.toContain('INTERPRET_FAILED')
	})

	it('materializes every published member of a captured interpretation', () => {
		// The capture list decides what survives a prototype-accessor value, so a member missing
		// from it is a member the captured view drops — silently, and past the guard that would
		// have caught an empty copy. The equality assertion compares the list against interprets
		// own declaration, so a member added upstream fails the typecheck rather than the guard.
		// The engine reading is the second mechanism: a real interpretation must carry no member
		// the list does not name.
		const engine = createInterpret()
		const live = engine.interpret('migrate the stores')
		engine.destroy()
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({
			interpretation: new AccessorInterpretation(),
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		compiler.destroy()
		expectTypeOf<(typeof INTERPRETATION_MEMBERS)[number]>().toEqualTypeOf<keyof Interpretation>()
		expect(
			Object.keys(live).filter((key) => !INTERPRETATION_MEMBERS.some((member) => member === key)),
		).toStrictEqual([])
		const captured: object = briefing.interpretation ?? {}
		expect(
			INTERPRETATION_MEMBERS.filter((member) => !Object.hasOwn(captured, member)),
		).toStrictEqual([])
	})

	it('drafts from the captured answers of a supplied prototype-accessor interpretation', () => {
		const compiler = createBriefCompiler({
			actions: { migrate: 'migrate', audit: 'audit' },
			domains: { code: 'code', ops: 'ops' },
		})
		const briefing = compiler.compile({
			interpretation: new ShiftingAccessorInterpretation(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		expect(briefing.interpretation?.digest).toBe('captured')
		expect(briefing.brief?.directive).toEqual({
			operation: 'migrate',
			domain: 'code',
			statement: 'Migrate the captured stores.',
		})
		expect(briefing.brief?.givens).toEqual([
			{ category: 'computed', name: 'reading', value: 'captured' },
		])
		compiler.destroy()
	})

	it('captures shifting engine getters while carrying a function-valued entity by reference', () => {
		const compiler = createBriefCompiler({
			interpret: buildShiftingInterpret(),
			actions: { migrate: 'migrate', audit: 'audit' },
			domains: { code: 'code', ops: 'ops' },
		})
		const briefing = compiler.compile({
			text: 'migrate the captured stores',
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		expect(briefing.interpretation?.digest).toBe('captured')
		expect(briefing.interpretation?.entities[0]?.value).toBe(Math.max)
		expect(briefing.failures).toStrictEqual([])
		expect(briefing.brief?.directive).toEqual({
			operation: 'migrate',
			domain: 'code',
			statement: 'Migrate the captured stores.',
		})
		compiler.destroy()
	})

	it('refuses a supplied interpretation that is malformed live, with a coded failure', () => {
		// `structuredClone(new AccessorInterpretation())` is still typed `Interpretation` and
		// is empty at runtime — a type-admitted malformed supplied vector. The capture fallback
		// must not rescue it: the live value fails the same guard the snapshot copy failed.
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({
			interpretation: structuredClone(new AccessorInterpretation()),
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		compiler.destroy()
		expect(briefing.interpretation).toBeUndefined()
		expect(briefing.failures[0]?.code).toBe('INTERPRET_FAILED')
		expect(briefing.brief).toBeUndefined()
	})

	it('contains an interpret failure and REFUSES, because the request went unread', () => {
		// `@orkestrel/interpret` contains its own stage failures, so this needs a foreign engine —
		// which `BriefCompilerOptions.interpret` publishes as a seam.
		//
		// Containing the failure is right; letting it through the gate is not. The stage would
		// have produced the request's ambiguities, so a failure DELETES evidence — and a failure
		// that removes evidence must never read as evidence of readiness.
		const compiler = createBriefCompiler({
			interpret: buildFailingInterpret(),
			actions: { migrate: 'migrate' },
			domains: { code: 'code' },
		})
		const briefing = compiler.compile({
			text: 'migrate the stores',
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		expect(briefing.failures[0]?.stage).toBe('interpret')
		expect(briefing.failures[0]?.code).toBe('INTERPRET_FAILED')
		const record = briefing.stages.find((entry) => entry.stage === 'interpret')
		expect(record?.stage === 'interpret' ? record.error : undefined).toBe(
			'the interpret engine failed',
		)
		// Contained, not thrown — and refused, with the unknown visible as a question the caller
		// can answer rather than as silence.
		expect(briefing.brief).toBeUndefined()
		expect(briefing.questions.map((entry) => entry.field)).toStrictEqual(['gaps'])
		expect(briefing.questions[0]?.blocking).toBe(true)

		// A supplied interpretation retains its own unanswered question rather than gaining a synthetic gap.
		const carried = compiler.compile({
			text: 'migrate the stores',
			interpretation: buildInterpret('migrate', 'code', true).interpret('migrate the stores'),
			directive: buildReadyDirective(),
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'npm test')],
		})
		expect(carried.brief).toBeUndefined()
		expect(carried.interpretation?.subject).toBeUndefined()
		expect(carried.questions).toEqual([
			{
				field: 'count',
				question: 'What is the value for count?',
				blocking: true,
				fault: { reason: 'missing', path: ['count'], expected: 'number' },
			},
		])
		expect(carried.verdict?.conclusion).toBe('unmet')
		compiler.destroy()
	})

	it('contains a draft failure rather than throwing when no directive can be derived', () => {
		const compiler = createBriefCompiler()
		const briefing = compiler.compile({ proofs: [buildProof('x', 'y')] })
		expect(briefing.brief).toBeUndefined()
		expect(briefing.brief).toBeUndefined()
		expect(briefing.verdict).toBeUndefined()
		expect(briefing.failures).toStrictEqual([
			{
				stage: 'draft',
				code: 'DRAFT_FAILED',
				message:
					'No directive: supply BriefInput.directive, or map the intent through the actions and domains vocabularies',
			},
		])
		expect(briefing.stages).toStrictEqual([
			{
				stage: 'draft',
				input: { proofs: [{ text: 'x', command: 'y' }] },
				error: briefing.failures[0]?.message,
			},
		])
		// A failed phase carries `error` and no `output`; there is no second stored flag to
		// drift away from it.
		expect(
			briefing.stages.every((record) => record.error === undefined || !('output' in record)),
		).toBe(true)
		compiler.destroy()
	})

	it('blocks on the language pipeline own required ambiguity when no recipe matches', () => {
		const compiler = createBriefCompiler({
			interpret: buildInterpret('migrate', 'code', false),
			actions: { migrate: 'migrate' },
			domains: { code: 'code' },
		})
		const briefing = compiler.compile({
			text: 'migrate the 3 stores',
			outcomes: [buildOutcome(1, 'x')],
			proofs: [buildProof('x', 'y')],
		})
		expect(briefing.brief).toBeUndefined()
		expect(briefing.questions).toHaveLength(1)
		expect(briefing.questions[0]?.blocking).toBe(true)
		compiler.destroy()
	})

	it('reports GATE_FAILED when the reason engine has no logical reasoner', () => {
		const compiler = createBriefCompiler({ reason: createReason() })
		const briefing = compiler.compile(buildReadyInput())
		expect(briefing.brief).toBeUndefined()
		expect(briefing.verdict).toBeUndefined()
		expect(briefing.failures.map((entry) => entry.code)).toStrictEqual(['GATE_FAILED'])
		compiler.destroy()
	})
})

describe('BriefCompiler gate', () => {
	it('returns the traceable logical verdict for one brief', () => {
		const compiler = createBriefCompiler()
		const verdict = compiler.gate(buildReadyBrief())
		expect(verdict.reasoning).toBe('logical')
		expect(verdict.conclusion).toBe('met')
		expect(verdict.rules.map((entry) => entry.id)).toStrictEqual(
			buildGateDefinition().rules.map((entry) => entry.id),
		)
		expect(verdict.trace.length).toBeGreaterThan(0)
		compiler.destroy()
	})

	it('refuses a brief that misses one readiness rule', () => {
		const compiler = createBriefCompiler()
		expect(compiler.gate(buildReadyBrief({ proofs: [] })).conclusion).toBe('unmet')
		compiler.destroy()
	})
})

describe('BriefCompiler observation', () => {
	it('emits compile for a complete briefing and block for an incomplete one, never both', () => {
		const compiled = createRecorder<readonly [Briefing]>()
		const blocked = createRecorder<readonly [readonly Gap[]]>()
		const compiler = createBriefCompiler({
			on: { compile: compiled.handler, block: blocked.handler },
		})

		compiler.compile(buildReadyInput())
		expect(compiled.count).toBe(1)
		expect(blocked.count).toBe(0)

		compiler.compile({ ...buildReadyInput(), gaps: [buildGap('output', 'q', { blocking: true })] })
		expect(compiled.count).toBe(1)
		expect(blocked.count).toBe(1)
		expect(blocked.calls[0]?.[0]).toHaveLength(1)
		compiler.destroy()
	})

	it('emits the compile event after the briefing it reports', () => {
		const compiled = createRecorder<readonly [Briefing]>()
		const compiler = createBriefCompiler({ on: { compile: compiled.handler } })
		const briefing = compiler.compile(buildReadyInput())
		expect(compiled.calls[0]?.[0]).toBe(briefing)
		compiler.destroy()
	})

	it('emits error when a stage throws', () => {
		const failures = createRecorder<readonly [unknown]>()
		const compiler = createBriefCompiler({ on: { error: failures.handler } })
		compiler.compile({ proofs: [buildProof('x', 'y')] })
		expect(failures.count).toBe(1)
		expect(isBriefError(failures.calls[0]?.[0])).toBe(true)
		compiler.destroy()
	})

	it('routes a throwing listener to the error handler and keeps its siblings running', () => {
		const handled = createRecorder<readonly [unknown, string]>()
		const survivor = createRecorder<readonly [Briefing]>()
		const compiler = new BriefCompiler({
			on: { compile: survivor.handler },
			error: handled.handler,
		})
		compiler.emitter.on('compile', () => {
			throw new Error('listener boom')
		})
		compiler.compile(buildReadyInput())
		expect(survivor.count).toBe(1)
		expect(handled.count).toBe(1)
		expect(handled.calls[0]?.[1]).toBe('compile')
		compiler.destroy()
	})

	it('emits destroy once and tears the emitter down last', () => {
		const stopped = createRecorder<readonly []>()
		const compiler = createBriefCompiler({ on: { destroy: stopped.handler } })
		compiler.destroy()
		compiler.destroy()
		expect(stopped.count).toBe(1)
		expect(compiler.emitter.destroyed).toBe(true)
	})
})

describe('BriefCompiler engine ownership', () => {
	it('destroys the engines it created', () => {
		const compiler = createBriefCompiler()
		const owned = compiler.interpret
		const reasoner = compiler.reason
		compiler.destroy()
		expect(owned.emitter.destroyed).toBe(true)
		expect(reasoner.emitter.destroyed).toBe(true)
	})

	it('leaves a borrowed engine alive', () => {
		const borrowed = createInterpret()
		const shared = createReason({ reasoners: [createLogicalReasoner()] })
		const compiler = createBriefCompiler({ interpret: borrowed, reason: shared })
		expect(compiler.interpret).toBe(borrowed)
		expect(compiler.reason).toBe(shared)
		compiler.destroy()
		expect(borrowed.emitter.destroyed).toBe(false)
		expect(shared.emitter.destroyed).toBe(false)
		borrowed.destroy()
		shared.destroy()
	})

	it('destroys only the engine it owns when one is borrowed', () => {
		const borrowed = createInterpret()
		const compiler = createBriefCompiler({ interpret: borrowed })
		const owned = compiler.reason
		compiler.destroy()
		expect(borrowed.emitter.destroyed).toBe(false)
		expect(owned.emitter.destroyed).toBe(true)
		borrowed.destroy()
	})
})

describe('BriefCompiler teardown', () => {
	it('refuses compile and gate after destroy', () => {
		const compiler = createBriefCompiler()
		compiler.destroy()
		expect(() => compiler.compile(buildReadyInput())).toThrow('BriefCompiler has been destroyed')
		expect(() => compiler.gate(buildReadyBrief())).toThrow('BriefCompiler has been destroyed')
	})

	it('throws a narrowable DESTROYED error', () => {
		const compiler = createBriefCompiler()
		compiler.destroy()
		const error = captureError(() => compiler.gate(buildReadyBrief()))
		expect(isBriefError(error)).toBe(true)
		expect(readBriefCode(error)).toBe('DESTROYED')
	})

	it('keeps the getters working after destroy', () => {
		const compiler = createBriefCompiler()
		compiler.destroy()
		expect(compiler.emitter.destroyed).toBe(true)
		expect(compiler.interpret).toBeDefined()
		expect(compiler.reason).toBeDefined()
	})
})

describe('BriefCompiler Wave 5 capacity, segmentation, conflicts, and option guards', () => {
	it('refuses unknown, mistyped, and throwing constructor options with BriefError INVALID', () => {
		const unknown = captureError(() =>
			Reflect.apply(createBriefCompiler, undefined, [{ surplus: true }]),
		)
		expect(isBriefError(unknown)).toBe(true)
		expect(readBriefCode(unknown)).toBe('INVALID')

		const badInterpret = captureError(() =>
			Reflect.apply(createBriefCompiler, undefined, [{ interpret: {} }]),
		)
		expect(isBriefError(badInterpret)).toBe(true)
		expect(readBriefCode(badInterpret)).toBe('INVALID')

		const badReason = captureError(() =>
			Reflect.apply(createBriefCompiler, undefined, [{ reason: {} }]),
		)
		expect(isBriefError(badReason)).toBe(true)
		expect(readBriefCode(badReason)).toBe('INVALID')

		const badActions = captureError(() =>
			Reflect.apply(createBriefCompiler, undefined, [{ actions: [] }]),
		)
		expect(isBriefError(badActions)).toBe(true)
		expect(readBriefCode(badActions)).toBe('INVALID')

		const throwingDomains = Object.defineProperty({}, 'domains', {
			enumerable: true,
			get() {
				throw new Error('domain getter boom')
			},
		})
		const throwing = captureError(() =>
			Reflect.apply(createBriefCompiler, undefined, [throwingDomains]),
		)
		expect(isBriefError(throwing)).toBe(true)
		expect(readBriefCode(throwing)).toBe('INVALID')

		const badInterpretArray = captureError(() =>
			Reflect.apply(createBriefCompiler, undefined, [
				{
					interpret: Object.assign([], {
						interpret: () => ({}),
						add: () => undefined,
						remove: () => false,
						destroy: () => undefined,
					}),
				},
			]),
		)
		expect(isBriefError(badInterpretArray)).toBe(true)
		expect(readBriefCode(badInterpretArray)).toBe('INVALID')

		const badReasonArray = captureError(() =>
			Reflect.apply(createBriefCompiler, undefined, [
				{
					reason: Object.assign([], {
						reason: () => ({}),
						destroy: () => undefined,
					}),
				},
			]),
		)
		expect(isBriefError(badReasonArray)).toBe(true)
		expect(readBriefCode(badReasonArray)).toBe('INVALID')

		const throwingOnHook = Object.defineProperty({}, 'compile', {
			enumerable: true,
			get() {
				throw new Error('compile hook boom')
			},
		})
		const badOn = captureError(() =>
			Reflect.apply(createBriefCompiler, undefined, [{ on: throwingOnHook }]),
		)
		expect(isBriefError(badOn)).toBe(true)
		expect(readBriefCode(badOn)).toBe('INVALID')
	})

	it('gives segments precedence over text, skips empty segments, and splits oversized segments safely', () => {
		const compiler = createBriefCompiler({
			interpret: createInterpret({
				extractor: createExtractor({
					actions: { refactor: 'refactor' },
					domains: { code: ['code', 'store'] },
				}),
				recipes: [
					{
						id: 'store-budget',
						name: 'Store Budget',
						domain: 'code',
						intents: ['refactor'],
						mappings: [
							{ entity: 'limit', aliases: ['limit'], field: 'limit' },
							{ entity: 'workers', aliases: ['workers'], field: 'workers' },
						],
						shape: objectShape({ limit: numberShape(), workers: numberShape() }),
						computations: [],
						definition: createQuantitativeDefinition('store-budget', 'Store Budget', []),
					},
				],
			}),
			actions: { refactor: 'refactor' },
			domains: { code: 'code' },
		})
		try {
			const filler = `${'## Section\n\nKeep pure ESM modules strict.\n\n'.repeat(1800)}`
			const segmented = compiler.compile({
				text: `${'x'.repeat(INTERPRET_TEXT_LIMIT + 100)} ignored raw text`,
				segments: [
					'# Refactor Budget\n\nRefactor code limit 100.',
					`${filler}\n\n- **workers:** 8`,
				],
				outcomes: [buildOutcome(1, 'budget compiled')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(segmented.brief).toBeDefined()
			expect(segmented.brief?.directive.statement).toBe('Refactor Budget.')
			expect(segmented.brief?.givens).toEqual([
				{ category: 'extracted', name: 'limit', value: '100' },
				{ category: 'extracted', name: 'workers', value: '8' },
			])
			expect(segmented.interpretations?.length).toBeGreaterThanOrEqual(2)
			expect(Object.isFrozen(segmented.interpretations)).toBe(true)

			const skipped = compiler.compile({
				segments: [],
				directive: buildReadyDirective(),
				outcomes: [buildOutcome(1, 'skipped clean')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(skipped.brief).toBeDefined()
			expect(skipped.stages.map((entry) => entry.stage)).toStrictEqual(['draft', 'gate', 'pin'])
			expect(skipped.interpretations).toBeUndefined()
		} finally {
			compiler.destroy()
		}
	})

	it('compiles 256 KB+ Markdown specs via deterministic chunking, continuation settlement, and lead-heading derivation', () => {
		const interp = createInterpret({
			extractor: createExtractor({
				actions: { refactor: 'refactor' },
				domains: { code: ['code', 'store'] },
			}),
			recipes: [
				{
					id: 'scale-store',
					name: 'Scale Store',
					domain: 'code',
					intents: ['refactor'],
					mappings: [
						{ entity: 'limit', aliases: ['limit'], field: 'limit' },
						{ entity: 'workers', aliases: ['workers'], field: 'workers' },
					],
					shape: objectShape({
						limit: numberShape(),
						workers: numberShape(),
						total: numberShape(),
					}),
					computations: [
						{
							field: 'total',
							expression: createOperation(
								'multiply',
								createVariable('limit'),
								createVariable('workers'),
							),
						},
					],
					definition: createQuantitativeDefinition('scale-store', 'Scale Store', []),
				},
			],
		})
		const compiler = createBriefCompiler({
			interpret: interp,
			actions: { refactor: 'refactor' },
			domains: { code: 'code' },
		})
		try {
			const intro = '# Optimize Worker Budget\n\nRefactor code - **limit:** 100.\n\n'
			const block =
				'## Section Details\n\nPreserve deterministic digest ordering and strict pure core contracts.\n\n'
			const middle = Array.from(
				{ length: 2600 },
				(_entry, idx) => `### Part ${idx}\n\n${block}`,
			).join('')
			const tail = '\n## Execution Limits\n\n- **workers:** 8\n'
			const fullText = `${intro}${middle}${tail}`
			expect(fullText.length).toBeGreaterThan(262_144)

			const briefing = compiler.compile({
				text: fullText,
				outcomes: [buildOutcome(1, 'compiles 256 KB spec cleanly')],
				proofs: [buildProof('tests pass', 'npm test')],
			})
			expect(briefing.brief).toBeDefined()
			expect(briefing.brief?.directive.statement).toBe('Optimize Worker Budget.')
			expect(briefing.brief?.givens).toEqual([
				{ category: 'extracted', name: 'limit', value: '100' },
				{ category: 'extracted', name: 'workers', value: '8' },
				{ category: 'computed', name: 'total', value: '800' },
			])
			expect(briefing.interpretation?.subject).toEqual({
				limit: 100,
				workers: 8,
				total: 800,
			})
			const interpretStage = briefing.stages.find((entry) => entry.stage === 'interpret')
			if (interpretStage?.stage !== 'interpret') throw new Error('expected interpret stage')
			if (!Array.isArray(interpretStage.input)) throw new Error('expected chunked interpret input')
			expect(interpretStage.input.every((chunk) => chunk.length <= INTERPRET_TEXT_LIMIT)).toBe(true)
			expect(interpretStage.input.join('')).toBe(fullText)
			expect(interpretStage.outputs).toStrictEqual(briefing.interpretations)
			expect(briefing.interpretations?.length).toBeGreaterThan(3)
			expect(briefing.questions).toStrictEqual([])
			expect(briefing.failures).toStrictEqual([])
		} finally {
			compiler.destroy()
		}
	})

	it('never tears UTF-16 surrogate pairs when chunking dense unspaced text past 65,536 units', () => {
		const compiler = createBriefCompiler({
			interpret: createInterpret({
				extractor: createExtractor({
					actions: { refactor: 'refactor' },
					domains: { code: ['code', 'store'] },
				}),
			}),
			actions: { refactor: 'refactor' },
			domains: { code: 'code' },
		})
		try {
			const pairs = 'A' + '🚀'.repeat(40_000)
			const briefing = compiler.compile({
				text: pairs,
				directive: buildReadyDirective(),
				outcomes: [buildOutcome(1, 'surrogates preserved')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			const interpretStage = briefing.stages.find((entry) => entry.stage === 'interpret')
			if (interpretStage?.stage !== 'interpret') throw new Error('expected interpret stage')
			if (!Array.isArray(interpretStage.input)) throw new Error('expected chunked interpret input')
			expect(interpretStage.input).toHaveLength(2)
			expect(interpretStage.input.join('')).toBe(pairs)
			for (const chunk of interpretStage.input) {
				expect(chunk.length).toBeLessThanOrEqual(INTERPRET_TEXT_LIMIT)
				const first = chunk.charCodeAt(0)
				const last = chunk.charCodeAt(chunk.length - 1)
				expect(first >= 0xdc00 && first <= 0xdfff).toBe(false)
				expect(last >= 0xd800 && last <= 0xdbff).toBe(false)
			}
		} finally {
			compiler.destroy()
		}
	})

	it('blocks cross-section conflicts and negations while admitting cross-section agreement and explicit revisions', () => {
		const interp = createInterpret({
			extractor: createExtractor({
				actions: { refactor: 'refactor' },
				domains: { code: ['code', 'store'] },
			}),
			recipes: [
				{
					id: 'conflict-store',
					name: 'Conflict Store',
					domain: 'code',
					intents: ['refactor'],
					mappings: [
						{ entity: 'limit', aliases: ['limit'], field: 'limit' },
						{ entity: 'workers', aliases: ['workers'], field: 'workers' },
					],
					shape: objectShape({ limit: numberShape(), workers: numberShape() }),
					computations: [],
					definition: createQuantitativeDefinition('conflict-store', 'Conflict Store', []),
				},
			],
		})
		const compiler = createBriefCompiler({
			interpret: interp,
			actions: { refactor: 'refactor' },
			domains: { code: 'code' },
		})
		try {
			const agreed = compiler.compile({
				segments: [
					'# Align Workers\n\nRefactor code limit 100 and workers 8.',
					'## Confirmation\n\n- **limit:** 100\n- **workers:** 8',
				],
				outcomes: [buildOutcome(1, 'agreed cleanly')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(agreed.brief).toBeDefined()
			expect(agreed.brief?.givens).toEqual([
				{ category: 'extracted', name: 'limit', value: '100' },
				{ category: 'extracted', name: 'workers', value: '8' },
			])

			const contradicted = compiler.compile({
				segments: [
					'# Align Workers\n\nRefactor code limit 100 and workers 8.',
					'## Override Section\n\nSet limit: 200.',
				],
				outcomes: [buildOutcome(1, 'conflict blocked')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(contradicted.brief).toBeUndefined()
			expect(contradicted.questions).toHaveLength(1)
			expect(contradicted.questions[0]?.field).toBe('limit')
			expect(contradicted.questions[0]?.blocking).toBe(true)
			expect(contradicted.questions[0]?.candidates).toStrictEqual(['100', '200'])
			expect(contradicted.interpretation?.subject).toBeUndefined()
			expect(contradicted.failures.map((entry) => entry.code)).toStrictEqual(['BLOCKED'])

			const matchedContradiction = compiler.compile({
				segments: [
					'# Align Workers\n\nRefactor code limit 100 and workers 8.',
					'## Second Spec\n\nRefactor code limit 200.',
				],
				outcomes: [buildOutcome(1, 'matched conflict blocked')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(matchedContradiction.brief).toBeUndefined()
			expect(matchedContradiction.questions[0]?.field).toBe('limit')
			expect(matchedContradiction.questions[0]?.candidates).toStrictEqual(['100', '200'])
			expect(matchedContradiction.failures.map((entry) => entry.code)).toStrictEqual(['BLOCKED'])

			const negated = compiler.compile({
				segments: [
					'# Align Workers\n\nRefactor code limit 100 and workers 8.',
					'## Exclusions\n\n- not workers: 8',
				],
				outcomes: [buildOutcome(1, 'negation blocked')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(negated.brief).toBeUndefined()
			expect(negated.questions[0]?.field).toBe('workers')
			expect(negated.questions[0]?.blocking).toBe(true)

			const revisionCompiler = createBriefCompiler({
				interpret: createInterpret({
					extractor: createExtractor({
						actions: { refactor: 'refactor' },
						domains: { code: ['code', 'store'] },
					}),
					recipes: [
						{
							id: 'revise-store',
							name: 'Revise Store',
							domain: 'code',
							intents: ['refactor'],
							mappings: [
								{ entity: 'limit', aliases: ['limit'], field: 'limit' },
								{ entity: 'workers', aliases: ['workers'], field: 'workers' },
							],
							shape: objectShape({ limit: numberShape(), workers: numberShape() }),
							computations: [],
							definition: createQuantitativeDefinition('revise-store', 'Revise Store', []),
						},
					],
				}),
				actions: { refactor: 'refactor' },
				domains: { code: 'code' },
			})
			try {
				const revised = revisionCompiler.compile({
					segments: [
						'# Revise Workers\n\nRefactor code limit 100 and workers 8.',
						'actually change workers 16',
					],
					outcomes: [buildOutcome(1, 'explicit revision accepted')],
					proofs: [buildProof('checks pass', 'npm test')],
				})
				expect(revised.brief).toBeDefined()
				expect(revised.brief?.givens).toEqual([
					{ category: 'extracted', name: 'limit', value: '100' },
					{ category: 'extracted', name: 'workers', value: '16' },
				])

				const freshFollowUp = revisionCompiler.compile({
					text: 'Refactor code limit 100.',
					outcomes: [buildOutcome(1, 'no cross-compile bleed')],
					proofs: [buildProof('checks pass', 'npm test')],
				})
				expect(freshFollowUp.brief).toBeUndefined()
				expect(freshFollowUp.questions.map((entry) => entry.field)).toStrictEqual(['workers'])
			} finally {
				revisionCompiler.destroy()
			}
		} finally {
			compiler.destroy()
		}
	})

	it('derives the directive heading even when matched in a later chunk, handles 4-mode recipes, and contains batch errors', () => {
		const interp = createInterpret({
			extractor: createExtractor({
				actions: {
					refactor: 'refactor',
					audit: 'audit',
					optimize: 'optimize',
					plan: 'plan',
				},
				domains: { code: ['code', 'store'] },
			}),
			recipes: [
				{
					id: 'r-quant',
					name: 'Quant',
					domain: 'code',
					intents: ['refactor'],
					mappings: [{ entity: 'limit', aliases: ['limit'], field: 'limit' }],
					shape: objectShape({ limit: numberShape() }),
					computations: [],
					definition: createQuantitativeDefinition('r-quant', 'Quant', []),
				},
				{
					id: 'r-logic',
					name: 'Logic',
					domain: 'code',
					intents: ['audit'],
					mappings: [{ entity: 'limit', aliases: ['limit'], field: 'limit' }],
					shape: objectShape({ limit: numberShape() }),
					computations: [],
					definition: createLogicalDefinition('r-logic', 'Logic', []),
				},
				{
					id: 'r-sym',
					name: 'Symbolic',
					domain: 'code',
					intents: ['optimize'],
					mappings: [{ entity: 'limit', aliases: ['limit'], field: 'limit' }],
					shape: objectShape({ limit: numberShape() }),
					computations: [],
					definition: createSymbolicDefinition('r-sym', 'Symbolic', []),
				},
				{
					id: 'r-ded',
					name: 'Deductive',
					domain: 'code',
					intents: ['plan'],
					mappings: [{ entity: 'limit', aliases: ['limit'], field: 'limit' }],
					shape: objectShape({ limit: numberShape() }),
					computations: [],
					definition: createDeductiveDefinition('r-ded', 'Deductive', [], []),
				},
			],
		})
		const compiler = createBriefCompiler({
			interpret: interp,
			actions: {
				refactor: 'refactor',
				audit: 'audit',
				optimize: 'optimize',
				plan: 'plan',
			},
			domains: { code: 'code' },
		})
		try {
			const laterIntent = compiler.compile({
				segments: ['# Lead Document Title\n\nBackground context.', 'Refactor code limit 25.'],
				outcomes: [buildOutcome(1, 'heading resolved')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(laterIntent.brief?.directive.statement).toBe('Lead Document Title.')

			for (const prompt of [
				'refactor code limit 10',
				'audit code limit 20',
				'optimize code limit 30',
				'plan code limit 40',
			]) {
				const modeResult = compiler.compile({
					text: prompt,
					outcomes: [buildOutcome(1, 'mode compiled')],
					proofs: [buildProof('checks pass', 'npm test')],
				})
				expect(modeResult.brief).toBeDefined()
			}
		} finally {
			compiler.destroy()
		}

		const failingBatchCompiler = createBriefCompiler({ interpret: buildFailingInterpret() })
		try {
			const failed = failingBatchCompiler.compile({
				segments: ['chunk zero', 'chunk one'],
				directive: buildReadyDirective(),
				outcomes: [buildOutcome(1, 'contained batch error')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(failed.brief).toBeUndefined()
			expect(failed.interpretations).toBeUndefined()
			expect(failed.failures.map((entry) => entry.code)).toStrictEqual([
				'INTERPRET_FAILED',
				'BLOCKED',
			])
		} finally {
			failingBatchCompiler.destroy()
		}
	})

	it('resolves nested FieldPath subjects, mappings, definitions, and isolates multi-recipe sections', () => {
		const nestedRecipe = {
			id: 'nested-budget',
			name: 'Nested Budget',
			domain: 'code',
			intents: ['refactor'],
			mappings: [
				{ entity: 'limit', aliases: ['limit'], field: ['budget', 'limit'] as const },
				{ entity: 'workers', aliases: ['workers'], field: ['budget', 'workers'] as const },
			],
			shape: objectShape({
				budget: objectShape({ limit: numberShape(), workers: numberShape() }),
			}),
			computations: [],
			definition: createQuantitativeDefinition('nested-budget', 'Nested Budget', []),
		}
		const auditRecipe = {
			id: 'audit-score',
			name: 'Audit Score',
			domain: 'ops',
			intents: ['audit'],
			mappings: [
				{ entity: 'limit', aliases: ['limit'], field: 'limit' },
				{ entity: 'score', aliases: ['score'], field: 'score' },
			],
			shape: objectShape({ limit: numberShape(), score: numberShape() }),
			computations: [],
			definition: createQuantitativeDefinition('audit-score', 'Audit Score', []),
		}
		const interp = createInterpret({
			extractor: createExtractor({
				actions: { refactor: 'refactor', audit: 'audit' },
				domains: { code: ['code', 'store'], ops: ['ops', 'review'] },
			}),
			recipes: [nestedRecipe, auditRecipe],
		})
		const compiler = createBriefCompiler({
			interpret: interp,
			actions: { refactor: 'refactor', audit: 'audit' },
			domains: { code: 'code', ops: 'ops' },
		})
		try {
			const nested = compiler.compile({
				segments: ['# Nested Spec\n\nRefactor code limit 100.', '## Staffing\n\n- **workers:** 8'],
				outcomes: [buildOutcome(1, 'nested subject built')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(nested.brief).toBeDefined()
			if (nested.interpretation === undefined) throw new Error('expected settled interpretation')
			expect(isInterpretation(nested.interpretation)).toBe(true)
			expect(nested.interpretation.subject).toEqual({ budget: { limit: 100, workers: 8 } })
			expect(nested.interpretation.mappings).toHaveLength(2)
			expect(nested.interpretation.definition).toEqual(nestedRecipe.definition)

			const isolated = compiler.compile({
				segments: [
					'# Nested Spec\n\nRefactor code limit 100 and workers 8.',
					'## Separate Audit\n\nAudit ops review score 99 and limit 200.',
				],
				outcomes: [buildOutcome(1, 'other recipe entities isolated')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(isolated.brief).toBeDefined()
			expect(isolated.interpretation?.entities.map((entry) => entry.name)).toStrictEqual([
				'limit',
				'workers',
			])
			expect(isolated.interpretation?.subject).toEqual({ budget: { limit: 100, workers: 8 } })
		} finally {
			compiler.destroy()
		}
	})

	it('suppresses defaulted and transitively computed leakage on conflicted or negated fields', () => {
		const compiler = createBriefCompiler({
			interpret: createInterpret({
				extractor: createExtractor({
					actions: { refactor: 'refactor' },
					domains: { code: ['code', 'store'] },
				}),
				recipes: [
					{
						id: 'defaulted-budget',
						name: 'Defaulted Budget',
						domain: 'code',
						intents: ['refactor'],
						mappings: [
							{ entity: 'limit', aliases: ['limit'], field: 'limit' },
							{ entity: 'workers', aliases: ['workers'], field: 'workers' },
						],
						shape: objectShape({
							limit: numberShape(),
							workers: optionalShape(numberShape(), { default: 4 }),
							capacity: optionalShape(numberShape()),
							budget: optionalShape(numberShape()),
						}),
						computations: [
							{
								field: 'capacity',
								expression: createOperation(
									'multiply',
									createVariable('limit'),
									createVariable('workers'),
								),
							},
							{
								field: 'budget',
								expression: createOperation(
									'multiply',
									createVariable('capacity'),
									createVariable('limit'),
								),
							},
						],
						definition: createQuantitativeDefinition('defaulted-budget', 'Defaulted Budget', []),
					},
				],
			}),
			actions: { refactor: 'refactor' },
			domains: { code: 'code' },
		})
		try {
			for (const second of [
				'## Contradiction\n\n- **workers:** 16',
				'## Exclusion\n\n- not workers: 8',
			]) {
				const refused = compiler.compile({
					segments: ['# Budget\n\nRefactor code limit 100 and workers 8.', second],
					outcomes: [buildOutcome(1, 'no leaked default or computation')],
					proofs: [buildProof('checks pass', 'npm test')],
				})
				expect(refused.brief).toBeUndefined()
				expect(refused.failures.map((entry) => entry.code)).toStrictEqual(['BLOCKED'])
				expect(refused.interpretation?.defaulted).toStrictEqual([])
				expect(refused.interpretation?.entities.map((entry) => entry.name)).toStrictEqual(['limit'])
				expect(refused.interpretation?.mappings).toStrictEqual([])
				const draftStage = refused.stages.find((entry) => entry.stage === 'draft')
				if (draftStage?.stage !== 'draft' || draftStage.output === undefined) {
					throw new Error('expected draft stage output')
				}
				expect(draftStage.output.givens.map((entry) => entry.name)).toStrictEqual(['limit'])
			}
		} finally {
			compiler.destroy()
		}
	})

	it('preserves opening prose sentences before later subheadings and settles blank leading segments', () => {
		const interp = createInterpret({
			extractor: createExtractor({
				actions: { refactor: 'refactor' },
				domains: { code: ['code', 'store'] },
			}),
			recipes: [
				{
					id: 'lead-store',
					name: 'Lead Store',
					domain: 'code',
					intents: ['refactor'],
					mappings: [
						{ entity: 'limit', aliases: ['limit'], field: 'limit' },
						{ entity: 'workers', aliases: ['workers'], field: 'workers' },
					],
					shape: objectShape({ limit: numberShape(), workers: numberShape() }),
					computations: [],
					definition: createQuantitativeDefinition('lead-store', 'Lead Store', []),
				},
			],
		})
		const compiler = createBriefCompiler({
			interpret: interp,
			actions: { refactor: 'refactor' },
			domains: { code: 'code' },
		})
		try {
			const proseThenAppendix = compiler.compile({
				segments: [
					'Refactor the session store.\n\nRefactor code limit 100.',
					'## Appendix\n\n- **workers:** 8',
				],
				outcomes: [buildOutcome(1, 'prose opening wins')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(proseThenAppendix.brief?.directive.statement).toBe('Refactor the session store.')

			const filler = 'Details keep contracts strict across pure stages.\n\n'.repeat(1200)
			const autoSplitProse = `Refactor the session store.\n\nRefactor code limit 100.\n\n${filler}\n## Appendix\n\n- **workers:** 8`
			const splitResult = compiler.compile({
				text: autoSplitProse,
				outcomes: [buildOutcome(1, 'auto-split prose opening wins')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(splitResult.brief?.directive.statement).toBe('Refactor the session store.')

			const blankLead = compiler.compile({
				segments: ['   \n  ', '# Lead Title\n\nRefactor code limit 100 and workers 8.'],
				outcomes: [buildOutcome(1, 'skips leading blank segment')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(blankLead.brief?.directive.statement).toBe('Lead Title.')
		} finally {
			compiler.destroy()
		}
	})

	it('contains throwing batch returns, malformed segments/text inputs, and foreign value inequality', () => {
		const real = createInterpret({
			extractor: createExtractor({
				actions: { refactor: 'refactor' },
				domains: { code: ['code', 'store'] },
			}),
		})
		const validOne = real.interpret('Refactor code limit 10.')
		const sparseBatch: Interpretation[] = new Array<Interpretation>(2)
		sparseBatch[1] = validOne

		const badGetterArray: Interpretation[] = [validOne]
		Object.defineProperty(badGetterArray, 0, {
			enumerable: true,
			get() {
				throw new Error('index 0 getter boom')
			},
		})
		const badItem = Object.defineProperty(structuredClone(validOne), 'text', {
			enumerable: true,
			get() {
				throw new Error('item getter boom')
			},
		})
		const throwingLengthProxy = new Proxy<Interpretation[]>([], {
			get(target, prop, receiver) {
				if (prop === 'length') throw new Error('proxy length boom')
				return Reflect.get(target, prop, receiver)
			},
		})

		const queue: Array<readonly Interpretation[]> = [
			badGetterArray,
			[badItem],
			throwingLengthProxy,
			sparseBatch,
		]
		const batchCompiler = createBriefCompiler({
			interpret: buildDelegatingInterpret(
				real,
				(text, options) => real.interpret(text, options),
				() => queue.shift() ?? [validOne],
			),
		})
		try {
			for (const segments of [
				['only one'],
				['first segment', 'second segment'],
				['one'],
				['a', 'b', 'c'],
			]) {
				const contained = batchCompiler.compile({
					segments,
					directive: buildReadyDirective(),
					outcomes: [buildOutcome(1, 'contained')],
					proofs: [buildProof('checks pass', 'npm test')],
				})
				expect(contained.brief).toBeUndefined()
				expect(contained.failures.map((entry) => entry.code)).toStrictEqual([
					'INTERPRET_FAILED',
					'BLOCKED',
				])
			}
		} finally {
			batchCompiler.destroy()
		}

		const normalCompiler = createBriefCompiler({
			actions: { refactor: 'refactor' },
			domains: { code: 'code' },
		})
		try {
			const sparseSegments = new Array<string>(2)
			sparseSegments[0] = '# Valid Lead\n\nRefactor code.'
			for (const payload of [
				{
					segments: 'not-an-array',
					directive: buildReadyDirective(),
					outcomes: [buildOutcome(1, 'x')],
					proofs: [buildProof('p', 'npm test')],
				},
				{
					segments: [null],
					directive: buildReadyDirective(),
					outcomes: [buildOutcome(1, 'x')],
					proofs: [buildProof('p', 'npm test')],
				},
				{
					segments: ['# Valid\n\nRefactor code.', 123],
					directive: buildReadyDirective(),
					outcomes: [buildOutcome(1, 'x')],
					proofs: [buildProof('p', 'npm test')],
				},
				{
					segments: sparseSegments,
					directive: buildReadyDirective(),
					outcomes: [buildOutcome(1, 'x')],
					proofs: [buildProof('p', 'npm test')],
				},
				{
					text: null,
					directive: buildReadyDirective(),
					outcomes: [buildOutcome(1, 'x')],
					proofs: [buildProof('p', 'npm test')],
				},
			]) {
				const contained: Briefing = Reflect.apply(normalCompiler.compile, normalCompiler, [payload])
				expect(contained.brief).toBeUndefined()
				expect(contained.failures.map((entry) => entry.code)).toStrictEqual([
					'INTERPRET_FAILED',
					'BLOCKED',
				])
			}
		} finally {
			normalCompiler.destroy()
		}

		const sharedFn = Number
		const otherFn = Boolean
		const symA = Symbol('k')
		const symB = Symbol('k')
		const fnMap: Readonly<Record<string, unknown>> = {
			fn1: sharedFn,
			fn2: otherFn,
			sym1: symA,
			sym2: symB,
		}
		const foreignCompiler = createBriefCompiler({
			// `previous` is deliberately not forwarded: interpret 0.0.40 structured-clones it, and
			// a function-valued entity cannot be cloned. This stub varies only the entity value.
			interpret: buildDelegatingInterpret(real, (token) => ({
				...real.interpret(token),
				entities: [
					{
						name: 'callback',
						value: fnMap[token] ?? sharedFn,
						provenance: { category: 'extracted' },
						confidence: 1,
					},
				],
				ambiguities: [],
			})),
		})
		try {
			const sameFn = foreignCompiler.compile({
				segments: ['fn1', 'same'],
				directive: buildReadyDirective(),
				outcomes: [buildOutcome(1, 'identical function ref agrees')],
				proofs: [buildProof('p', 'npm test')],
			})
			expect(sameFn.brief).toBeDefined()

			const diffFn = foreignCompiler.compile({
				segments: ['fn1', 'fn2'],
				directive: buildReadyDirective(),
				outcomes: [buildOutcome(1, 'distinct functions conflict')],
				proofs: [buildProof('p', 'npm test')],
			})
			expect(diffFn.brief).toBeUndefined()
			expect(diffFn.failures.map((entry) => entry.code)).toStrictEqual(['BLOCKED'])

			const diffSym = foreignCompiler.compile({
				segments: ['sym1', 'sym2'],
				directive: buildReadyDirective(),
				outcomes: [buildOutcome(1, 'distinct symbols conflict')],
				proofs: [buildProof('p', 'npm test')],
			})
			expect(diffSym.brief).toBeUndefined()
			expect(diffSym.failures.map((entry) => entry.code)).toStrictEqual(['BLOCKED'])
		} finally {
			foreignCompiler.destroy()
		}
	})
})

describe('BriefCompiler degraded Interpretation fail-closed P0 guards', () => {
	it('fails closed on single text, batch segments, and supplied interpretations carrying failures', () => {
		const singleCrash = createInterpret({
			extractor: {
				extract: () => {
					throw new Error('extractor crashed')
				},
			},
		})
		const singleCompiler = createBriefCompiler({ interpret: singleCrash })
		try {
			const degradedSingle = singleCrash.interpret('migrate the stores')
			expect(degradedSingle.failures.length).toBeGreaterThan(0)

			const singleBriefing = singleCompiler.compile({
				text: 'migrate the stores',
				directive: buildReadyDirective(),
				outcomes: [buildOutcome(1, 'degraded single fails closed')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(singleBriefing.brief).toBeUndefined()
			expect(singleBriefing.failures.map((entry) => entry.code)).toStrictEqual([
				'INTERPRET_FAILED',
				'BLOCKED',
			])
			expect(singleBriefing.questions.map((entry) => entry.field)).toStrictEqual(['gaps'])
			expect(singleBriefing.questions[0]?.blocking).toBe(true)

			const suppliedCrashBriefing = singleCompiler.compile({
				interpretation: degradedSingle,
				directive: buildReadyDirective(),
				outcomes: [buildOutcome(1, 'supplied degraded fails closed')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(suppliedCrashBriefing.brief).toBeUndefined()
			expect(suppliedCrashBriefing.failures.map((entry) => entry.code)).toStrictEqual([
				'INTERPRET_FAILED',
				'BLOCKED',
			])
			expect(suppliedCrashBriefing.questions.map((entry) => entry.field)).toStrictEqual(['gaps'])
		} finally {
			singleCompiler.destroy()
			singleCrash.destroy()
		}

		const partialBatchInterpret = createInterpret({
			extractor: {
				extract: (inputText) => {
					if (inputText.includes('crashes')) throw new Error('chunk 1 extractor boom')
					return { intent: { action: 'refactor', domain: 'code', confidence: 1 }, numbers: [] }
				},
			},
			recipes: [
				{
					id: 'batch-recipe',
					name: 'Batch Recipe',
					domain: 'code',
					intents: ['refactor'],
					mappings: [{ entity: 'limit', aliases: ['limit'], field: 'limit' }],
					shape: objectShape({ limit: optionalShape(numberShape()) }),
					computations: [],
					definition: createQuantitativeDefinition('batch-recipe', 'Batch Recipe', []),
				},
			],
		})
		const batchCompiler = createBriefCompiler({
			interpret: partialBatchInterpret,
			actions: { refactor: 'refactor' },
			domains: { code: 'code' },
		})
		try {
			const batchBriefing = batchCompiler.compile({
				segments: ['Refactor code cleanly.', 'Second segment crashes extractor.'],
				directive: buildReadyDirective(),
				outcomes: [buildOutcome(1, 'partial batch crash fails closed')],
				proofs: [buildProof('checks pass', 'npm test')],
			})
			expect(batchBriefing.brief).toBeUndefined()
			expect(batchBriefing.failures.map((entry) => entry.code)).toStrictEqual([
				'INTERPRET_FAILED',
				'BLOCKED',
			])
			expect(batchBriefing.questions.map((entry) => entry.field)).toStrictEqual(['gaps'])
		} finally {
			batchCompiler.destroy()
			partialBatchInterpret.destroy()
		}
	})
})
