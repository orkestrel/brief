import type { ContractInterface, ContractShape } from '@orkestrel/contract'
import type {
	Brief,
	BriefTrackerInterface,
	BriefTrackerOptions,
	EntryContractOptions,
} from './types.js'
import {
	arrayOf,
	arrayShape,
	booleanShape,
	createContract,
	defaultOption,
	literalOf,
	literalShape,
	numberShape,
	objectShape,
	oneOfShape,
	optionalShape,
	optionFaultToError,
	recordShape,
	resolveOptionFields,
} from '@orkestrel/contract'
import { BRIEF_EVENTS, MODEL_EVENTS } from './constants.js'
import { BriefError } from './errors.js'
import { briefIdShape, briefShape, lineShape, textShape } from './shapers.js'
import { BriefTracker } from './trackers/BriefTracker.js'

/** Creates a {@link BriefTrackerInterface} tracking append-only entries over one immutable {@link Brief}. */
export function createBriefTracker(
	brief: Brief,
	options?: BriefTrackerOptions,
): BriefTrackerInterface {
	return new BriefTracker(brief, options)
}

/** Compiles the full contract bundle (`schema`, `is`, `parse`, `generate`) for {@link Brief} values. */
export function createBriefContract(): ContractInterface<Brief> {
	return createContract(briefShape)
}

/** Compiles a brief-specific entry contract narrowing `outcome`, `gap`, and `limit` literals to `brief`. */
export function createEntryContract(
	brief: Brief,
	options?: EntryContractOptions,
): ContractInterface<unknown> {
	const { events } = resolveOptionFields(
		options,
		{ events: defaultOption(arrayOf(literalOf(BRIEF_EVENTS)), MODEL_EVENTS) },
		{
			door: 'createEntryContract',
			refuse: (fault) =>
				new BriefError(optionFaultToError(fault, 'createEntryContract').message, {
					code: 'INVALID',
					context: { path: fault.path },
				}),
		},
	)
	const allowed = new Set(events)
	const outcomeIds = brief.outcomes.map((o) => o.id)
	const gapIds = (brief.gaps ?? []).map((g) => g.id)
	const limits = brief.limits ?? []
	const limitIds = limits.map((l) => l.id)
	const spendIds = limits.filter((l) => l.cap !== undefined).map((l) => l.id)
	const lockIds = limits.filter((l) => l.lock !== undefined).map((l) => l.id)
	const branches: ContractShape[] = []

	if (allowed.has('settle') && outcomeIds.length > 0) {
		branches.push(
			objectShape({
				event: literalShape(['settle']),
				outcome: literalShape(outcomeIds),
				met: booleanShape(),
				evidence: textShape,
				truncated: optionalShape(booleanShape()),
				artifact: optionalShape(lineShape),
				metrics: optionalShape(recordShape(numberShape())),
			}),
		)
	}
	if (allowed.has('ask'))
		branches.push(
			objectShape({
				event: literalShape(['ask']),
				id: briefIdShape,
				question: lineShape,
				candidates: optionalShape(arrayShape(lineShape)),
			}),
		)
	if (allowed.has('decide') && gapIds.length > 0)
		branches.push(
			objectShape({
				event: literalShape(['decide']),
				gap: literalShape(gapIds),
				answer: lineShape,
			}),
		)
	if (allowed.has('note'))
		branches.push(objectShape({ event: literalShape(['note']), text: lineShape }))
	if (allowed.has('spend') && spendIds.length > 0)
		branches.push(
			objectShape({
				event: literalShape(['spend']),
				limit: literalShape(spendIds),
				amount: numberShape({ min: 0 }),
			}),
		)
	if (allowed.has('trip') && limitIds.length > 0)
		branches.push(
			objectShape({
				event: literalShape(['trip']),
				limit: literalShape(limitIds),
				evidence: lineShape,
			}),
		)
	if (allowed.has('lock') && lockIds.length > 0)
		branches.push(
			objectShape({
				event: literalShape(['lock']),
				limit: literalShape(lockIds),
				satisfied: booleanShape(),
				evidence: optionalShape(lineShape),
			}),
		)
	const first = branches[0]
	if (first === undefined)
		throw new BriefError('Missing branch', { code: 'INVALID', context: { field: 'events' } })
	return createContract(branches.length === 1 ? first : oneOfShape(...branches))
}
