import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { GameHistoryResponse, GameStateView } from '../api/projection'
import { toBoardView } from '../board/boardView'
import { baseGameState } from '../game/gameStateFixtures'
import { selectResultsView } from '../results/resultsView'
import { AppShell } from './AppShell'
import { ResultsPanel } from './ResultsPanel'

const players = [
  { playerId: 'ana', playerName: 'Ana', objectiveMarks: 0, isConnected: true },
  { playerId: 'bo', playerName: 'Bo', objectiveMarks: 0, isConnected: true },
  { playerId: 'cy', playerName: 'Cy', objectiveMarks: 0, isConnected: true },
  { playerId: 'dee', playerName: 'Dee', objectiveMarks: 0, isConnected: true },
]

function board(overrides: Partial<GameStateView>, history?: GameHistoryResponse) {
  const view = toBoardView(baseGameState({ players, ...overrides }), 'ana')
  return <AppShell view={view} status={{ kind: 'ready' }} onRetry={() => undefined} eraHistory={history} />
}

describe('era scoring on the board', () => {
  it('renders objective marks, remaining catch-up possibilities and the banked history', () => {
    const objectiveMarkRules = { maxEras: 5, maxMarksPerEra: 1 }
    const marks = [3, 2, 1, 0]
    const objectivePlayers = players.map((player, index) => ({ ...player, objectiveMarks: marks[index] }))
    const history: GameHistoryResponse = { gameId: 'game-1', eras: [{
      eraNumber: 4, outcomes: [], paradoxesCascaded: 0, myHand: [],
      objectiveMarks: [{ playerId: 'ana', delta: 1, total: 3 }],
    }] }
    const { rerender } = render(board({ objectiveMarkRules, players: objectivePlayers, myObjectiveMarks: 3, eraNumber: 5 }, history))
    const standings = within(screen.getByRole('region', { name: 'Objective marks' }))
    expect(standings.getByText(/1 eras remaining/)).toBeVisible()
    expect(standings.getByText('Ana · 3 marks · Leading')).toBeVisible()
    expect(standings.getByText('Bo · 2 marks · Can tie')).toBeVisible()
    expect(standings.getByText('Cy · 1 marks · Cannot catch the current lead')).toBeVisible()
    fireEvent.click(standings.getByText('Mark history'))
    expect(standings.getByText('Ana · +1 · 3 total')).toBeVisible()
    expect(screen.getByText('Your marks')).toBeVisible()
    expect(screen.queryByText(/match points/)).toBeNull()
    rerender(board({ objectiveMarkRules, players: objectivePlayers, eraNumber: 4, phase: 'ACTION_ROUND_1' }))
    expect(standings.getByText('Bo · 2 marks · Can overtake')).toBeVisible()
    rerender(board({ objectiveMarkRules, players: objectivePlayers, eraNumber: 5, phase: 'ERA_END' }))
    expect(standings.getByText(/0 eras remaining/)).toBeVisible()
    expect(standings.queryByText(/Can overtake/)).toBeNull()
  })

  it('shows only objective marks in the final shared-winner results', () => {
    const objectivePlayers = players.map((player, index) => ({ ...player, objectiveMarks: index < 2 ? 3 : 1 }))
    const state = baseGameState({ objectiveMarkRules: { maxEras: 5, maxMarksPerEra: 1 }, players: objectivePlayers, phase: 'GAME_ENDED', result: {
      endReason: 'TIMELINE_STABILIZED', revealBoundary: 'FACTIONS_AND_SCORES_PUBLIC',
      winners: [{ playerId: 'ana' }, { playerId: 'bo' }],
      finalScores: objectivePlayers.map(({ playerId, objectiveMarks }) => ({ playerId, objectiveMarks })),
    } })
    render(<ResultsPanel view={selectResultsView(state, null)} ownPlayerId="ana" error={null} isRefreshing={false} onRefresh={() => undefined} />)
    expect(screen.getByRole('heading', { name: 'Shared winners' })).toBeVisible()
    const winners = screen.getByRole('list', { name: 'Winners' })
    expect(winners).toHaveTextContent('Ana (you) · faction withheld · 3 marks')
    expect(winners).toHaveTextContent('Bo · faction withheld · 3 marks')
    expect(screen.getByRole('list', { name: 'Final scores' })).toHaveTextContent('1 marks')
    expect(screen.queryByText('Score explanations')).toBeNull()
  })

  it('shows the sole published winner at four marks to two', () => {
    const state = baseGameState({ players: players.slice(0, 2), phase: 'GAME_ENDED', result: {
      endReason: 'TIMELINE_STABILIZED', revealBoundary: 'FACTIONS_AND_SCORES_PUBLIC',
      winners: [{ playerId: 'ana' }],
      finalScores: [{ playerId: 'ana', objectiveMarks: 4 }, { playerId: 'bo', objectiveMarks: 2 }],
    } })
    expect(selectResultsView(state, null)).toMatchObject({
      kind: 'complete', winners: [{ playerId: 'ana', objectiveMarks: 4 }],
    })
  })

  it('recovers confirmed links from history and binding from the active event when a preview has expired', () => {
    const target = { eventId: 'active', outcomeId: 'bound' }
    const link = { eventId: 'previous', outcomeId: 'winner', eraNumber: 1 }
    const state = baseGameState({ objectiveMarkRules: { maxEras: 5, maxMarksPerEra: 1 },
      activeEvents: [{ eventId: 'active', title: 'Revealed', carryOverState: 'FRESH', outcomes: [{ outcomeId: 'bound', description: 'Bound branch', initialProbability: 50 }] }],
      myForesightReservation: { gameId: 'game-1', eraNumber: 2, playerId: 'ana', reservedEra: 2, catalogEventId: 'catalog-identity', outcomeIndex: 1, status: 'ACTIVATED', boundEventId: target.eventId, boundOutcomeId: target.outcomeId },
      weaverConnection: { gameId: 'game-1', eraNumber: 2, playerId: 'bo', activeLinks: [link], confirmedHistory: [link], successorThemes: ['CONFLICT', 'KNOWLEDGE'], openingMatchingEventIds: [] },
    })
    const history: GameHistoryResponse = { gameId: 'game-1', eras: [{ eraNumber: 1, outcomes: [{ eventId: 'previous', title: 'Previous event', winningOutcomeId: 'winner', winningOutcomeDescription: 'Confirmed branch' }], paradoxesCascaded: 0, myHand: [], objectiveMarks: [] }] }
    const retry = vi.fn()
    render(<AppShell view={toBoardView(state, 'ana')} status={{ kind: 'ready' }} onRetry={() => undefined} eraHistory={history} onRetryEraHistory={retry} />)
    const standings = within(screen.getByRole('region', { name: 'Objective marks' }))
    expect(standings.getAllByText('Era 1 · Previous event · Confirmed branch')).toHaveLength(2)
    expect(standings.getByText(/Catalog event catalog-identity · Outcome index 1 · ACTIVATED · Bound to Revealed · Bound branch/)).toBeVisible()
    fireEvent.click(standings.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('distinguishes opening weights, public connections and private forecast facts', () => {
    const objectiveMarkRules = { maxEras: 5, maxMarksPerEra: 1 }
    const target = { eventId: 'event', outcomeId: 'a' }
    const link = { ...target, eraNumber: 1 }
    render(board({ objectiveMarkRules, myFaction: 'PROPHETS', activeEvents: [{
      eventId: 'event', title: 'Reactor', carryOverState: 'CASCADED', theme: 'POLITICS', successorThemes: ['CONFLICT', 'KNOWLEDGE'],
      outcomes: [
        { outcomeId: 'a', description: 'Success', initialProbability: 50, openingWeight: 65, openingEligible: true },
        { outcomeId: 'b', description: 'Erased', initialProbability: 30, openingWeight: 0, openingEligible: false },
      ],
    }], declarations: [{ playerId: 'bo', mode: 'RALLY', eraNumber: 2, targetEventId: 'event', targetOutcomeId: 'a', openingWeight: 65, qualifyingWeight: 72 }],
      myForesightPreview: { nextEraNumber: 3, revealedEvents: [{ catalogEventId: 'future', title: 'Future reactor', outcomes: [{ catalogOutcomeId: 'out', description: 'Preview branch', initialProbability: 40 }] }] },
      myForesightReservation: { gameId: 'game-1', eraNumber: 2, playerId: 'ana', reservedEra: 3, catalogEventId: 'future', outcomeIndex: 0, status: 'RESERVED' },
      myWriting: target,
      myObjectiveEvaluations: [{ eraNumber: 1, playerId: 'ana', eventId: 'event', qualified: false, reason: 'NO_CONTRIBUTION' }],
      weaverConnection: { gameId: 'game-1', eraNumber: 2, playerId: 'bo', activeLinks: [link], confirmedHistory: [link], pendingLink: target, successorThemes: ['CONFLICT', 'KNOWLEDGE'], openingMatchingEventIds: ['event', 'removed'] },
    }))
    expect(screen.getByText('Printed 50%')).toBeVisible()
    expect(screen.getByText('Opening 65% · Eligible · Opening rank 1')).toBeVisible()
    expect(screen.getByText('Opening 0% · Ineligible')).toBeVisible()
    expect(screen.getAllByText('Opening 65% · Qualifying 72%')).toHaveLength(2)
    expect(screen.getByText('POLITICS · Successors CONFLICT, KNOWLEDGE')).toBeVisible()
    const standings = within(screen.getByRole('region', { name: 'Objective marks' }))
    expect(standings.getByText('Private reservation · Era 3 · Future reactor · Preview branch · RESERVED')).toBeVisible()
    expect(standings.getByText('Private active writing · Reactor · Success')).toBeVisible()
    expect(standings.getByText('Your era 1 result · no contribution')).toBeVisible()
    fireEvent.click(standings.getByText('Private preview · Era 3'))
    expect(standings.getByText('Preview branch · Printed 40%')).toBeVisible()
    expect(standings.getByText('Opening matches · Reactor, Event removed')).toBeVisible()
    expect(standings.getByText('Pending · Reactor · Success')).toBeVisible()
    expect(standings.getByText(/A restart after denial/)).toBeVisible()
    expect(standings.getAllByText('Era 1 · Reactor · Success')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Cards & factions' }))
    expect(screen.getByText(/Keep the number shown in your offer/)).toBeVisible()
    expect(screen.getByText(/Rewrite an eligible opening underdog/)).toBeVisible()
  })
})
