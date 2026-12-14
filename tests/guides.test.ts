import { GuideCommand } from '@orkestrel/guide/server'
import { readInventory } from '@orkestrel/test/server'
import { createVitest } from 'vitest/node'

const ROOT = new URL('../', import.meta.url)
const PATTERNS = Object.freeze([
	'src/**/*.ts',
	'tests/**/*.ts',
	'tests/**/*.md',
	'guides/*.md',
	'*.md',
])
const MODULES = Object.freeze({
	'@orkestrel/brief': 'src/core',
	'@src/core': 'src/core',
})
const LANGUAGES = Object.freeze(['ts'])
const FOREIGN: readonly string[] = Object.freeze([])
const OPTIONS_OWNERS: Readonly<Record<string, string>> = Object.freeze({
	BriefErrorOptions: 'src/core/errors.ts',
	BriefTrackerOptions: 'src/core/trackers/BriefTracker.ts',
	EntryContractOptions: 'src/core/factories.ts',
	TicketOptions: 'src/core/helpers.ts',
})
const CORE_CAMEL_PATTERN = /`([a-z]+[A-Z][A-Za-z0-9_]*)`/g
const JSDOC_LINE_PATTERN = /^\s*\*/
const OPTIONS_EXPORT_PATTERN = /^export interface ([A-Z][A-Za-z0-9_]*Options)\b/gm
const PROP_PATTERN = /^\s*(?:readonly\s+)?([a-z][A-Za-z0-9_]*)\??:/gm

await new GuideCommand({
	root: ROOT,
	patterns: PATTERNS,
	modules: MODULES,
	languages: LANGUAGES,
	language: 'ts',
	reader: readInventory,
	runner: createVitest,
}).execute(async ({ files, report, root, rows }) => {
	const { describe, expect, it } = await import('vitest')
	const { createContract, numberShape, objectShape } = await import('@orkestrel/contract')
	const { computeSymbolKey, createSource, findMissing, findMissingSymbols } =
		await import('@orkestrel/guide')
	const {
		BriefError,
		BriefTracker,
		admitWire,
		briefToCommit,
		briefToContent,
		briefToDispatch,
		briefToHash,
		briefToMeasure,
		briefToPhase,
		buildTicket,
		computeBriefStatus,
		createBriefContract,
		createBriefTracker,
		createEntryContract,
		estimateScratchTokens,
		freezeGraph,
		hasTargetOverlap,
		isBriefError,
		matchesBriefClause,
		normalizeBrief,
		parseBriefJSON,
		parseBriefMarkdown,
		parseBriefRecord,
		parseBulletGroups,
		parseClauseText,
		parseEntry,
		parseWire,
		renderBrief,
		renderBriefStatus,
		reviseBrief,
		scanBrief,
		scanEntry,
		scanGrounding,
		settlementToEntries,
		snapshotBrief,
		snapshotBriefEntry,
		snapshotBriefRecord,
		subjectToGivens,
		textToFencedLines,
	} = await import('../src/core/index.js')

	describe('Brief guides parity', () => {
		it('accepts valid manifest input and sections', () => {
			expect(root.length).toBeGreaterThan(0)
			expect(rows).toHaveLength(1)
			expect(report.input).toEqual([])
			expect(report.sections).toEqual([])
		})

		it('matches barrel, source, and documented surface bijectively', () => {
			expect(report.surface).toEqual([])
			expect(report.methods).toEqual([])
			expect(report.declarations).toEqual([])
			const first = rows[0]
			expect(first?.guide.surface().length).toBeGreaterThan(50)
		})

		it('keeps every local link, test link, fence language, and import valid', () => {
			expect(report.links).toEqual([])
			expect(report.tests).toEqual([])
			expect(report.fences).toEqual([])
			expect(report.imports).toEqual([])
		})

		it('covers every exported function and tracker method in guide fences', () => {
			expect(report.examples.fences).toEqual([])
			expect(report.examples.functions).toEqual([])
			expect(report.examples.methods).toEqual([])
			expect(report.examples.titles).toEqual([])
		})

		it('keeps summaries, signatures, and README tagline aligned with source', () => {
			expect(report.drift).toEqual([])
			expect(report.pitch).toEqual([])
		})

		it('binds every exported Options interface to one owning implementation file', () => {
			const typesText = files['src/core/types.ts'] ?? ''
			const declaredOptions = [...typesText.matchAll(OPTIONS_EXPORT_PATTERN)]
				.map((match) => match[1] ?? '')
				.filter((name) => name.length > 0)
			expect(declaredOptions.sort()).toEqual(Object.keys(OPTIONS_OWNERS).sort())
			const missingOwners = declaredOptions.filter((name) => {
				const ownerPath = OPTIONS_OWNERS[name] ?? ''
				const ownerText = files[ownerPath] ?? ''
				return !ownerText.includes(name)
			})
			expect(missingOwners).toEqual([])
			expect(declaredOptions.includes('MissingOptions')).toBe(false)
		})

		it('keeps JSDoc backticked camelCase identifiers local or declared foreign', () => {
			const sourceView = createSource({ files, module: 'src/core' })
			const knownNames = new Set([
				...sourceView.surface().map((symbol) => symbol.name),
				...[...(files['src/core/types.ts'] ?? '').matchAll(PROP_PATTERN)]
					.map((match) => match[1] ?? '')
					.filter((name) => name.length > 0),
			])
			const srcTokens = Object.entries(files)
				.filter(([filePath]) => filePath.startsWith('src/'))
				.flatMap(([, content]) =>
					content
						.split(/\r?\n/)
						.filter((line) => JSDOC_LINE_PATTERN.test(line))
						.flatMap((line) =>
							[...line.matchAll(CORE_CAMEL_PATTERN)].map((match) => match[1] ?? ''),
						)
						.filter((token) => token.length > 0),
				)
			const unknownTokens = srcTokens.filter(
				(token) => !knownNames.has(token) && !FOREIGN.includes(token),
			)
			expect(unknownTokens).toEqual([])
			expect(
				sourceView
					.methods('BriefTrackerInterface')
					.map((method) => method.name)
					.sort(),
			).toEqual(['add', 'destroy', 'snapshot'])
		})

		it('proves surface bijection rejects phantom and missing symbols', () => {
			const synthetic = createSource({
				files: {
					'src/core/index.ts': "export * from './sample.js'\n",
					'src/core/sample.ts': 'export function createSample(): number { return 1 }\n',
				},
				module: 'src/core',
			})
			expect(
				findMissingSymbols(synthetic.exports(), [{ name: 'createSample', keyword: 'const' }]),
			).toEqual([computeSymbolKey({ name: 'createSample', keyword: 'function' })])
			expect(findMissing(['a', 'b'], ['a'])).toEqual(['b'])
		})

		it('executes guide surface example 1 cleanly', () => {
			const clause = parseClauseText('latency atMost 25')
			expect(clause).toEqual({ metric: 'latency', operator: 'atMost', value: 25 })
			if (clause === undefined) throw new Error('Expected parsed clause')
			const brief = snapshotBrief(
				normalizeBrief({
					goal: 'Deliver verified module timing report',
					references: [{ target: 'src/**', access: 'read', note: 'source tree' }],
					outcomes: [
						{
							id: 'OUT_ONE',
							text: 'Timing stays bounded',
							proof: { verifier: 'metric', text: 'Latency measured under threshold', clause },
						},
					],
					output: 'Markdown summary and metric table',
				}),
			)
			const markdown = renderBrief(brief)
			const roundTrip = parseBriefMarkdown(markdown)
			const jsonRoundTrip = parseBriefJSON(briefToContent(brief))
			const entry = snapshotBriefEntry(parseEntry({ event: 'note', text: 'Measured 12 ms' }))
			const record = parseBriefRecord(
				snapshotBriefRecord({ brief, hash: briefToHash(brief), entries: [entry] }),
			)
			expect(roundTrip).toEqual(brief)
			expect(jsonRoundTrip).toEqual(brief)
			expect(record?.hash).toBe(briefToHash(brief))
			expect(createBriefContract().is(brief)).toBe(true)
			expect(createEntryContract(brief).is(entry)).toBe(true)
			expect(parseBulletGroups(['- OUTCOME_ONE', '  cap: 10'])).toHaveLength(1)
			expect(textToFencedLines('sample ``` code')[0]).toBe('````')
			expect(hasTargetOverlap('src/**', 'src/core/*.ts')).toBe(true)
			expect(freezeGraph({ note: 'immutable', ok: true })).toEqual({ note: 'immutable', ok: true })
			expect(isBriefError(new BriefError('Reserved fault', { code: 'INVALID' }))).toBe(true)
		})

		it('executes guide dispatch, ticket, grounding, and tracker example 2 cleanly', () => {
			const p95Clause = parseClauseText('p95 atMost 40')
			if (p95Clause === undefined) throw new Error('Expected parsed p95 clause')
			const brief = normalizeBrief({
				goal: 'Keep p95 latency under budget',
				references: [{ target: 'src/timer.ts', access: 'write', note: 'target module' }],
				outcomes: [
					{
						id: 'OUT_LATENCY',
						text: 'Latency below ceiling',
						proof: { verifier: 'metric', text: 'Measured p95 metric', clause: p95Clause },
					},
				],
				output: 'One verified settle entry',
			})
			expect(scanBrief(brief)).toEqual([])
			const tracker = new BriefTracker(brief)
			const candidate = parseEntry({
				event: 'settle',
				outcome: 'OUT_LATENCY',
				met: true,
				evidence: 'p95=18',
				metrics: { p95: 18 },
			})
			expect(candidate).toBeDefined()
			if (candidate === undefined) throw new Error('Expected valid settle entry')
			expect(scanEntry(brief, [], candidate)).toEqual([])
			const afterAdd = tracker.add(candidate)
			expect(afterAdd.state).toBe('done')
			const snapshot = tracker.snapshot()
			createBriefTracker(brief).destroy()
			tracker.destroy()
			const status = computeBriefStatus(brief, snapshot.entries)
			expect(renderBriefStatus(brief, status)).toContain('OUT_LATENCY')
			const dispatch = briefToDispatch(brief, snapshot.entries)
			expect(dispatch.contract).toBe(renderBrief(brief))
			expect(briefToMeasure(brief, snapshot.entries).open).toBe(0)
			const ticket = buildTicket({
				schema: 'LatencyCheck',
				outcome: 'OUT_LATENCY',
				fields: ['p95'],
				sources: ['p95=18'],
			})
			expect(estimateScratchTokens(ticket.prompt)).toBeLessThanOrEqual(ticket.ceiling)
			expect(matchesBriefClause(p95Clause, { p95: 18 })).toBe(true)
			const wire = parseWire('Check: p95 18 18 same\nReadings: p95=[18]\n{"p95":18}\nVerdict: met')
			expect(scanGrounding(ticket.sources, wire?.record)).toEqual([])
			const wireContract = createContract(objectShape({ p95: numberShape() }))
			expect(admitWire(ticket, wire, wireContract).verdict).toBe('accepted')
			expect(
				admitWire(
					buildTicket({
						schema: 'LatencyCheck',
						outcome: 'OUT_LATENCY',
						fields: ['p95'],
						sources: ['p95=99'],
					}),
					wire,
					wireContract,
				).verdict,
			).toBe('refused')
			const revised = reviseBrief(
				{ brief, hash: briefToHash(brief), entries: snapshot.entries },
				{ output: 'Markdown table' },
			)
			expect(revised.brief.parent).toBe(briefToHash(brief))
		})

		it('executes guide adapter example 3 cleanly', () => {
			const brief = normalizeBrief({
				goal: 'Project workflow progress to memory',
				references: [{ target: 'src/job.ts', access: 'read', note: 'worker unit' }],
				outcomes: [
					{
						id: 'OUT_SYNC',
						text: 'Job state settled',
						proof: { verifier: 'contract', text: 'Contract matches output' },
					},
				],
				output: 'Settled claim list',
			})
			expect(subjectToGivens({ retries: 2 })).toEqual([{ name: 'retries', value: '2' }])
			expect(briefToPhase(brief, []).definition.tasks).toHaveLength(1)
			const entries = settlementToEntries(brief, {
				results: [{ task: 'OUT_SYNC', status: 'completed' }],
			})
			expect(entries).toHaveLength(1)
			expect(briefToCommit(brief, entries, { session: 's1' }).episode?.session).toBe('s1')
		})
	})
})
