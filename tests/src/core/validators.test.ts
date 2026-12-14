import {
	isBrief,
	isBriefAccess,
	isBriefClause,
	isBriefComparison,
	isBriefEntry,
	isBriefErrorCode,
	isBriefHash,
	isBriefId,
	isBriefLockCondition,
	isBriefRecord,
	isBriefTrackerOptions,
	isBriefVerifier,
	isBriefWire,
	isBriefWireDecision,
	isLine,
	isText,
	briefToHash,
} from '@src/core'
import { describe, expect, it } from 'vitest'
import { buildFullBrief, buildMinimalBrief } from '../../setup.js'

describe('scalar and literal guards', () => {
	it('validates text, single-line strings, brief identifiers, hashes, and closed literals', () => {
		expect(isText('')).toBe(true)
		expect(isText('plain text')).toBe(true)
		expect(isText('line1\nline2')).toBe(false)
		expect(isLine('')).toBe(false)
		expect(isLine('a')).toBe(true)
		expect(isBriefId('o-1.a_b')).toBe(true)
		expect(isBriefId('-bad')).toBe(false)
		expect(isBriefHash('0123456789abcdef')).toBe(true)
		expect(isBriefHash('short')).toBe(false)
		expect(isBriefAccess('write')).toBe(true)
		expect(isBriefAccess('admin')).toBe(false)
		expect(isBriefVerifier('manual')).toBe(true)
		expect(isBriefVerifier('shell')).toBe(false)
		expect(isBriefComparison('atLeast')).toBe(true)
		expect(isBriefComparison('neq')).toBe(false)
		expect(isBriefLockCondition('confined')).toBe(true)
		expect(isBriefLockCondition('dirty')).toBe(false)
		expect(isBriefErrorCode('DESTROYED')).toBe(true)
		expect(isBriefErrorCode('UNKNOWN')).toBe(false)
		expect(isBriefWireDecision('abstain')).toBe(true)
		expect(isBriefWireDecision('partial')).toBe(false)
		expect(isBriefClause({ metric: 'loss', operator: 'below', value: 0.5 })).toBe(true)
		expect(isBriefClause({ metric: 'loss', operator: 'below', value: Number.NaN })).toBe(false)
	})
})

describe('composite specification, entry, record, wire, and option guards', () => {
	it('accepts valid specifications while refusing sparse arrays, non-finite numbers, and extra option keys', () => {
		const brief = buildFullBrief()
		const hash = briefToHash(brief)
		expect(isBrief(brief)).toBe(true)
		expect(isBrief({ ...buildMinimalBrief(), outcomes: [] })).toBe(false)
		expect(
			isBrief({
				...buildMinimalBrief(),
				limits: [{ id: 'l1', text: 'bad', cap: Number.POSITIVE_INFINITY }],
			}),
		).toBe(false)

		const entries = [
			{ event: 'settle', outcome: 'o1', met: true, evidence: 'passed', metrics: { score: 1 } },
			{ event: 'ask', id: 'q1', question: 'Confirm?' },
			{ event: 'decide', gap: 'g1', answer: 'final' },
			{ event: 'note', text: 'logged' },
			{ event: 'spend', limit: 'turns', amount: 2 },
			{ event: 'trip', limit: 'turns', evidence: 'over' },
			{ event: 'lock', limit: 'srcLock', satisfied: true },
		]
		for (const entry of entries) expect(isBriefEntry(entry)).toBe(true)
		expect(isBriefEntry({ event: 'spend', limit: 'turns', amount: -1 })).toBe(false)
		expect(
			isBriefEntry({
				event: 'settle',
				outcome: 'o1',
				met: true,
				evidence: '',
				metrics: { x: Number.NaN },
			}),
		).toBe(false)

		expect(isBriefRecord({ brief, hash, entries })).toBe(true)
		expect(isBriefRecord({ brief, hash: 'bad', entries })).toBe(false)
		expect(isBriefRecord({ brief, hash, entries: new Array(2) })).toBe(false)

		expect(
			isBriefWire({
				witnesses: [{ witness: 'readings', field: 'x', values: ['1200'] }],
				record: { revenue: 1200 },
				decision: 'met',
			}),
		).toBe(true)
		expect(isBriefWire({ witnesses: [], decision: 'bogus' })).toBe(false)
		expect(isBriefWire({ witnesses: 'invalid' })).toBe(false)

		expect(isBriefTrackerOptions({ entries: [] })).toBe(true)
		expect(isBriefTrackerOptions({ entries: new Array(2) })).toBe(false)
		expect(isBriefTrackerOptions({ entries: [], unknown: true })).toBe(false)
		expect(isBriefTrackerOptions({ entries: undefined })).toBe(false)
	})
})
