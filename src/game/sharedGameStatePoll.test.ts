import { act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useActionSubmission } from '../action/useActionSubmission'
import { toBoardView } from '../board/boardView'
import type { GameStateView } from '../api/projection'
import { gameStatePayload } from '../test/gameStatePayload'
import { renderHookWithQueries } from '../test/renderWithQueries'
import { uuid } from '../test/uuid'
import { useGameState } from './useGameState'

const GAME = uuid('game-1')

function gameStateResponse(overrides: Partial<GameStateView> = {}): Response {
  const body = gameStatePayload({
    gameId: GAME,
    eraNumber: 1,
    phase: 'ACTION_ROUND_1',
    roundNumber: 1,
    myObjectiveMarks: 0,
    mySpecialActions: [],
    myRoundPlan: { cardAvailable: true, specialAvailable: true },
    mySubmissions: [],
    ...overrides,
  })
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
    // Lets a fetch due at the end of the window settle, including the query
    // cache's batched notification (a 0ms timer fake timers run 1ms later).
    for (let turn = 0; turn < 3; turn += 1) {
      await vi.advanceTimersByTimeAsync(1)
    }
  })
}

const BASE_OPTIONS = { apiBaseUrl: 'https://api.example.test', pollIntervalMs: 1000, maxPollIntervalMs: 8000 }

/**
 * Exercises the shared subscription the way App.tsx wires it: one
 * `useGameState` call feeding multiple feature hooks, verifying the
 * consolidation this change makes structurally guaranteed rather than
 * merely coincidental.
 */
function useSharedConsumers(perspectiveKey: string, fetchFn: ReturnType<typeof vi.fn>) {
  const gameState = useGameState({ ...BASE_OPTIONS, fetchFn: fetchFn as never, gameId: GAME, perspectiveKey })
  const board = gameState.state ? toBoardView(gameState.state, uuid('p-1')) : null
  const action = useActionSubmission({ apiBaseUrl: BASE_OPTIONS.apiBaseUrl, fetchFn: fetchFn as never, gameState, ownPlayerId: uuid('p-1') })
  return { gameState, board, action }
}

describe('shared game-state poll across multiple consumers', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('issues exactly one HTTP request per poll interval regardless of consumer count', async () => {
    const fetchFn = vi.fn().mockImplementation(async () => gameStateResponse({ revision: 1 }))
    renderHookWithQueries(() => useSharedConsumers('alice', fetchFn))
    await flush()
    expect(fetchFn).toHaveBeenCalledTimes(1)

    await flush(1000)
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('derives every consumer’s view from the same revision within the same render', async () => {
    const fetchFn = vi.fn().mockImplementation(async () => gameStateResponse({ revision: 7, phase: 'ACTION_ROUND_1' }))
    const { result } = renderHookWithQueries(() => useSharedConsumers('alice', fetchFn))
    await flush()

    expect(result.current.gameState.state?.revision).toBe(7)
    expect(result.current.action.view.kind).toBe('open')
    if (result.current.action.view.kind === 'open') {
      expect(result.current.action.view.eraNumber).toBe(1)
    }
    expect(result.current.board?.header.eraNumber).toBe(1)
  })

  it('reflects a stalled poll identically across every consumer', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(gameStateResponse({ revision: 1 }))
      .mockRejectedValueOnce(new TypeError('network down'))
    const { result } = renderHookWithQueries(() => useSharedConsumers('alice', fetchFn))
    await flush()
    const loadedBoard = result.current.board
    expect(loadedBoard).not.toBeNull()

    await flush(1000)
    expect(result.current.gameState.status.kind).toBe('stalled')
    expect(result.current.board).toEqual(loadedBoard)
  })

  it('resets every consumer atomically on a perspective switch', async () => {
    const fetchFn = vi.fn().mockImplementation(async () => gameStateResponse({ revision: 1, myFaction: 'ACTIVISTS' }))
    const { result, rerender } = renderHookWithQueries(
      ({ perspectiveKey }: { perspectiveKey: string }) => useSharedConsumers(perspectiveKey, fetchFn),
      { initialProps: { perspectiveKey: 'alice' } },
    )
    await flush()
    expect(result.current.board?.faction.faction).toBe('ACTIVISTS')

    rerender({ perspectiveKey: 'bob' })

    // Both consumers must already reflect the reset in this same render, before bob's poll resolves.
    expect(result.current.gameState.state).toBeNull()
    expect(result.current.board).toBeNull()
    expect(result.current.action.view.kind).toBe('unavailable')
  })
})
