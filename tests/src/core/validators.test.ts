import {
	buildDirective,
	buildOutcome,
	buildProof,
	isBrief,
	isBriefInput,
	isBriefManagerSnapshot,
	isCitation,
	isDirective,
	isDirectiveDomain,
	isDirectiveOperation,
	isExample,
	isGap,
	isGiven,
	isManifest,
	isOutcome,
	isOutput,
	isOutputFormat,
	isProof,
	isReference,
	isRisk,
	isRiskSeverity,
} from '@src/core'
import { describe, expect, it } from 'vitest'
import { AccessorInterpretation, buildAdversarialValues, buildReadyBrief } from '../../setup.js'

const VOCABULARY_GUARDS = [
	{
		name: 'isDirectiveOperation',
		guard: isDirectiveOperation,
		valid: 'refactor',
		invalid: 'improve',
	},
	{ name: 'isDirectiveDomain', guard: isDirectiveDomain, valid: 'code', invalid: 'frontend' },
	{ name: 'isOutputFormat', guard: isOutputFormat, valid: 'diff', invalid: 'patch' },
	{ name: 'isRiskSeverity', guard: isRiskSeverity, valid: 'high', invalid: 'critical' },
]

const RECORD_GUARDS = [
	{
		name: 'isDirective',
		guard: isDirective,
		valid: { operation: 'refactor', domain: 'code', statement: 'Refactor useForm.' },
		offContract: { operation: 'improve', domain: 'code', statement: 'Refactor useForm.' },
	},
	{
		name: 'isReference',
		guard: isReference,
		valid: { path: 'src/core/types.ts', note: 'the published contract' },
		offContract: { path: 'src/core/types.ts' },
	},
	{
		name: 'isManifest',
		guard: isManifest,
		valid: { read: [], edit: [], locked: [], forbidden: [] },
		offContract: { read: [], edit: [], locked: [] },
	},
	{
		name: 'isOutcome',
		guard: isOutcome,
		valid: { rank: 1, text: 'the tests pass', required: true },
		offContract: { rank: 0, text: 'the tests pass', required: true },
	},
	{
		name: 'isGiven',
		guard: isGiven,
		valid: { category: 'convention', name: 'indentation', value: 'tabs' },
		offContract: { category: '', name: 'indentation', value: 'tabs' },
	},
	{
		name: 'isExample',
		guard: isExample,
		valid: { input: '<input required>', output: 'el.validity' },
		offContract: { input: '', output: 'el.validity' },
	},
	{
		name: 'isCitation',
		guard: isCitation,
		valid: { name: 'MDN', url: 'https://developer.mozilla.org/', note: 'native validity' },
		offContract: { name: 'MDN', url: 'https://developer.mozilla.org/' },
	},
	{
		name: 'isGap',
		guard: isGap,
		valid: { field: 'output', question: 'Diff or files?', blocking: true },
		offContract: { field: 'output', question: 'Diff or files?', blocking: 'yes' },
	},
	{
		name: 'isRisk',
		guard: isRisk,
		valid: { severity: 'medium', text: 'subtle drift', mitigation: 'assert in tests' },
		offContract: { severity: 'critical', text: 'subtle drift', mitigation: 'assert in tests' },
	},
	{
		name: 'isOutput',
		guard: isOutput,
		valid: { format: 'diff' },
		offContract: { format: 'patch' },
	},
	{
		name: 'isProof',
		guard: isProof,
		valid: { text: 'tests pass', command: 'npm test' },
		offContract: { text: 'tests pass', command: '' },
	},
	{
		name: 'isBriefInput',
		guard: isBriefInput,
		valid: { text: 'Refactor useForm.' },
		offContract: { text: 123 },
	},
]

const OPTIONAL_MEMBERS = [
	{
		name: 'isExample',
		guard: isExample,
		key: 'note',
		valid: { input: '<input required>', output: 'el.validity' },
	},
	{
		name: 'isGap',
		guard: isGap,
		key: 'candidates',
		valid: { field: 'output', question: 'Diff or files?', blocking: true },
	},
	{ name: 'isOutput', guard: isOutput, key: 'sections', valid: { format: 'diff' } },
	{ name: 'isOutput', guard: isOutput, key: 'include', valid: { format: 'diff' } },
	{ name: 'isOutput', guard: isOutput, key: 'exclude', valid: { format: 'diff' } },
	{ name: 'isBrief', guard: isBrief, key: 'trace', valid: buildReadyBrief() },
	{ name: 'isBrief', guard: isBrief, key: 'hash', valid: buildReadyBrief() },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'text', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'segments', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'interpretation', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'directive', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'authority', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'manifest', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'outcomes', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'rules', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'invariants', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'givens', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'examples', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'assumptions', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'citations', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'gaps', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'risks', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'output', valid: {} },
	{ name: 'isBriefInput', guard: isBriefInput, key: 'proofs', valid: {} },
]

describe('vocabulary guards', () => {
	it('covers every closed vocabulary', () => {
		expect(VOCABULARY_GUARDS.map((entry) => entry.name)).toStrictEqual([
			'isDirectiveOperation',
			'isDirectiveDomain',
			'isOutputFormat',
			'isRiskSeverity',
		])
	})

	it.for(VOCABULARY_GUARDS)(
		'`$name` accepts an on-vocabulary literal and refuses everything else',
		(entry) => {
			expect(entry.guard(entry.valid)).toBe(true)
			expect(entry.guard(entry.invalid)).toBe(false)
			for (const value of buildAdversarialValues()) expect(entry.guard(value)).toBe(false)
		},
	)
})

describe('record guards', () => {
	it('covers every documented record type', () => {
		expect(RECORD_GUARDS.map((entry) => entry.name)).toStrictEqual([
			'isDirective',
			'isReference',
			'isManifest',
			'isOutcome',
			'isGiven',
			'isExample',
			'isCitation',
			'isGap',
			'isRisk',
			'isOutput',
			'isProof',
			'isBriefInput',
		])
	})

	it.for(RECORD_GUARDS)('`$name` accepts a well-formed record', (entry) => {
		expect(entry.guard(entry.valid)).toBe(true)
	})

	it.for(RECORD_GUARDS)('`$name` refuses an off-contract record', (entry) => {
		expect(entry.guard(entry.offContract)).toBe(false)
	})

	it.for(RECORD_GUARDS)('`$name` rejects an extra key as an exact record guard', (entry) => {
		expect(entry.guard({ ...entry.valid, surplus: 1 })).toBe(false)
	})

	it.for(RECORD_GUARDS.filter((entry) => entry.name !== 'isBriefInput'))(
		'`$name` never throws on untrusted input',
		(entry) => {
			for (const value of buildAdversarialValues()) expect(entry.guard(value)).toBe(false)
		},
	)
})

describe('optional record members', () => {
	it('covers every guard carrying an optional key', () => {
		expect(OPTIONAL_MEMBERS.map((entry) => `${entry.name}.${entry.key}`)).toStrictEqual([
			'isExample.note',
			'isGap.candidates',
			'isOutput.sections',
			'isOutput.include',
			'isOutput.exclude',
			'isBrief.trace',
			'isBrief.hash',
			'isBriefInput.text',
			'isBriefInput.segments',
			'isBriefInput.interpretation',
			'isBriefInput.directive',
			'isBriefInput.authority',
			'isBriefInput.manifest',
			'isBriefInput.outcomes',
			'isBriefInput.rules',
			'isBriefInput.invariants',
			'isBriefInput.givens',
			'isBriefInput.examples',
			'isBriefInput.assumptions',
			'isBriefInput.citations',
			'isBriefInput.gaps',
			'isBriefInput.risks',
			'isBriefInput.output',
			'isBriefInput.proofs',
		])
	})

	it.for(OPTIONAL_MEMBERS)(
		'`$name.$key` accepts an absent key and refuses a present-but-undefined one',
		(entry) => {
			expect(Object.hasOwn(entry.valid, entry.key)).toBe(false)
			expect(entry.guard(entry.valid)).toBe(true)
			expect(entry.guard({ ...entry.valid, [entry.key]: undefined })).toBe(false)
		},
	)
})

describe('isBrief', () => {
	it('accepts the whole exact-record contract', () => {
		expect(isBrief(buildReadyBrief())).toBe(true)
	})

	it('refuses a brief missing its sections', () => {
		expect(isBrief({ directive: { operation: 'plan', domain: 'ops', statement: 'x.' } })).toBe(
			false,
		)
	})

	it('refuses an extra top-level key', () => {
		expect(isBrief({ ...buildReadyBrief(), surplus: 1 })).toBe(false)
	})

	it('refuses a brief whose nested section is off-contract', () => {
		expect(isBrief({ ...buildReadyBrief(), outcomes: [{ rank: 1, text: 'x' }] })).toBe(false)
		expect(
			isBrief({ ...buildReadyBrief(), gaps: [{ field: 'a', question: 'b', blocking: 'yes' }] }),
		).toBe(false)
	})

	it('accepts a pinned brief and refuses an empty trace', () => {
		expect(isBrief({ ...buildReadyBrief(), trace: 't', hash: 'abcd1234' })).toBe(true)
		expect(isBrief({ ...buildReadyBrief(), trace: '' })).toBe(false)
	})

	it('never throws on untrusted input', () => {
		for (const value of buildAdversarialValues()) expect(isBrief(value)).toBe(false)
	})
})

describe('isBriefInput', () => {
	it('accepts an empty record because every key is optional', () => {
		expect(isBriefInput({})).toBe(true)
	})

	it('accepts multiline text and valid partial section combinations', () => {
		expect(isBriefInput({ text: 'Line one\nLine two\r\nLine three' })).toBe(true)
		expect(
			isBriefInput({
				text: 'Refactor the store.',
				directive: buildDirective('refactor', 'code', 'Refactor the store.'),
				outcomes: [buildOutcome(1, 'the store passes tests')],
				proofs: [buildProof('checks pass', 'npm run check')],
			}),
		).toBe(true)
		expect(
			isBriefInput({
				directive: buildDirective('plan', 'ops', 'Plan the release.'),
				outcomes: [buildOutcome(1, 'the plan is recorded')],
			}),
		).toBe(true)
	})

	it('accepts a valid foreign class-instance interpretation', () => {
		expect(isBriefInput({ interpretation: new AccessorInterpretation() })).toBe(true)
	})

	it('refuses invalid field types and malformed nested sections', () => {
		expect(isBriefInput({ text: 123 })).toBe(false)
		expect(
			isBriefInput({ directive: { operation: 'improve', domain: 'code', statement: 'x' } }),
		).toBe(false)
		expect(isBriefInput({ directive: 'not a directive' })).toBe(false)
		expect(isBriefInput({ interpretation: {} })).toBe(false)
	})

	it('refuses extra enumerable and non-enumerable keys', () => {
		expect(isBriefInput({ text: 'ok', surplus: 1 })).toBe(false)
		const withHidden = Object.defineProperty({ text: 'ok' }, 'hidden', {
			value: 1,
			enumerable: false,
		})
		expect(isBriefInput(withHidden)).toBe(false)
	})

	it('refuses arrays, primitives, and throwing getters without throwing', () => {
		for (const value of [
			[],
			['text'],
			undefined,
			null,
			0,
			Number.NaN,
			'',
			'brief',
			true,
			Symbol('brief'),
			Number,
		]) {
			expect(isBriefInput(value)).toBe(false)
		}
		const throwingText = Object.defineProperty({}, 'text', {
			enumerable: true,
			get() {
				throw new Error('throwing text getter')
			},
		})
		const throwingInterpretation = Object.defineProperty({}, 'interpretation', {
			enumerable: true,
			get() {
				throw new Error('throwing interpretation getter')
			},
		})
		expect(isBriefInput(throwingText)).toBe(false)
		expect(isBriefInput(throwingInterpretation)).toBe(false)
		for (const value of buildAdversarialValues()) {
			expect(typeof isBriefInput(value)).toBe('boolean')
		}
	})

	it('validates BriefInput.segments cleanly on valid, empty, malformed, sparse, and throwing values', () => {
		expect(isBriefInput({ segments: ['section 1', 'section 2'] })).toBe(true)
		expect(isBriefInput({ segments: [] })).toBe(true)
		expect(isBriefInput({ segments: ['ok', 123] })).toBe(false)
		const sparse = new Array<string>(2)
		sparse[0] = 'only-first'
		expect(isBriefInput({ segments: sparse })).toBe(false)
		expect(isBriefInput({ segments: undefined })).toBe(false)
		const throwingSegments = Object.defineProperty({}, 'segments', {
			enumerable: true,
			get() {
				throw new Error('throwing segments getter')
			},
		})
		expect(isBriefInput(throwingSegments)).toBe(false)
	})

	it('validates BriefManagerSnapshot uniqueness, positive safe versions, and hostile proxies', () => {
		const brief = buildReadyBrief()
		expect(isBriefManagerSnapshot({ records: [] })).toBe(true)
		expect(
			isBriefManagerSnapshot({
				records: [{ id: 'r1', brief, version: 2, hash: 'abcd1234' }],
			}),
		).toBe(true)
		expect(
			isBriefManagerSnapshot({
				records: [
					{ id: 'dup', brief, version: 1, hash: 'a' },
					{ id: 'dup', brief, version: 2, hash: 'b' },
				],
			}),
		).toBe(false)
		expect(
			isBriefManagerSnapshot({
				records: [{ id: 'r1', brief, version: 0, hash: 'a' }],
			}),
		).toBe(false)
		expect(
			isBriefManagerSnapshot({
				records: [{ id: 'r1', brief, version: 1.5, hash: 'a' }],
			}),
		).toBe(false)
		expect(
			isBriefManagerSnapshot({
				records: [{ id: 'r1', brief, version: Number.MAX_SAFE_INTEGER + 1, hash: 'a' }],
			}),
		).toBe(false)
		expect(
			isBriefManagerSnapshot({
				records: [{ id: 'r1', brief: { bad: true }, version: 1, hash: 'a' }],
			}),
		).toBe(false)
		expect(isBriefManagerSnapshot({ records: [], extra: true })).toBe(false)
		for (const value of buildAdversarialValues()) {
			expect(typeof isBriefManagerSnapshot(value)).toBe('boolean')
		}
	})
})
