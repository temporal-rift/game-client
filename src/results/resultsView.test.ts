import { describe, expect, it } from 'vitest'
import type { GameStateView } from '../api/projection'
import type { ScoresResponse } from '../api/scoring'
import { baseGameState } from '../game/gameStateFixtures'
import { selectResultsView } from './resultsView'

function terminalState(overrides: Partial<GameStateView> = {}): GameStateView {
  return baseGameState(
    {
      eraNumber: 3,
      revision: 41,
      lastUpdatedAt: '2026-09-16T00:00:00Z',
      phase: 'GAME_ENDED',
      roundNumber: null,
      myFaction: 'PROPHETS',
      myObjectiveMarks: 12,
      result: {
        endReason: 'WIN_CONDITION_MET',
        winners: [
          { playerId: 'p-1', faction: 'PROPHETS' },
          { playerId: 'p-2', faction: 'ERASERS' },
        ],
        finalScores: [
          { playerId: 'p-1', objectiveMarks: 20 },
          { playerId: 'p-2', objectiveMarks: 20 },
          { playerId: 'p-3', objectiveMarks: 12 },
        ],
        revealBoundary: 'FACTIONS_AND_SCORES_PUBLIC',
      },
      ...overrides,
    },
    {
      players: [
        { playerId: 'p-1', playerName: 'Nora', objectiveMarks: 20, isConnected: true, faction: 'PROPHETS' },
        { playerId: 'p-2', playerName: 'Eli', objectiveMarks: 20, isConnected: true, faction: 'ERASERS' },
        { playerId: 'p-3', playerName: 'You', objectiveMarks: 12, isConnected: true, faction: 'WEAVERS' },
      ],
    },
  )
}

const scores: ScoresResponse = {
  gameId: 'game-1',
  eraNumber: 3,
  scores: [
    { playerId: 'p-1', playerName: 'Nora', objectiveMarks: 20, faction: 'PROPHETS' },
    { playerId: 'p-2', playerName: 'Eli', objectiveMarks: 20, faction: 'ERASERS' },
    { playerId: 'p-3', playerName: 'You', objectiveMarks: 12, faction: 'WEAVERS' },
  ],
}

describe('selectResultsView', () => {
  it('shows every authoritative simultaneous winner with cause and final scores', () => {
    const view = selectResultsView(terminalState(), scores)

    expect(view.kind).toBe('complete')
    if (view.kind !== 'complete') {
      return
    }
    expect(view.endReason).toBe('WIN_CONDITION_MET')
    expect(view.winners.map((winner) => winner.playerId)).toEqual(['p-1', 'p-2'])
    expect(view.winners.map((winner) => winner.winType)).toEqual([null, null])
    expect(view.scores.find((entry) => entry.playerId === 'p-3')?.winType).toBeNull()
    expect(view.scores).toHaveLength(3)
    expect(view.scores.find((entry) => entry.playerId === 'p-1')?.objectiveMarks).toBe(20)
  })

  it('uses the published special winner set instead of faction guesses', () => {
    const collapsed = terminalState({
      result: {
        endReason: 'TIMELINE_COLLAPSED',
        winners: [{ playerId: 'p-3', faction: 'ACTIVISTS' }],
        finalScores: [
          { playerId: 'p-1', objectiveMarks: 18 },
          { playerId: 'p-3', objectiveMarks: 6 },
        ],
        revealBoundary: 'FACTIONS_AND_SCORES_PUBLIC',
      },
    })
    const view = selectResultsView(collapsed, scores)

    expect(view.kind).toBe('complete')
    if (view.kind !== 'complete') {
      return
    }
    expect(view.endReason).toBe('TIMELINE_COLLAPSED')
    // The highest score does not win: the published special set wins.
    expect(view.winners.map((winner) => winner.playerId)).toEqual(['p-3'])
  })

  it('shows that every player left, keeping their final scores', () => {
    const abandoned = terminalState({
      result: {
        endReason: 'ALL_PLAYERS_ABANDONED',
        winners: [],
        finalScores: [{ playerId: 'p-3', objectiveMarks: 12 }],
        revealBoundary: 'FACTIONS_AND_SCORES_PUBLIC',
      },
    })
    const view = selectResultsView(abandoned, null)

    expect(view).toMatchObject({ kind: 'complete', endReason: 'ALL_PLAYERS_ABANDONED', winners: [] })
    if (view.kind === 'complete') {
      expect(view.scores.find((entry) => entry.playerId === 'p-3')?.objectiveMarks).toBe(12)
    }
  })

  it('shows an abnormal ending without winners', () => {
    const abnormal = terminalState({
      result: {
        endReason: 'DECK_EXHAUSTED',
        winners: [],
        finalScores: [{ playerId: 'p-3', objectiveMarks: 12 }],
        revealBoundary: 'FACTIONS_AND_SCORES_PUBLIC',
      },
    })
    const view = selectResultsView(abnormal, null)

    expect(view.kind).toBe('complete')
    if (view.kind !== 'complete') {
      return
    }
    expect(view.endReason).toBe('DECK_EXHAUSTED')
    expect(view.winners).toEqual([])
  })

  it('waits with readiness while the terminal result is not yet complete', () => {
    const pending = terminalState({ result: undefined })
    const view = selectResultsView(pending, null)

    expect(view).toMatchObject({ kind: 'waiting', gameId: 'game-1' })
  })

  it('withholds factions and opponent reasons before the recorded reveal boundary', () => {
    const unrevealed = terminalState({
      result: {
        endReason: 'WIN_CONDITION_MET',
        winners: [
          { playerId: 'p-1', faction: null },
          { playerId: 'p-2', faction: null },
        ],
        finalScores: [
          { playerId: 'p-1', objectiveMarks: 20 },
          { playerId: 'p-2', objectiveMarks: 20 },
        ],
        // The contract publishes only the public boundary today; any other one must withhold.
        revealBoundary: 'WITHHELD' as never,
      },
    })
    const view = selectResultsView(unrevealed, null)

    expect(view.kind).toBe('complete')
    if (view.kind !== 'complete') {
      return
    }
    expect(view.isRevealed).toBe(false)
    expect(view.winners.every((winner) => winner.faction === null)).toBe(true)
    expect(view).not.toHaveProperty('explanations')
  })

  it('stays in the active state while the game has not ended', () => {
    const active = terminalState({ phase: 'ACTION_ROUND_2', result: undefined })
    expect(selectResultsView(active, null)).toMatchObject({ kind: 'active' })
    expect(selectResultsView(null, null)).toMatchObject({ kind: 'active' })
  })
})
