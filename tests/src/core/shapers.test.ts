import type { BriefEntry } from '@src/core'
import { createContract } from '@orkestrel/contract'
import {
	briefEntryShape,
	briefIdShape,
	briefRecordShape,
	briefShape,
	briefToHash,
	clauseShape,
	hashShape,
	isBrief,
	isBriefClause,
	isBriefEntry,
	isBriefHash,
	isBriefId,
	isBriefRecord,
	isLine,
	isText,
	lineShape,
	textShape,
} from '@src/core'
import { describe, expect, it } from 'vitest'
import { buildFullBrief, buildMinimalBrief } from '../../setup.js'

describe('contract shapers and validator parity', () => {
	it('aligns primitive shapers with validators for accepted and refused values', () => {
		expect(createContract(textShape).is('hello')).toBe(true)
		expect(isText('hello')).toBe(true)
		expect(createContract(textShape).is('a\nb')).toBe(false)
		expect(isText('a\nb')).toBe(false)

		expect(createContract(lineShape).is('ok')).toBe(true)
		expect(isLine('ok')).toBe(true)
		expect(createContract(lineShape).is('')).toBe(false)
		expect(isLine('')).toBe(false)

		expect(createContract(briefIdShape).is('out_1')).toBe(true)
		expect(isBriefId('out_1')).toBe(true)
		expect(createContract(briefIdShape).is('')).toBe(false)
		expect(isBriefId('')).toBe(false)

		expect(createContract(hashShape).is('0123456789abcdef')).toBe(true)
		expect(isBriefHash('0123456789abcdef')).toBe(true)
		expect(createContract(hashShape).is('short')).toBe(false)
		expect(isBriefHash('short')).toBe(false)

		const validClause = { metric: 'acc', operator: 'atLeast', value: 0.9 }
		const invalidClause = { metric: '', operator: 'atLeast', value: 0.9 }
		expect(createContract(clauseShape).is(validClause)).toBe(true)
		expect(isBriefClause(validClause)).toBe(true)
		expect(createContract(clauseShape).is(invalidClause)).toBe(false)
		expect(isBriefClause(invalidClause)).toBe(false)
	})

	it('compiles briefShape, briefEntryShape, and briefRecordShape contracts with explicit true and false parity', () => {
		const briefContract = createContract(briefShape)
		const entryContract = createContract(briefEntryShape)
		const recordContract = createContract(briefRecordShape)
		const full = buildFullBrief()
		const minimal = buildMinimalBrief()
		const hash = briefToHash(minimal)
		const entry: BriefEntry = { event: 'note', text: 'verified' }
		const badEntry = { event: 'note', text: '' }
		const badBrief = { goal: 'x', outcomes: [] }
		const validRecord = { brief: minimal, hash, entries: [entry] }
		const badRecord = { brief: minimal, hash: 'bad', entries: [entry] }

		expect(briefContract.is(minimal)).toBe(true)
		expect(isBrief(minimal)).toBe(true)
		expect(briefContract.is(full)).toBe(true)
		expect(isBrief(full)).toBe(true)
		expect(briefContract.is(badBrief)).toBe(false)
		expect(isBrief(badBrief)).toBe(false)

		expect(entryContract.is(entry)).toBe(true)
		expect(isBriefEntry(entry)).toBe(true)
		expect(entryContract.is(badEntry)).toBe(false)
		expect(isBriefEntry(badEntry)).toBe(false)

		expect(recordContract.is(validRecord)).toBe(true)
		expect(isBriefRecord(validRecord)).toBe(true)
		expect(recordContract.is(badRecord)).toBe(false)
		expect(isBriefRecord(badRecord)).toBe(false)
	})
})
