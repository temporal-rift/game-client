import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { GameHistoryResponse, GameStateView, MySubmission } from '../api/projection'
import { toBoardView } from '../board/boardView'
import { baseGameState } from '../game/gameStateFixtures'
import { selectResultsView } from '../results/resultsView'
import { AppShell } from './AppShell'
import { ResultsPanel } from './ResultsPanel'

const victory = { standingsFormat: 'ERA_PLACEMENT', normalVictory: false } as const
const half = { numerator: 1, denominator: 2 }
const mixed = { numerator: 27, denominator: 20 }
const two = { numerator: 2, denominator: 1 }
const players = [
  { playerId: 'ana', playerName: 'Ana', score: 14, matchPoints: half, isConnected: true },
  { playerId: 'bo', playerName: 'Bo', score: 8, matchPoints: mixed, isConnected: true },
  { playerId: 'cy', playerName: 'Cy', score: 7, matchPoints: two, isConnected: true },
  { playerId: 'dee', playerName: 'Dee', score: 6, matchPoints: mixed, isConnected: true },
]

function board(overrides: Partial<GameStateView>, history?: GameHistoryResponse) {
  const view = toBoardView(baseGameState({ players, ...overrides }), 'ana')
  return <AppShell view={view} status={{ kind: 'ready' }} onRetry={() => undefined} eraHistory={history} />
}

describe('era scoring on the board', () => {
  it('orders by exact match points, shares places and hides the threshold', () => {
    render(board({ victory }))
    const standings = within(screen.getByRole('region', { name: 'Player scores' }))
    const seats = standings.getAllByRole('listitem')
    expect(seats.map((seat) => within(seat).getByText(/match points/).textContent)).toEqual([
      '2 match points · Place 1',
      '1 7/20 match points · Place 2',
      '1 7/20 match points · Place 2',
      '½ match points · Place 4',
    ])
    expect(seats[3]).toHaveTextContent('14')
    expect(screen.getByText('Most match points after the final era wins. Ties share the win.')).toBeVisible()
    expect(screen.queryByText(/to win/)).toBeNull()
  })

  it('prefers the nested threshold and falls back to the flat threshold when applicable', () => {
    const { rerender } = render(board({ victory: { standingsFormat: 'TOTAL', normalVictory: true, winScoreThreshold: 25 } }))
    expect(screen.getByText('/ 25 to win')).toBeVisible()
    expect(screen.queryByText(/match points/)).toBeNull()
    rerender(board({ victory: { standingsFormat: 'TOTAL', normalVictory: true } }))
    expect(screen.getByText('/ 20 to win')).toBeVisible()
    rerender(board({ victory: { standingsFormat: 'TOTAL', normalVictory: false } }))
    expect(screen.queryByText(/to win/)).toBeNull()
    rerender(board({}))
    expect(screen.getByText('/ 20 to win')).toBeVisible()
  })

  it('shows only published era awards and only the caller’s blocked Annihilate', () => {
    const submission = {
      eraNumber: 2, window: 'ACTION', status: 'ACCEPTED', choice: 'SPECIAL', specialAction: 'ANNIHILATE',
    } satisfies MySubmission
    const pending = { outcomes: [], paradoxesCascaded: 0, myHand: [] }
    const history: GameHistoryResponse = { gameId: 'game-1', eras: [
      { ...pending, eraNumber: 1, standings: [{ playerId: 'ana', eraScore: 4, eraAward: half }] },
      { ...pending, eraNumber: 2 },
    ] }
    const { rerender } = render(board({ victory, mySubmissions: [
      { ...submission, roundNumber: 1 },
      { ...submission, roundNumber: 2, effect: 'BLOCKED_BY_CHAIN_PROTECTION' },
    ] }, history))
    const standings = within(screen.getByRole('region', { name: 'Era standings' }))
    fireEvent.click(standings.getByText('Era standings'))
    expect(standings.getByText('Ana · 4 era points · ½ match points awarded')).toBeVisible()
    expect(standings.queryByRole('heading', { name: 'Era 2' })).toBeNull()
    const notice = screen.getByRole('region', { name: 'Your action results' })
    expect(notice).toHaveTextContent('Round 2 · Your Annihilate · Blocked by a chain protection — nothing was erased')
    expect(notice).not.toHaveTextContent('Round 1')
    rerender(board({ victory }, history))
    expect(screen.queryByRole('region', { name: 'Your action results' })).toBeNull()
  })

  it('shows final match points, published winners and entitled score explanations', () => {
    const state = baseGameState({
      victory, players, phase: 'GAME_ENDED',
      result: {
        endReason: 'TIMELINE_STABILIZED', revealBoundary: 'FACTIONS_AND_SCORES_PUBLIC', winners: [{ playerId: 'cy' }],
        finalScores: players.map(({ playerId, score, matchPoints }) => ({ playerId, score, matchPoints })),
      },
    })
    const view = selectResultsView(state, null, { gameId: state.gameId, history: [{ eraNumber: 1, deltas: [
      { playerId: 'ana', pointsDelta: 0, reason: 'CORRUPTED_OPPONENT_CARD', suppressedBy: 'ANNIHILATED_OUTCOME' },
      { playerId: 'bo', pointsDelta: 0, suppressedBy: 'PRIVATE_REASON' },
      { playerId: 'bo', pointsDelta: 1, reason: 'SECRET_OUTCOME_VOIDED' },
      { playerId: 'bo', pointsDelta: 1, reason: 'FUTURE_REASON' },
    ] }] }, 'ana')
    render(<ResultsPanel view={view} ownPlayerId="ana" error={null} isRefreshing={false} onRefresh={() => undefined} />)
    expect(screen.getByRole('list', { name: 'Winners' })).toHaveTextContent('Cy · faction withheld · 7 points · 2 match points')
    expect(screen.getByRole('list', { name: 'Final scores' })).toHaveTextContent('Ana (you) · 14 points · ½ match points')
    const explanations = screen.getByRole('list', { name: 'Score explanations' })
    expect(explanations).toHaveTextContent('+0 points · Corrupt inversion · Counted once: your best Eraser result this era was Successful Annihilate')
    expect(explanations).toHaveTextContent('+1 points · Rewrite’s outcome was erased')
    expect(explanations).toHaveTextContent('FUTURE_REASON')
    expect(explanations).not.toHaveTextContent('PRIVATE_REASON')
  })
})
