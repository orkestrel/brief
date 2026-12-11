import type { Check, ReasonResult } from '@orkestrel/reason'
import {
	BriefError,
	briefToHash,
	briefToSubject,
	buildGateDefinition,
	createBriefManager,
} from '@src/core'
import { types } from 'node:util'
import { createInterpret } from '@orkestrel/interpret'
import { createHostileValues, requireValue } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import {
	AccessorInterpretation,
	BriefReadCounter,
	CAPTURED_RULE,
	FIRST_RULE,
	ShiftingAccessorInterpretation,
	ShiftingForeignInterpretation,
	ShiftingLogicalResult,
	buildAccessorInterpret,
	buildActionGetter,
	buildAdversarialValues,
	buildCapturePrototype,
	buildChangingInput,
	buildCollisionBrief,
	buildCountingReason,
	buildDomainGetter,
	buildFailingInterpret,
	buildForeignInterpret,
	buildForeignReadings,
	buildInheritedActions,
	buildInterpret,
	buildManagerCases,
	buildManagerScenarios,
	buildPermissiveEvaluator,
	buildReadinessCases,
	buildReadinessSubjectBrief,
	buildReadyBrief,
	buildReadyDirective,
	buildReadyInput,
	buildReadyManifest,
	buildReasonerForVerdict,
	buildReferenceGetter,
	buildShiftingInterpret,
	buildShiftingReason,
	buildSilentReason,
	buildStableReason,
	buildThrowingConversion,
	buildUnreadableInput,
	collectDestroyedCalls,
	executeManagerEvent,
	observeManagerTransition,
	observeReadinessSubject,
	readBriefCode,
	readBriefMarker,
	readConclusion,
	readErrorContext,
} from './setup.js'

// `tests/setup.ts` is reusable test infrastructure: every case here proves a contract a
// consuming suite (tests/src/core/**, tests/policy.test.ts, tests/config.test.ts) relies on,
// never production behavior the fixtures merely pass through to a real engine.

describe('directive and manifest fixtures', () => {
	it('`buildReadyDirective` returns the fixed refactor directive the suites key their assertions on', () => {
		const directive = buildReadyDirective()
		expect(directive.operation).toBe('refactor')
		expect(directive.domain).toBe('code')
		expect(directive.statement).toBe('Refactor useForm to native browser form APIs.')
	})

	it('`buildReadyManifest` returns four disjoint, populated partitions', () => {
		const manifest = buildReadyManifest()
		const paths = [
			...manifest.read.map((entry) => entry.path),
			...manifest.edit.map((entry) => entry.path),
			...manifest.locked.map((entry) => entry.path),
			...manifest.forbidden.map((entry) => entry.path),
		]
		// Disjoint: no path repeats across partitions.
		expect(new Set(paths).size).toBe(paths.length)
		expect(manifest.read).toHaveLength(1)
		expect(manifest.edit).toHaveLength(1)
		expect(manifest.locked).toHaveLength(1)
		expect(manifest.forbidden).toHaveLength(1)
		expect(manifest.edit[0]?.path).toBe('src/browser/composables/useForm.ts')
	})
})

describe('buildReadyBrief and buildReadyInput', () => {
	it('`buildReadyBrief` composes a gate-passing brief from buildReadyDirective and buildReadyManifest', () => {
		const built = buildReadyBrief()
		expect(built.directive).toEqual(buildReadyDirective())
		expect(built.manifest).toEqual(buildReadyManifest())
		expect(built.outcomes).toHaveLength(1)
		expect(built.proofs).toHaveLength(1)
	})

	it('`buildReadyBrief` replaces only the named section when overridden, keeping the rest at default', () => {
		const overriddenManifest = { ...buildReadyManifest(), read: [] }
		const built = buildReadyBrief({ manifest: overriddenManifest })
		expect(built.manifest.read).toEqual([])
		// Untouched sections still carry the default fixture's values.
		expect(built.outcomes).toEqual(buildReadyBrief().outcomes)
		expect(built.proofs).toEqual(buildReadyBrief().proofs)
	})

	it('`buildReadyInput` carries the same directive, manifest, outcomes, and proofs as buildReadyBrief', () => {
		const input = buildReadyInput()
		const built = buildReadyBrief()
		expect(input.directive).toEqual(built.directive)
		expect(input.manifest).toEqual(built.manifest)
		expect(input.outcomes).toEqual(built.outcomes)
		expect(input.proofs).toEqual(built.proofs)
	})
})

describe('FIRST_RULE and CAPTURED_RULE', () => {
	it('`FIRST_RULE` stays frozen as an applied rule result whose premises all held', () => {
		expect(Object.isFrozen(FIRST_RULE)).toBe(true)
		expect(FIRST_RULE.state).toBe('met')
		expect(FIRST_RULE.premises).toEqual(['met'])
	})

	it('`CAPTURED_RULE` stays frozen as an unapplied rule result distinct from FIRST_RULE', () => {
		expect(Object.isFrozen(CAPTURED_RULE)).toBe(true)
		expect(CAPTURED_RULE.state).toBe('unmet')
		expect(CAPTURED_RULE.premises).toEqual(['unmet'])
		expect(CAPTURED_RULE.id).not.toBe(FIRST_RULE.id)
	})
})

describe('interpret fixtures', () => {
	it('`buildInterpret` registers the matched recipe and completes the pipeline', () => {
		const interpret = buildInterpret('migrate', 'code', true)
		const result = interpret.interpret('migrate 3 stores')
		expect(result.intent).toEqual({ action: 'migrate', domain: 'code', confidence: 1 })
		expect(result.failures).toEqual([])
		expect(result.ambiguities).toEqual([])
	})

	it('`buildInterpret` registers no recipe and raises an ambiguity when matched is false', () => {
		const interpret = buildInterpret('migrate', 'code', false)
		const result = interpret.interpret('anything')
		expect(result.ambiguities.length).toBeGreaterThan(0)
	})

	it('`buildFailingInterpret` throws only from interpret, and delegates every other member', () => {
		const interpret = buildFailingInterpret()
		expect(() => interpret.interpret('x')).toThrow('the interpret engine failed')
		// A real, unregistered recipe is rejected identically to how the real engine rejects it,
		// proving `add`/`remove`/`recipe` truly delegate rather than stub a fixed reply.
		expect(interpret.recipe('missing')).toBeUndefined()
	})

	it('delegates amend to a real engine across every foreign engine fixture and refuses as it does', () => {
		const real = createInterpret()
		const base = real.interpret('migrate the stores')
		const amendment = { entities: [{ name: 'count', value: 5 }] }
		const refusal = /matched no recipe/
		expect(() => real.amend(base, amendment)).toThrow(refusal)
		const engines = [
			buildFailingInterpret(),
			buildForeignInterpret(readBriefMarker),
			buildShiftingInterpret(),
			buildAccessorInterpret(),
		]
		for (const engine of engines) expect(() => engine.amend(base, amendment)).toThrow(refusal)
		real.destroy()
	})

	it('`buildForeignInterpret` carries the given value on a computed entity and forces a required ambiguity', () => {
		const marker = readBriefMarker
		const interpret = buildForeignInterpret(marker)
		const result = interpret.interpret('migrate the stores')
		expect(result.entities).toEqual([
			{ name: 'callback', value: marker, provenance: { category: 'computed' }, confidence: 1 },
		])
		expect(result.ambiguities).toEqual([
			{ field: 'output', question: 'Diff or files?', candidates: [], required: true },
		])
	})
})

describe('AccessorInterpretation and its engines', () => {
	it('`AccessorInterpretation` reports every member through a prototype getter', () => {
		const interpretation = new AccessorInterpretation()
		expect(interpretation.digest).toBe('accessor')
		expect(interpretation.failures).toEqual([])
		expect(interpretation.entities).toEqual([])
		// Own-enumerable-key count is the exact defect the fixture exists to prove: every member
		// is a getter, so `Object.keys` — which lists only own enumerable keys — sees none of them.
		expect(Object.keys(interpretation)).toEqual([])
	})

	it('`buildAccessorInterpret` returns the accessor-only interpretation from a real engine', () => {
		const interpret = buildAccessorInterpret()
		const result = interpret.interpret('migrate the stores')
		expect(result).toBeInstanceOf(AccessorInterpretation)
		expect(result.digest).toBe('accessor')
	})
})

describe('ShiftingAccessorInterpretation and ShiftingForeignInterpretation', () => {
	it('`ShiftingAccessorInterpretation` returns a different reading on the second access of each shifting member', () => {
		const interpretation = new ShiftingAccessorInterpretation()
		expect(interpretation.text).toBe('migrate the captured stores')
		expect(interpretation.text).toBe('audit the forged stores')
		expect(interpretation.digest).toBe('captured')
		expect(interpretation.digest).toBe('forged')
	})

	it('`ShiftingForeignInterpretation` carries a fixed function-valued entity across shifting reads', () => {
		const interpretation = new ShiftingForeignInterpretation()
		expect(interpretation.entities).toHaveLength(1)
		expect(interpretation.entities[0]?.value).toBe(Math.max)
		expect(interpretation.intent.action).toBe('migrate')
		expect(interpretation.intent.action).toBe('audit')
	})

	it('`buildShiftingInterpret` returns a fresh ShiftingForeignInterpretation on every call', () => {
		const interpret = buildShiftingInterpret()
		const first = interpret.interpret('x')
		const second = interpret.interpret('x')
		expect(first).toBeInstanceOf(ShiftingForeignInterpretation)
		expect(first).not.toBe(second)
		// A fresh instance resets the internal counters, so the first read of the new instance
		// returns the captured reading again rather than continuing the prior instance's sequence.
		expect(first.text).toBe('migrate the captured stores')
		expect(second.text).toBe('migrate the captured stores')
	})
})

describe('buildAdversarialValues', () => {
	// A proxy in the corpus throws on `in`, `instanceof`, and a prototype read, so each
	// following reader passes a value through `types.isProxy` before it touches the value's own structure.
	it('includes a self-referential object and a null-prototype untrusted record', () => {
		const values = buildAdversarialValues()
		const cyclic = values.find(
			(value): value is Record<string, unknown> =>
				typeof value === 'object' &&
				value !== null &&
				!types.isProxy(value) &&
				!Array.isArray(value) &&
				Reflect.get(value, 'self') === value,
		)
		expect(cyclic).toBeDefined()

		const hostile = values.find(
			(value): value is Record<string, unknown> =>
				typeof value === 'object' &&
				value !== null &&
				!types.isProxy(value) &&
				Object.getPrototypeOf(value) === null &&
				Object.hasOwn(value, '__proto__'),
		)
		expect(hostile).toBeDefined()
		expect(hostile?.['__proto__']).toEqual({ polluted: true })
	})

	it('carries the installed untrusted-value corpus whole beside its own values', () => {
		const values = buildAdversarialValues()
		const corpus = createHostileValues()
		// The control: the corpus holds proxies, so a list that dropped it would count none.
		expect(corpus.filter((value) => types.isProxy(value)).length).toBeGreaterThan(0)
		expect(values.filter((value) => types.isProxy(value))).toHaveLength(
			corpus.filter((value) => types.isProxy(value)).length,
		)
		expect(
			values.some(
				(value) =>
					!types.isProxy(value) && Array.isArray(value) && value.length === 2 && !(0 in value),
			),
		).toBe(true)
	})

	it('spans the primitive vocabulary a total guard must refuse: nullish, numeric edges, and collections', () => {
		const values = buildAdversarialValues()
		expect(values).toContain(undefined)
		expect(values).toContain(null)
		expect(values.some((value) => Number.isNaN(value))).toBe(true)
		expect(values.some((value) => Object.is(value, -0))).toBe(true)
		expect(values.some((value) => types.isMap(value))).toBe(true)
		expect(values.some((value) => types.isSet(value))).toBe(true)
		expect(values.some((value) => typeof value === 'symbol')).toBe(true)
	})
})

describe('readBriefCode and readErrorContext', () => {
	it('reads the code and context from a real BriefError', () => {
		const error = new BriefError('INVALID', 'broke the contract', { field: 'directive' })
		expect(readBriefCode(error)).toBe('INVALID')
		expect(readErrorContext(error)).toEqual({ field: 'directive' })
	})

	it('returns undefined for a value that is not a BriefError', () => {
		expect(readBriefCode(new Error('plain'))).toBeUndefined()
		expect(readBriefCode('not an error')).toBeUndefined()
		expect(readErrorContext(new Error('plain'))).toBeUndefined()
	})
})

describe('reason fixtures', () => {
	it('`buildPermissiveEvaluator` reports every check met, singly and batched', () => {
		const evaluator = buildPermissiveEvaluator()
		const subject = briefToSubject(buildReadyBrief())
		const only: Check = { field: 'x', operator: 'any', value: undefined }
		const first: Check = { field: 'a', operator: 'any', value: undefined }
		const second: Check = { field: 'b', operator: 'any', value: undefined }
		expect(evaluator.evaluate(only, subject)).toEqual({ check: only, state: 'met', actual: true })
		expect(evaluator.batch([first, second], subject)).toEqual([
			{ check: first, state: 'met', actual: true },
			{ check: second, state: 'met', actual: true },
		])
	})

	it('`buildCountingReason` answers each member differently after its first read while `buildStableReason` freezes the first answer', () => {
		const subject = briefToSubject(buildReadyBrief())
		const definition = buildGateDefinition()
		const counting = buildCountingReason()
		const first = counting.reason(subject, definition)
		const second = counting.reason(subject, definition)
		expect(readConclusion(first)).toBe('met')
		expect(readConclusion(second)).toBe('unmet')
		if (first.reasoning !== 'logical' || second.reasoning !== 'logical') {
			throw new Error('expected a logical result')
		}
		expect(first.refusals).toStrictEqual([])
		expect(second.refusals).toStrictEqual([{ cause: 'silent' }])

		const stable = buildStableReason()
		const stableFirst = stable.reason(subject, definition)
		const stableSecond = stable.reason(subject, definition)
		expect(readConclusion(stableFirst)).toBe('met')
		expect(readConclusion(stableSecond)).toBe('met')
		expect(stableFirst).toEqual(stableSecond)
	})

	it('`buildShiftingReason` yields a ShiftingLogicalResult whose conclusion only turns true on the third read', () => {
		const reason = buildShiftingReason()
		const result = reason.reason(briefToSubject(buildReadyBrief()), buildGateDefinition())
		expect(result).toBeInstanceOf(ShiftingLogicalResult)
		if (result.reasoning !== 'logical') throw new Error('expected a logical result')
		expect(result.conclusion).toBe('unmet')
		expect(result.conclusion).toBe('unmet')
		expect(result.conclusion).toBe('met')
	})

	it('`ShiftingLogicalResult` carries a fixed function-valued leaf and CAPTURED_RULE on the first rules read only', () => {
		const result = new ShiftingLogicalResult()
		expect(result.leaf).toBe(Math.max)
		expect(result.rules).toEqual([CAPTURED_RULE])
		expect(result.rules).toEqual([])
	})

	it('`buildSilentReason` refuses through conclusion alone, naming no failing rule', () => {
		const reason = buildSilentReason()
		const result = reason.reason(briefToSubject(buildReadyBrief()), buildGateDefinition())
		expect(readConclusion(result)).toBe('unmet')
		if (result.reasoning !== 'logical') throw new Error('expected a logical result')
		expect(result.rules).toEqual([])
	})

	it('`readConclusion` returns undefined for a non-logical reasoning result', () => {
		const quantitative: ReasonResult = {
			reasoning: 'quantitative',
			faults: [],
			repairs: [],
			defaulted: [],
			value: 0,
			groups: [],
			count: 0,
			success: true,
			trace: [],
			refusals: [],
		}
		expect(readConclusion(quantitative)).toBeUndefined()
	})
})

describe('buildInheritedActions', () => {
	it('resolves an inherited key through the prototype while owning no key itself', () => {
		const actions = buildInheritedActions()
		expect(actions['migrate']).toBe('migrate')
		expect(Object.keys(actions)).toEqual([])
		expect(Object.prototype.hasOwnProperty.call(actions, 'migrate')).toBe(false)
	})
})

describe('remaining brief setup helpers', () => {
	it('`BriefReadCounter` starts at zero and increments monotonically on next', () => {
		const counter = new BriefReadCounter()
		expect(counter.count).toBe(0)
		expect(counter.next()).toBe(1)
		expect(counter.next()).toBe(2)
		expect(counter.count).toBe(2)
	})

	it('`buildCapturePrototype` answers captured on the first read and forged afterwards', () => {
		const counter = new BriefReadCounter()
		const proto = buildCapturePrototype(counter)
		expect(Reflect.get(proto, 'answer')).toBe('captured')
		expect(Reflect.get(proto, 'answer')).toBe('forged')
	})

	it('exposes shifting and throwing input getters from `buildChangingInput` and `buildUnreadableInput`', () => {
		const counter = new BriefReadCounter()
		const changing = buildChangingInput(counter)
		expect(changing.outcomes).toHaveLength(1)
		expect(changing.outcomes).toHaveLength(2)

		const unreadable = buildUnreadableInput()
		expect(() => unreadable.text).toThrow('hostile text getter')
	})

	it('tracks getter reads across `buildReferenceGetter`, `buildActionGetter`, and `buildDomainGetter`', () => {
		const counter = new BriefReadCounter()
		const ref = buildReferenceGetter(counter)
		expect(ref.path).toBe('safe.ts')
		expect(ref.path).toContain('forged.ts')

		const actionReads = new BriefReadCounter()
		expect(buildActionGetter(actionReads)['migrate']).toBe('migrate')
		expect(actionReads.count).toBe(1)

		const domainReads = new BriefReadCounter()
		expect(buildDomainGetter(domainReads)['code']).toBe('code')
		expect(domainReads.count).toBe(1)
	})

	it('`buildThrowingConversion` refuses string conversion on toString', () => {
		const hostile = buildThrowingConversion()
		expect(() => String(hostile)).toThrow('conversion throws')
	})

	it('`buildCollisionBrief` constructs colliding content hashes for distinct statements', () => {
		const first = buildCollisionBrief('Plan release lvlf.')
		const second = buildCollisionBrief('Plan release 4pdh.')
		expect(briefToHash(first)).toBe(briefToHash(second))
		expect(first.directive.statement).not.toBe(second.directive.statement)
	})

	it('`collectDestroyedCalls` collects every manager operation that throws after destroy', () => {
		const manager = createBriefManager()
		manager.destroy()
		const calls = collectDestroyedCalls(manager)
		expect(calls).toHaveLength(8)
		for (const call of calls) expect(call).toThrow('BriefManager has been destroyed')
	})

	it('provides foreign leaf markers from `readBriefMarker` and `buildForeignReadings`', () => {
		expect(readBriefMarker()).toBe('marker')
		const readings = buildForeignReadings()
		expect(readings).toHaveLength(2)
		expect(readings[0]).toBe(' a string ')
		expect(typeof readings[1]).toBe('function')
	})
})

describe('matrix verification setup helpers', () => {
	it('builds a real brief matching readiness subject measures through `buildReadinessSubjectBrief`', () => {
		const brief = buildReadinessSubjectBrief({
			blocking: 1,
			outcomes: 1,
			required: 0,
			proofs: 0,
			overlaps: 1,
			ungranted: 1,
			sentences: 2,
		})
		expect(brief.gaps).toHaveLength(1)
		expect(brief.outcomes[0]?.required).toBe(false)
		expect(brief.proofs).toHaveLength(0)
		expect(brief.authority).toHaveLength(1)
		expect(brief.manifest.edit[0]?.path).toBe('src/shared.ts')
		expect(brief.manifest.locked[0]?.path).toBe('src/shared.ts')
	})

	it('builds verdict reasoners through `buildReasonerForVerdict` for met, unmet, unread, and missing', () => {
		expect(buildReasonerForVerdict('met')).toBeUndefined()
		const unmet = buildReasonerForVerdict('unmet')
		expect(unmet).toBeDefined()
		unmet?.destroy()

		const unread = requireValue(buildReasonerForVerdict('unread'), 'unread reasoner')
		const verdict = unread.reason(briefToSubject(buildReadyBrief()), buildGateDefinition())
		expect(readConclusion(verdict)).toBe('unread')
		unread.destroy()

		const throwing = requireValue(buildReasonerForVerdict('missing'), 'throwing reasoner')
		expect(() => throwing.reason(briefToSubject(buildReadyBrief()), buildGateDefinition())).toThrow(
			'gate failed',
		)
		throwing.destroy()
	})

	it('observes readiness outcomes and distinct cases through `observeReadinessSubject` and `buildReadinessCases`', () => {
		const observed = observeReadinessSubject({
			blocking: 0,
			outcomes: 1,
			required: 1,
			proofs: 1,
			overlaps: 0,
			ungranted: 0,
			sentences: 1,
			verdict: 'met',
		})
		expect(observed.observed).toStrictEqual({
			emitted: 'yes',
			specified: 'met',
			aimed: 'met',
			proven: 'met',
			disjoint: 'met',
			granted: 'met',
			single: 'met',
		})
		const cases = buildReadinessCases()
		expect(cases.length).toBeGreaterThan(100)
	})

	it('observes manager transitions and scenarios through `executeManagerEvent`, `observeManagerTransition`, `buildManagerCases`, and `buildManagerScenarios`', () => {
		const manager = createBriefManager()
		const record = manager.add(buildReadyBrief())
		expect(executeManagerEvent(manager, 'read', record.id)).toBe('answered')
		manager.destroy()

		const stored = observeManagerTransition({ from: 'empty', event: 'addValid', last: true })
		expect(stored.observed).toStrictEqual({ to: 'populated', result: 'stored' })
		const cases = buildManagerCases()
		expect(cases).toHaveLength(36)
		const scenarios = buildManagerScenarios()
		expect(scenarios).toHaveLength(3)
	})
})
