import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ApiProblemError } from '../api/client'
import {
  actionErrorMessage,
  submitAction,
  submitRoundPlan,
  type SubmitRoundPlanRequest,
  type ActionCoordinates,
  type AuthenticatedFetchFn,
  type SpecialAction,
  type SubmitActionRequest,
} from '../api/action'
import { hasAcceptedSubmission } from '../game/reconciliation'
import type { GameStateSession } from '../game/useGameState'
import { actionSelectionFor } from './actionTargeting'
import { selectActionRoundView, type ActionRoundView } from './actionView'

export type ActionDraft =
  | { readonly kind: 'none' }
  | { readonly kind: 'card'; readonly cardInstanceId: string; readonly coordinates: ActionCoordinates }
  | { readonly kind: 'special'; readonly specialAction: SpecialAction; readonly coordinates: ActionCoordinates }
  | { readonly kind: 'pass' }

interface DraftPair {
  readonly active: ActionDraft
  readonly other: ActionDraft
}

const EMPTY_DRAFT: ActionDraft = { kind: 'none' }
const EMPTY_DRAFTS: DraftPair = { active: EMPTY_DRAFT, other: EMPTY_DRAFT }

function available(view: ActionRoundView, draft: ActionDraft): boolean {
  return draft.kind === 'none' || (view.kind === 'open' && actionSelectionFor(view, draft).choice !== null)
}

function reconcileDrafts(view: ActionRoundView, drafts: DraftPair, newRound: boolean): DraftPair {
  if (newRound || (view.kind === 'open' && view.hasSubmitted)) {
    return drafts.active.kind === 'none' && drafts.other.kind === 'none' ? drafts : EMPTY_DRAFTS
  }
  const other = available(view, drafts.other) ? drafts.other : EMPTY_DRAFT
  if (!available(view, drafts.active)) return { active: other, other: EMPTY_DRAFT }
  if (other !== drafts.other) return { ...drafts, other }
  return drafts
}

function sameChoice(left: ActionDraft, right: ActionDraft): boolean {
  if (left.kind === 'card' && right.kind === 'card') return left.cardInstanceId === right.cardInstanceId
  if (left.kind === 'special' && right.kind === 'special') return left.specialAction === right.specialAction
  return false
}

function chooseDrafts(drafts: DraftPair, next: ActionDraft, twoSlot: boolean): DraftPair {
  if (!twoSlot || next.kind === 'pass') return { active: next, other: EMPTY_DRAFT }
  if (drafts.active.kind === next.kind) return { ...drafts, active: next }
  const active = sameChoice(drafts.other, next) ? drafts.other : next
  const other = drafts.active.kind === 'card' || drafts.active.kind === 'special' ? drafts.active : EMPTY_DRAFT
  return { active, other }
}

function planSlots(drafts: DraftPair): Omit<SubmitRoundPlanRequest, 'planId'> {
  const card = [drafts.active, drafts.other].find((draft) => draft.kind === 'card')
  const special = [drafts.active, drafts.other].find((draft) => draft.kind === 'special')
  const { targetPlayerIds: _legacyTargets, targetEventIds, sourceEventId: _sourceEvent, ...cardCoordinates } = card?.coordinates ?? {}
  return {
    card: card ? { cardInstanceId: card.cardInstanceId, ...cardCoordinates, targetEventIds: targetEventIds ?? undefined } : undefined,
    special: special ? { specialAction: special.specialAction, ...special.coordinates } : undefined,
  }
}

export type SubmitPhase = { readonly kind: 'idle' } | { readonly kind: 'submitting' } | { readonly kind: 'awaiting-projection' }

/** A rejected or failed submission, kept until dismissed or the player makes a new choice. */
export interface SubmissionRejection {
  readonly message: string
  readonly code: string | null
}

interface RoundSubmission {
  readonly gameId: string
  readonly eraNumber: number
  readonly roundNumber: number
  readonly request: SubmitActionRequest | SubmitRoundPlanRequest
}

function isPlan(request: RoundSubmission['request']): request is SubmitRoundPlanRequest {
  return 'planId' in request && typeof request.planId === 'string'
}

function submissionAccepted(state: GameStateSession['state'], submission: RoundSubmission): boolean {
  if (!state) return false
  if (isPlan(submission.request)) return state.myRoundPlan?.planId === submission.request.planId
  return hasAcceptedSubmission(state, { eraNumber: submission.eraNumber, window: 'ACTION', roundNumber: submission.roundNumber })
}

function actorReady(state: GameStateSession['state'], submission: RoundSubmission, playerId: string | null): boolean {
  return Boolean(isPlan(submission.request) && playerId && state?.gameId === submission.gameId && state.eraNumber === submission.eraNumber
    && state.roundNumber === submission.roundNumber && state.readyPlayerIds?.includes(playerId))
}

function roundKeyFor({ gameId, eraNumber, roundNumber }: Pick<RoundSubmission, 'gameId' | 'eraNumber' | 'roundNumber'>): string {
  return `${gameId}:${eraNumber}:${roundNumber}`
}

function activeRoundKey(state: GameStateSession['state'], ownPlayerId: string | null): string | null {
  const view = selectActionRoundView(state, ownPlayerId)
  return view.kind === 'open' ? roundKeyFor(view) : null
}

function requestFor(draft: Exclude<ActionDraft, { kind: 'none' }>): SubmitActionRequest {
  switch (draft.kind) {
    case 'card':
      return { ...draft.coordinates, actionType: 'CARD', cardInstanceId: draft.cardInstanceId }
    case 'special':
      return { ...draft.coordinates, actionType: 'SPECIAL', specialAction: draft.specialAction }
    case 'pass':
      return { actionType: 'PASS' }
  }
}

export interface UseActionSubmissionOptions {
  readonly apiBaseUrl: string
  readonly fetchFn: AuthenticatedFetchFn
  readonly gameState: GameStateSession
  readonly ownPlayerId: string | null
}

export interface ActionSubmissionSession {
  readonly view: ActionRoundView
  readonly draft: ActionDraft
  readonly otherDraft?: ActionDraft
  readonly focusOther?: () => void
  readonly submitPhase: SubmitPhase
  readonly rejection: SubmissionRejection | null
  readonly selectCard: (cardInstanceId: string, coordinates?: ActionCoordinates) => void
  readonly selectSpecial: (specialAction: SpecialAction, coordinates?: ActionCoordinates) => void
  readonly choosePass: () => void
  /** Replaces the selected card's or special's targets; ignored without one. */
  readonly retarget: (coordinates: ActionCoordinates) => void
  readonly clearDraft: () => void
  readonly confirm: () => Promise<void>
  readonly dismissRejection: () => void
}

/**
 * Owns one participant's action-round draft against the authoritative
 * contract: builds the precise card, special or pass request, submits it,
 * and, on any failure including a lost response, refreshes game state and
 * checks `hasAcceptedSubmission` before reporting. A server rejection is
 * always reported, even once the round has moved on; a failure without a
 * server answer is reported only when the refreshed state does not record the
 * decision. The draft is preserved on rejection and cleared only once
 * acceptance is confirmed or the round changes.
 */
export function useActionSubmission(options: UseActionSubmissionOptions): ActionSubmissionSession {
  const { apiBaseUrl, fetchFn, gameState, ownPlayerId } = options
  const [drafts, setDrafts] = useState<DraftPair>(EMPTY_DRAFTS)
  const { active: draft, other: otherDraft } = drafts
  const retryPlan = useRef<{ key: string; request: SubmitRoundPlanRequest } | null>(null)
  const [submitPhase, setSubmitPhase] = useState<SubmitPhase>({ kind: 'idle' })
  const [rejection, setRejection] = useState<SubmissionRejection | null>(null)

  const view = useMemo(() => selectActionRoundView(gameState.state, ownPlayerId), [gameState.state, ownPlayerId])

  // A new round/era (or a round already accepted, e.g. from another tab or a
  // reload) invalidates any in-progress draft for a round that no longer
  // applies. Adjusting state directly during render (rather than an effect)
  // keeps the reconciled value available on this same render, matching the
  // pattern already used for reconciling selection in AppShell.
  const roundKey = view.kind === 'open' ? `${view.gameId}:${view.eraNumber}:${view.roundNumber}` : null
  const activeRoundKeyRef = useRef(roundKey)
  useLayoutEffect(() => {
    activeRoundKeyRef.current = roundKey
  }, [roundKey])
  const [seenRoundKey, setSeenRoundKey] = useState<string | null>(null)
  const newRound = seenRoundKey !== roundKey
  const reconciledDrafts = reconcileDrafts(view, drafts, newRound)
  if (newRound) setSeenRoundKey(roundKey)
  if (reconciledDrafts !== drafts) setDrafts(reconciledDrafts)
  if ((newRound || reconciledDrafts !== drafts) && submitPhase.kind !== 'idle') setSubmitPhase({ kind: 'idle' })

  const choose = useCallback((next: ActionDraft) => {
    if (submitPhase.kind !== 'idle') return
    setDrafts((current) => chooseDrafts(current, next, view.kind === 'open' && view.twoSlot === true))
    setSubmitPhase({ kind: 'idle' })
    setRejection(null)
  }, [view, submitPhase.kind])

  const selectCard = useCallback(
    (cardInstanceId: string, coordinates: ActionCoordinates = {}) => choose({ kind: 'card', cardInstanceId, coordinates }),
    [choose],
  )

  const selectSpecial = useCallback(
    (specialAction: SpecialAction, coordinates: ActionCoordinates = {}) => choose({ kind: 'special', specialAction, coordinates }),
    [choose],
  )

  const choosePass = useCallback(() => choose({ kind: 'pass' }), [choose])

  const clearDraft = useCallback(() => {
    if (submitPhase.kind !== 'idle') return
    setDrafts((current) => ({ active: current.other, other: EMPTY_DRAFT }))
    setRejection(null)
  }, [submitPhase.kind])
  const focusOther = useCallback(() => {
    if (submitPhase.kind !== 'idle') return
    setDrafts((current) => ({ active: current.other, other: current.active }))
  }, [submitPhase.kind])

  const retarget = useCallback((coordinates: ActionCoordinates) => {
    if (submitPhase.kind !== 'idle') return
    setDrafts((previous) => {
      const active = previous.active
      return active.kind === 'card' || active.kind === 'special' ? { ...previous, active: { ...active, coordinates } } : previous
    })
    setRejection(null)
  }, [submitPhase.kind])

  const dismissRejection = useCallback(() => setRejection(null), [])

  const awaitingProjection = useCallback(() => {
    setSubmitPhase({ kind: 'awaiting-projection' })
    setDrafts(EMPTY_DRAFTS)
  }, [])

  const { mutateAsync: submit } = useMutation({
    mutationFn: async ({ gameId, eraNumber, roundNumber, request }: RoundSubmission) =>
      isPlan(request)
        ? submitRoundPlan(fetchFn, apiBaseUrl, gameId, eraNumber, roundNumber, request)
        : submitAction(fetchFn, apiBaseUrl, gameId, eraNumber, roundNumber, request),
    onSuccess: async (_result, submission) => {
      const submittedRoundKey = roundKeyFor(submission)
      if (activeRoundKeyRef.current !== submittedRoundKey) return
      const refreshed = await gameState.refresh()
      if (activeRoundKeyRef.current !== submittedRoundKey) return
      if (submissionAccepted(refreshed, submission)) {
        setDrafts(EMPTY_DRAFTS)
        setSubmitPhase({ kind: 'idle' })
      } else {
        awaitingProjection()
      }
    },
    onError: async (error, submission) => {
      const reconciled = await gameState.refresh()
      const accepted = submissionAccepted(reconciled, submission)
      const ready = actorReady(reconciled, submission, ownPlayerId)
      const isServerAnswer = error instanceof ApiProblemError
      const submittedRoundKey = roundKeyFor(submission)
      // Refresh can advance the projection before React commits the corresponding render.
      const roundStillActive = activeRoundKeyRef.current === submittedRoundKey
        && (reconciled === null || activeRoundKey(reconciled, ownPlayerId) === submittedRoundKey)
      if (isServerAnswer || (roundStillActive && !accepted && !ready)) {
        const slot = isServerAnswer ? error.slot : null
        const slotName = slot === 'CARD' ? 'Card' : 'Faction'
        const label = slot ? `${slotName} slot: ` : ''
        setRejection({ message: label + actionErrorMessage(error), code: isServerAnswer ? error.code : null })
      }
      if (!roundStillActive) return
      if (accepted || ready) {
        awaitingProjection()
      } else {
        setSubmitPhase({ kind: 'idle' })
      }
    },
  })

  const confirm = useCallback(async (): Promise<void> => {
    if (
      view.kind !== 'open' ||
      view.hasSubmitted ||
      draft.kind === 'none' ||
      submitPhase.kind !== 'idle' ||
      !actionSelectionFor(view, draft).isComplete
    ) {
      return
    }
    const { gameId, eraNumber, roundNumber } = view
    let request: RoundSubmission['request'] = requestFor(draft)
    if (view.twoSlot) {
      if (otherDraft.kind !== 'none' && !actionSelectionFor(view, otherDraft).isComplete) return
      const slots = planSlots(drafts)
      if (view.objectiveMode && slots.special?.specialAction === 'ANNIHILATE' && view.hand.some(card => card.cardInstanceId === slots.card?.cardInstanceId && card.cardType === 'STALL')) {
        setRejection({ message: 'Faction slot: Annihilate cannot be combined with Stall.', code: null })
        return
      }
      const key = JSON.stringify([gameId, eraNumber, roundNumber, slots])
      if (retryPlan.current?.key !== key) retryPlan.current = { key, request: { planId: crypto.randomUUID(), ...slots } }
      request = retryPlan.current.request
    }
    setSubmitPhase({ kind: 'submitting' })
    setRejection(null)
    await submit({ gameId, eraNumber, roundNumber, request }).catch(() => undefined)
  }, [view, draft, otherDraft, drafts, submitPhase.kind, submit])

  return useMemo(
    () => ({ view, draft, otherDraft, focusOther, submitPhase, rejection, selectCard, selectSpecial, choosePass, retarget, clearDraft, confirm, dismissRejection }),
    [view, draft, otherDraft, focusOther, submitPhase, rejection, selectCard, selectSpecial, choosePass, retarget, clearDraft, confirm, dismissRejection],
  )
}
