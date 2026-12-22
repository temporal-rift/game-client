import { describe, expect, it } from 'vitest'
import { actionSelectionFor, pickOutcome } from '../action/actionTargeting'
import { selectActionRoundView } from '../action/actionView'
import { baseGameState } from '../game/gameStateFixtures'
import { toBoardView } from '../board/boardView'
import type { GameStateView } from '../api/projection'

const rules = { maxEras: 5, maxMarksPerEra: 1 }
const event: GameStateView['activeEvents'][number] = {
  eventId: 'event', title: 'Carried event', carryOverState: 'CASCADED',
  outcomes: [42, 42, 16].map((weight, i) => ({ outcomeId: `out-${i}`, description: `Outcome ${i}`, initialProbability: i === 0 ? 50 : 25, openingWeight: weight, openingEligible: true })),
}
const state = baseGameState({ objectiveMarkRules: rules, actionMode: 'TWO_SLOT', myRoundPlan: { cardAvailable: true, specialAvailable: true }, readyPlayerIds: [], activeEvents: [event] })

describe('objective mode', () => {
  it.each([undefined, 'SINGLE_SLOT'] as const)('waits for the two-slot route when objective action mode is %s', actionMode => {
    expect(selectActionRoundView({ ...state, actionMode })).toEqual({ kind: 'unavailable', reason: 'Waiting for the objective round plan window.' })
  })
  it('keeps printed, opening and public bands separate from private weights and legacy thresholds', () => {
    const view = toBoardView({ ...state, myObjectiveMarks: 3 }, null)
    expect(view.events[0].outcomes[0]).toMatchObject({ printedWeight: 50, openingWeight: 42, openingEligible: true, band: 'unknown' })
    expect(view.faction).toMatchObject({ objectiveMarks: 3, winScoreThreshold: null, usesEraPlacement: false })
    expect(view.header.round?.of).toBe(3)
  })
  it('accepts only a strict opening underdog for Rewrite', () => {
    const view = selectActionRoundView({ ...state, myFaction: 'REVISIONISTS', mySpecialActions: ['REWRITE'], mySpecialAvailability: [{ specialAction: 'REWRITE', isAvailableThisRound: true }, { specialAction: 'MIMIC', isAvailableThisRound: false }, { specialAction: 'OBSCURE', isAvailableThisRound: false }] })
    if (view.kind !== 'open') throw new Error('Expected open round')
    for (const [index, complete] of [[0, false], [1, false], [2, true]] as const) {
      expect(actionSelectionFor(view, { kind: 'special', specialAction: 'REWRITE', coordinates: { targetEventId: 'event', targetOutcomeId: `out-${index}` } }).isComplete).toBe(complete)
    }
  })
  it('keeps forecast mode when selecting a current writing and requires an offered private reserve coordinate', () => {
    const view = selectActionRoundView({ ...state, myFaction: 'PROPHETS', mySpecialActions: ['FORESIGHT'], mySpecialAvailability: [{ specialAction: 'FORESIGHT', isAvailableThisRound: true, foresightModes: ['RESERVE'] }, { specialAction: 'SEAL', isAvailableThisRound: false }, { specialAction: 'FULFILLMENT', isAvailableThisRound: false }], myForesightPreview: { nextEraNumber: 3, revealedEvents: [{ catalogEventId: 'catalog', title: 'Future', outcomes: [{ catalogOutcomeId: 'one', description: 'One', initialProbability: 50 }, { catalogOutcomeId: 'two', description: 'Two', initialProbability: 50 }] }] } })
    if (view.kind !== 'open') throw new Error('Expected open round')
    expect(pickOutcome('EVENT_OUTCOME', { foresightMode: 'WRITE_AND_PREVIEW' }, 'event', 'out-0')).toEqual({ foresightMode: 'WRITE_AND_PREVIEW', targetEventId: 'event', targetOutcomeId: 'out-0' })
    expect(actionSelectionFor(view, { kind: 'special', specialAction: 'FORESIGHT', coordinates: { foresightMode: 'RESERVE', reservation: { catalogEventId: 'catalog', outcomeIndex: 1 } } }).isComplete).toBe(true)
    expect(actionSelectionFor(view, { kind: 'special', specialAction: 'FORESIGHT', coordinates: { foresightMode: 'PREVIEW_ONLY' } }).isComplete).toBe(false)
  })
})
