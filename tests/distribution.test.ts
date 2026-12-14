import { cpSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
	buildDistributionCases,
	createDistributionSuite,
	readDistributionOutput,
	runDistributionNode,
	writeDistributionFile,
} from './setupDistribution.js'

const DISTRIBUTION_SUITE = createDistributionSuite()

describe('installed package consumer', () => {
	const cases = buildDistributionCases(DISTRIBUTION_SUITE).map((row) => [row.label, row] as const)

	beforeAll(() => DISTRIBUTION_SUITE.start())

	afterAll(() => DISTRIBUTION_SUITE.destroy())

	it.for(cases)('proves the package %s', async ([, row], context) => {
		const observation = await row.observe(context)
		expect(observation.actual).toStrictEqual(observation.expected)
	})

	it('publishes no browser face this proof cannot drive [requires the registry]', (context) => {
		const faces = DISTRIBUTION_SUITE.read(context).entries.filter((entry) => entry.browsable)
		expect(faces.map((entry) => entry.subpath)).toStrictEqual([])
	})

	it('recognizes branded errors across distinct installed copies and refuses unbranded and proxy values [requires the registry]', (context) => {
		const stage = DISTRIBUTION_SUITE.read(context)
		const copy = join(stage.consumer, 'node_modules', '@orkestrel', 'brief-copy')
		cpSync(stage.installed, copy, { recursive: true })
		const driver = join(stage.consumer, 'brief-errors.mjs')
		writeDistributionFile(
			driver,
			`import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import * as imported from '@orkestrel/brief'
import * as copied from './node_modules/@orkestrel/brief-copy/dist/src/core/index.js'
const required = createRequire(import.meta.url)('@orkestrel/brief')
const copies = [imported, required, copied]
assert.equal(new Set(copies.map((entry) => entry.BriefError)).size, copies.length)
for (const source of copies) {
	const error = new source.BriefError('Reserved', { code: 'INVALID' })
	class Derived extends source.BriefError {
		constructor() {
			super('Reserved', { code: 'INVALID' })
			this.name = 'Derived'
		}
	}
	for (const reader of copies) {
		assert.equal(reader.isBriefError(error), true)
		assert.equal(reader.isBriefError(new Derived()), true)
		assert.equal(reader.isBriefError(Object.assign(new Error('Reserved'), { code: 'INVALID' })), false)
		assert.equal(reader.isBriefError(new Proxy(error, {})), false)
		const plain = {}
		Object.defineProperty(plain, Symbol.for('@orkestrel/brief.BriefError'), { value: plain })
		assert.equal(reader.isBriefError(plain), false)
	}
}
`,
		)
		const result = runDistributionNode([driver], stage.consumer)
		expect(readDistributionOutput(result)).toBe('')
		expect(result.status).toBe(0)
	})
})
