import { act } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AuthenticatedFetchFn, GameStateView } from '../api/projection'
import { createGameStateSession } from '../game/gameStateTestSupport'
import { gameStatePayload, sevenCardDeal } from '../test/gameStatePayload'
import { renderHookWithQueries } from '../test/renderWithQueries'
import { uuid } from '../test/uuid'
import { useHandSelection } from './useHandSelection'

const GAME = uuid('game-1')
const ME = uuid('me')
const cardId = (slot: number) => uuid(`card-${slot}`)
const [CARD_1, CARD_2, CARD_3, CARD_4, CARD_5, CARD_6] = [1, 2, 3, 4, 5, 6].map(cardId)

function stateBody(overrides: Partial<GameStateView> = {}): GameStateView {
  return gameStatePayload({
    gameId: GAME,
    revision: 1,
    phase: 'HAND_SELECTION',
    mySubmissions: [],
    pendingHandSelection: {
      cards: sevenCardDeal((slot) => ({ cardInstanceId: cardId(slot), cardType: 'PUSH', grade: 'II', dealSlot: slot })),
      requiredSelectionCount: 5,
      expiresAt: '2026-10-01T12:00:00Z',
    },
    ...overrides,
  })
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('useHandSelection', () => {
  it.each([[5, 4], [9, 6]])('selects from %i cards and submits exactly %i including the last slot', async (size, keep) => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ gameId: GAME, eraNumber: 2, playerId: ME, status: 'SELECTED' }, 202))
    const cards = Array.from({ length: size }, (_, i) => ({
      cardInstanceId: cardId(i + 1), dealSlot: i + 1, cardType: 'PUSH' as const, grade: 'II' as const,
    }))
    const state = stateBody({ pendingHandSelection: { cards, requiredSelectionCount: keep, expiresAt: '2026-10-01T12:00:00Z' } })
    const gameState = createGameStateSession({ state })
    const { result } = renderHookWithQueries(() => useHandSelection({ apiBaseUrl: 'https://api.example.test', fetchFn, gameState }))
    const chosen = cards.slice(-keep).map(card => card.cardInstanceId)
    act(() => chosen.slice(1).forEach(result.current.toggleCard))
    await act(async () => { await result.current.confirm() })
    expect(fetchFn).not.toHaveBeenCalled()
    act(() => result.current.toggleCard(chosen[0]))
    act(() => result.current.toggleCard(cards[0].cardInstanceId))
    await act(async () => { await result.current.confirm() })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchFn.mock.calls[0][1].body).keptCardInstanceIds).toEqual([...chosen.slice(1), chosen[0]])
  })

  it('keeps five distinct offered cards and refreshes after acceptance', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ gameId: GAME, eraNumber: 2, playerId: ME, status: 'SELECTED' })) as unknown as AuthenticatedFetchFn
    const gameState = createGameStateSession({ state: stateBody() })
    const { result } = renderHookWithQueries(() => useHandSelection({ apiBaseUrl: 'https://api.example.test', fetchFn, gameState }))

    act(() => [CARD_1, CARD_2, CARD_3, CARD_4, CARD_5].forEach(result.current.toggleCard))
    expect(result.current.selectedCardInstanceIds).toEqual([CARD_1, CARD_2, CARD_3, CARD_4, CARD_5])
    act(() => result.current.toggleCard(CARD_6))
    expect(result.current.selectedCardInstanceIds).toHaveLength(5)

    await act(async () => { await result.current.confirm() })

    expect(JSON.parse((fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body)).toEqual({
      keptCardInstanceIds: [CARD_1, CARD_2, CARD_3, CARD_4, CARD_5],
    })
    expect(result.current.submitPhase).toEqual({ kind: 'submitted' })
    expect(gameState.refresh).toHaveBeenCalledTimes(1)
  })

  it('recovers an accepted keep after a lost response instead of allowing a second submission', async () => {
    const fetchFn = vi.fn(async () => { throw new TypeError('network down') }) as unknown as AuthenticatedFetchFn
    const gameState = createGameStateSession({
      state: stateBody(),
      refresh: async () => stateBody({ mySubmissions: [{ eraNumber: 2, window: 'HAND_SELECTION', status: 'ACCEPTED' }] }),
    })
    const { result } = renderHookWithQueries(() => useHandSelection({ apiBaseUrl: 'https://api.example.test', fetchFn, gameState }))
    act(() => [CARD_1, CARD_2, CARD_3, CARD_4, CARD_5].forEach(result.current.toggleCard))

    await act(async () => { await result.current.confirm() })

    expect(result.current.submitPhase).toEqual({ kind: 'submitted' })
    expect(result.current.selectedCardInstanceIds).toEqual([])
  })

  it('keeps the draft on a genuine authoritative rejection', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ code: '422-11', detail: 'bad cards' }, 422)) as unknown as AuthenticatedFetchFn
    const gameState = createGameStateSession({ state: stateBody(), refresh: async () => stateBody() })
    const { result } = renderHookWithQueries(() => useHandSelection({ apiBaseUrl: 'https://api.example.test', fetchFn, gameState }))
    act(() => [CARD_1, CARD_2, CARD_3, CARD_4, CARD_5].forEach(result.current.toggleCard))

    await act(async () => { await result.current.confirm() })

    expect(result.current.submitPhase).toMatchObject({ kind: 'rejected', code: '422-11' })
    expect(result.current.selectedCardInstanceIds).toHaveLength(5)
  })

  it('ignores a completion from an offer that a newer authoritative offer replaced', async () => {
    let resolveSubmission: (() => void) | undefined
    const fetchFn = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveSubmission = () => resolve(jsonResponse({ gameId: GAME, eraNumber: 2, playerId: ME, status: 'SELECTED' }))
        }),
    ) as unknown as AuthenticatedFetchFn
    const firstGameState = createGameStateSession({ state: stateBody() })
    const secondGameState = createGameStateSession({
      state: stateBody({
        pendingHandSelection: {
          cards: sevenCardDeal((slot) => ({ cardInstanceId: uuid(`replacement-${slot}`), cardType: 'SCAN', grade: 'I', dealSlot: slot })),
          requiredSelectionCount: 5,
          expiresAt: '2026-10-01T12:00:00Z',
        },
      }),
    })
    const { result, rerender } = renderHookWithQueries(
      ({ gameState }) => useHandSelection({ apiBaseUrl: 'https://api.example.test', fetchFn, gameState }),
      { initialProps: { gameState: firstGameState } },
    )
    act(() => [CARD_1, CARD_2, CARD_3, CARD_4, CARD_5].forEach(result.current.toggleCard))
    const confirmation = result.current.confirm()

    await act(async () => {
      rerender({ gameState: secondGameState })
    })
    resolveSubmission?.()
    await act(async () => {
      await confirmation
    })

    expect(result.current.submitPhase).toEqual({ kind: 'idle' })
    expect(firstGameState.refresh).not.toHaveBeenCalled()
  })
})
