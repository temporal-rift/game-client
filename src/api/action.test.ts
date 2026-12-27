import { describe, expect, it, vi } from 'vitest'
import { ApiProblemError } from './client'
import {
  actionErrorMessage,
  submitRoundPlan,
  submitDeclaration,
  submitHandSelection,
  submitParadoxResolution,
} from './action'
import { uuid } from '../test/uuid'

const apiBaseUrl = 'https://api.example.test'
const gameId = uuid('game-1')
const playerId = uuid('p1')
const card = uuid('card-1')
const eventId = uuid('evt-1')
const outcomeId = uuid('out-1')

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function problemResponse(status: number, code: string, detail: string): Response {
  return new Response(JSON.stringify({ code, detail }), { status, headers: { 'Content-Type': 'application/problem+json' } })
}

function bodyOf(fetchFn: ReturnType<typeof vi.fn>): unknown {
  const [, init] = fetchFn.mock.calls[0] as [string, RequestInit]
  return JSON.parse(init.body as string)
}

describe('submitHandSelection', () => {
  const kept = ['card-1', 'card-2', 'card-3', 'card-4', 'card-5'].map(uuid)

  it.each([4, 5, 6])('posts exactly %i private card identities to the hand-selection endpoint', async (count) => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ gameId, eraNumber: 2, playerId, status: 'SELECTED' }, 202))

    const ids = [...kept, uuid('card-6')].slice(0, count)
    await submitHandSelection(fetchFn, apiBaseUrl, gameId, 2, ids, count)

    const [url] = fetchFn.mock.calls[0] as [string]
    expect(url).toBe(`https://api.example.test/api/v1/games/${gameId}/eras/2/hand-selection`)
    expect(bodyOf(fetchFn)).toEqual({ keptCardInstanceIds: ids })
  })

  it('does not submit an incomplete or duplicate selection', async () => {
    const fetchFn = vi.fn()
    await expect(submitHandSelection(fetchFn, apiBaseUrl, gameId, 2, [kept[0], ...kept.slice(0, 4)], 5)).rejects.toThrow(/different cards/i)
    await expect(submitHandSelection(fetchFn, apiBaseUrl, gameId, 2, kept.slice(0, 4), 5)).rejects.toThrow(/different cards/i)
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

describe('submitRoundPlan', () => {
  const planId = uuid('plan')
  const cardSlot = { cardInstanceId: card, targetEventId: eventId, targetOutcomeId: outcomeId }
  const special = { specialAction: 'OBSCURE' } as const

  it.each([{ card: cardSlot }, { special }, { card: cardSlot, special }, {}])('locks a plan with %j', async (slots) => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ planId, status: 'LOCKED' }, 202))
    const plan = { planId, ...slots }
    await submitRoundPlan(fetchFn, apiBaseUrl, gameId, 2, 1, plan)
    expect(bodyOf(fetchFn)).toEqual(plan)
  })

  it('preserves the server rejection code', async () => {
    const fetchFn = vi.fn().mockResolvedValue(problemResponse(422, '422-03', 'Invalid card target'))
    await expect(submitRoundPlan(fetchFn, apiBaseUrl, gameId, 2, 1, { planId })).rejects.toMatchObject({ code: '422-03' })
  })

  it('refuses a receipt for a different plan', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ planId: uuid('other'), status: 'LOCKED' }, 202))
    await expect(submitRoundPlan(fetchFn, apiBaseUrl, gameId, 2, 1, { planId })).rejects.toThrow(/different round plan/)
  })
})

describe('paradox resolution', () => {
  it('posts a phase-scoped card choice without an ordinary action payload', async () => {
    const offer = uuid('offer-1')
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ gameId, eraNumber: 2, playerId, status: 'SUBMITTED' }, 202))

    await submitParadoxResolution(fetchFn, apiBaseUrl, gameId, 2, { kind: 'card', cardInstanceId: offer, targetEventId: eventId, targetOutcomeId: outcomeId })

    const [url] = fetchFn.mock.calls[0] as [string]
    expect(url).toBe(`https://api.example.test/api/v1/games/${gameId}/eras/2/paradox-resolution/actions`)
    expect(bodyOf(fetchFn)).toEqual({ actionType: 'CARD', cardInstanceId: offer, targetEventId: eventId, targetOutcomeId: outcomeId })
  })

  it('posts an explicit pass with no card or target', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ gameId, eraNumber: 2, playerId, status: 'SUBMITTED' }, 202))

    await submitParadoxResolution(fetchFn, apiBaseUrl, gameId, 2, { kind: 'pass' })

    expect(bodyOf(fetchFn)).toEqual({ actionType: 'PASS' })
  })
})

describe('submitDeclaration', () => {
  it('posts the declared mode and exact target to the declaration endpoint', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({ gameId, eraNumber: 2, playerId, specialAction: 'RALLY', targetEventId: eventId, targetOutcomeId: outcomeId, status: 'DECLARED' }, 202),
    )

    await submitDeclaration(fetchFn, apiBaseUrl, gameId, 2, { specialAction: 'RALLY', targetEventId: eventId, targetOutcomeId: outcomeId })

    const [url] = fetchFn.mock.calls[0] as [string]
    expect(url).toBe(`https://api.example.test/api/v1/games/${gameId}/eras/2/declarations`)
    expect(bodyOf(fetchFn)).toEqual({ specialAction: 'RALLY', targetEventId: eventId, targetOutcomeId: outcomeId })
  })

  it('refuses a request the contract rejects before sending it', async () => {
    const fetchFn = vi.fn()
    await expect(
      submitDeclaration(fetchFn, apiBaseUrl, gameId, 2, { specialAction: 'RALLY', targetEventId: 'not-a-uuid', targetOutcomeId: outcomeId }),
    ).rejects.toThrow(/does not match the game server's contract/i)
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

describe('actionErrorMessage', () => {
  it.each([
    ['409-01', /already closed/i],
    ['409-02', /already submitted/i],
    ['409-08', /hand-selection window/i],
    ['409-09', /hand selection is already resolved/i],
    ['409-06', /phase already closed/i],
    ['409-07', /already submitted a paradox/i],
    ['409-05', /expose/i],
    ['409-10', /already used this era/i],
    ['409-03', /declaration window already closed/i],
    ['409-04', /already declared/i],
    ['422-01', /not in your hand/i],
    ['422-02', /jammed/i],
    ['422-03', /not legal/i],
    ['422-04', /faction is required/i],
    ['422-05', /does not own/i],
    ['422-06', /current game's era/i],
    ['422-10', /not eligible/i],
    ['422-08', /momentum is not eligible/i],
    ['422-11', /required number of different cards/i],
    ['422-09', /expose is not available/i],
    ['422-12', /card or special cannot be played in this round/i],
  ])('maps code %s to a player-safe message', (code, pattern) => {
    expect(actionErrorMessage(new ApiProblemError(422, code, 'raw detail'))).toMatch(pattern)
  })

  it('falls back to the server detail for an unknown code', () => {
    expect(actionErrorMessage(new ApiProblemError(422, '422-99', 'raw detail'))).toBe('raw detail')
  })

  it('names a missing round or target for an uncoded 404', () => {
    expect(actionErrorMessage(new ApiProblemError(404, null, 'raw detail'))).toMatch(/round or target player not found/i)
  })
})
