/**
 * Builds the action-round display view from authoritative, contract-validated
 * game state: the caller's hand, owned specials with their availability, the
 * current era's active events, and opponents to target.
 */

import { isCardType, isFaction, isSpecialAction, type CardGrade, type CardType, type Faction, type SpecialAction } from '../api/action'
import type { ActiveEvent, GameStateView, PlayerInGame, SpecialActionAvailability, SpecialBudget } from '../api/projection'
import {
  cardDisplayName,
  cardEffectSummary,
  cardTargetListSize,
  cardTargetMode,
  FACTION_SPECIALS,
  isDeclarationOnlySpecial,
  SPECIAL_AVAILABILITY_PENDING_REASON,
  specialDisplayName,
  specialEffectSummary,
  specialTargetMode,
  specialUnavailableReasonLabel,
  type TargetMode,
} from './actionRules'

export interface HandCardOption {
  readonly cardInstanceId: string
  readonly cardType: CardType
  readonly grade: CardGrade
  readonly name: string
  readonly effectSummary: string
  readonly targetMode: TargetMode
  /** Entries a list target mode names at this card's grade; null for scalar target modes. */
  readonly targetListSize: number | null
  readonly isPlayableThisRound: boolean
}

export interface EventOutcomeOption {
  readonly openingWeight?: number
  readonly openingEligible?: boolean
  readonly outcomeId: string
  readonly description: string
}

export interface ActiveEventOption {
  readonly eventId: string
  readonly title: string
  readonly carryOverState: 'FRESH' | 'CASCADED' | 'STALLED'
  readonly outcomes: readonly EventOutcomeOption[]
}

export interface SpecialActionOption {
  readonly foresightModes?: NonNullable<SpecialActionAvailability['foresightModes']>
  readonly specialAction: SpecialAction
  readonly name: string
  readonly effectSummary: string
  readonly targetMode: TargetMode
  readonly available: boolean
  readonly unavailableReason: string | null
  readonly remainingUsesThisEra: number | null
  readonly remainingUsesThisGame: number | null
}

export interface OpponentOption {
  readonly playerId: string
  readonly playerName: string
  readonly isConnected: boolean
}

export type ActionRoundView =
  | { readonly kind: 'unavailable'; readonly reason: string }
  | {
      readonly kind: 'open'
      readonly gameId: string
      readonly eraNumber: number
      readonly roundNumber: number
      readonly plan?: NonNullable<GameStateView['myRoundPlan']>
      readonly preview?: Exclude<GameStateView['myForesightPreview'], undefined>
      readonly hasSubmitted: boolean
      readonly submittedCount: number | null
      readonly totalPlayers: number | null
      readonly deadline: string | null
      readonly hand: readonly HandCardOption[]
      readonly specials: readonly SpecialActionOption[]
      readonly activeEvents: readonly ActiveEventOption[]
      readonly opponents: readonly OpponentOption[]
    }

function handOptions(hand: GameStateView['myHand'], activeEventCount: number): readonly HandCardOption[] {
  return hand.flatMap(({ cardInstanceId, cardType, grade, isPlayableThisRound }) => {
    if (!isCardType(cardType)) {
      return []
    }
    const targetMode = cardTargetMode(cardType)
    const targetListSize = cardTargetListSize(cardType, grade, activeEventCount)
    if ((targetMode === 'EVENT_LIST' || targetMode === 'PLAYER_LIST') && targetListSize === null) {
      return []
    }
    return [
      {
        cardInstanceId,
        cardType,
        grade,
        name: cardDisplayName(cardType),
        effectSummary: cardEffectSummary(cardType),
        targetMode,
        targetListSize,
        isPlayableThisRound,
      },
    ]
  })
}

export function activeEventOptions(events: readonly ActiveEvent[]): readonly ActiveEventOption[] {
  return events.map(({ eventId, title, carryOverState, outcomes }) => ({
    eventId,
    title,
    carryOverState,
    outcomes: outcomes.map(({ outcomeId, description, openingWeight, openingEligible }) => ({ outcomeId, description, ...(openingWeight !== undefined && { openingWeight, openingEligible }) })),
  }))
}

function opponentOptions(players: readonly PlayerInGame[], ownPlayerId: string | null): readonly OpponentOption[] {
  return players.flatMap(({ playerId, playerName, isConnected }, seat) =>
    playerId === ownPlayerId
      ? []
      : // The contract allows a null playerName; an unnamed opponent must stay targetable.
        [{ playerId, playerName: playerName || `Player ${seat + 1}`, isConnected }],
  )
}

function unavailableReasonFor(
  available: boolean,
  serverAvailability: SpecialActionAvailability | undefined,
  roundNumber: number,
): string | null {
  if (available) {
    return null
  }
  const unavailableReason = serverAvailability?.unavailableReason
  if (unavailableReason) {
    return specialUnavailableReasonLabel(unavailableReason, roundNumber)
  }
  return SPECIAL_AVAILABILITY_PENDING_REASON
}

function specialOptionsFor(
  faction: Faction | null,
  mySpecialActions: readonly SpecialAction[],
  availability: readonly SpecialActionAvailability[],
  roundNumber: number,
  budgets: readonly SpecialBudget[],
): readonly SpecialActionOption[] {
  if (!faction) {
    return []
  }
  const owned = new Set(FACTION_SPECIALS[faction])
  const availabilityBySpecial = new Map(availability.map((entry) => [entry.specialAction, entry]))
  return mySpecialActions
    .filter((specialAction) => owned.has(specialAction) && !isDeclarationOnlySpecial(specialAction))
    .map((specialAction) => {
      const serverAvailability = availabilityBySpecial.get(specialAction)
      const available = serverAvailability?.isAvailableThisRound === true
      const budget = budgets.find((entry) => entry.specialAction === specialAction) ?? null
      return {
        specialAction,
        ...(serverAvailability?.foresightModes && { foresightModes: serverAvailability.foresightModes }),
        name: specialDisplayName(specialAction),
        effectSummary: specialEffectSummary(specialAction),
        targetMode: specialTargetMode(specialAction),
        available,
        unavailableReason: unavailableReasonFor(available, serverAvailability, roundNumber),
        remainingUsesThisEra: budget?.remainingUsesThisEra ?? null,
        remainingUsesThisGame: budget?.remainingUsesThisGame ?? null,
      }
    })
}

/**
 * Selects the action-round view for the current participant. `unavailable`
 * covers every phase outside an open action round (no round to act in);
 * `open` carries the caller's own legal card/special options, the current
 * era's active events, and opponents eligible for player-targeting cards
 * and specials.
 */
export function selectActionRoundView(state: GameStateView | null, ownPlayerId: string | null = null): ActionRoundView {
  if (!state) {
    return { kind: 'unavailable', reason: 'Game state is not loaded yet.' }
  }
  if (!state.phase.startsWith('ACTION_ROUND_')) {
    return { kind: 'unavailable', reason: 'No action round is currently open.' }
  }
  if (state.roundNumber === null || state.roundNumber === undefined) {
    return { kind: 'unavailable', reason: 'No action round is currently open.' }
  }
  if (!state.myRoundPlan && !state.readyPlayerIds?.includes(ownPlayerId ?? '')) {
    return { kind: 'unavailable', reason: 'No round plan window is currently open.' }
  }

  const faction = isFaction(state.myFaction) ? state.myFaction : null
  const mySpecialActions = (state.mySpecialActions ?? []).filter((action) => isSpecialAction(action))
  const activeEvents = activeEventOptions(state.activeEvents)
  const opponents = opponentOptions(state.players, ownPlayerId)
  const plan = state.myRoundPlan
  const ready = state.readyPlayerIds ?? []

  return {
    kind: 'open',
    preview: state.myForesightPreview,
    gameId: state.gameId,
    eraNumber: state.eraNumber,
    roundNumber: state.roundNumber,
    plan,
    hasSubmitted: Boolean(plan?.planId || (ownPlayerId && ready.includes(ownPlayerId))),
    submittedCount: ready.length,
    totalPlayers: state.players.length,
    deadline: state.deadlines?.actionRoundExpiresAt ?? null,
    hand: handOptions(state.myHand, activeEvents.length).map((card) => !plan?.cardAvailable ? { ...card, isPlayableThisRound: false } : card),
    specials: specialOptionsFor(
      faction,
      mySpecialActions,
      state.mySpecialAvailability ?? [],
      state.roundNumber,
      state.mySpecialBudgets ?? [],
    ).map((special) => !plan?.specialAvailable ? { ...special, available: false, unavailableReason: special.unavailableReason ?? 'Faction slot unavailable this round.' } : special),
    activeEvents,
    opponents,
  }
}
