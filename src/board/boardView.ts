/**
 * Builds the illustrated board's view from the caller's authoritative,
 * contract-validated game state. Only entitled fields are read: other
 * players' factions appear only once the server reveals them, outcomes carry
 * public bands and only the caller's entitled Scan weights, and round status reports who has decided,
 * never what anyone submitted.
 */

import { cardDisplayName, cardEffectSummary, specialDisplayName } from '../action/actionRules'
import type { CardGrade, CardType, Faction, SpecialAction } from '../api/action'
import { ACTION_ROUNDS_PER_ERA, type ActiveEvent, type GameStateView, type MatchPoints, type Phase, type PublicBandEvent, type SubmissionProgress } from '../api/projection'
import { compareMatchPoints } from '../game/matchPoints'
import { nameFor, playerNameLookup } from '../game/playerNames'
import { toProbabilityBand, type ProbabilityBand } from '../game/publicBands'
import { selectKnowledgeView, type DeclarationEntry, type ExposeFactEntry, type KnowledgeView, type RevealedKnowledgeEntry, type RevealedProbabilityOutcome } from '../knowledge/knowledgeView'

type ReadyKnowledge = Extract<KnowledgeView, { kind: 'ready' }>
export type BoardTraceKnowledge = Extract<RevealedKnowledgeEntry, { kind: 'INFLUENCE' }>

export interface BoardPrivateProbability extends RevealedProbabilityOutcome {
  readonly observedInRound: number
  readonly expiresAtEraEnd: number
}

export interface BoardHeader {
  readonly twoSlot?: boolean
  readonly phase: Phase | 'DECLARATION'
  readonly eraNumber: number
  readonly phaseLabel: string
  readonly round: { readonly number: number; readonly of: number } | null
  /** The server's expiry for the current phase; display-only, never a phase transition. */
  readonly deadline: string | null
}

export interface BoardPlayer {
  readonly playerId: string
  readonly roundReady?: boolean
  readonly name: string
  readonly objectiveMarks?: number
  readonly objectiveMode?: boolean
  readonly score: number
  readonly matchPoints?: MatchPoints
  readonly place?: number
  readonly isCurrentPlayer: boolean
  /** Null while the faction is hidden from the caller. */
  readonly factionName: string | null
  readonly declarations: readonly DeclarationEntry[]
  readonly exposeFacts: readonly ExposeFactEntry[]
}

export interface BoardSpecial {
  readonly specialAction: SpecialAction
  readonly name: string
  readonly remainingThisEra: number | null
  readonly remainingThisGame: number | null
}

export interface BoardFaction {
  readonly faction: Faction | null
  readonly factionName: string | null
  readonly objectiveMarks?: number
  readonly objectiveMode?: boolean
  readonly score: number
  readonly winScoreThreshold: number | null
  readonly usesEraPlacement: boolean
  readonly specials: readonly BoardSpecial[]
  readonly earnedKnowledge: readonly RevealedKnowledgeEntry[]
}

export interface BoardOutcome {
  readonly openingWeight?: number
  readonly openingEligible?: boolean
  readonly openingRank?: number
  readonly printedWeight?: number
  readonly outcomeId: string
  readonly description: string
  readonly band: ProbabilityBand
  readonly privateProbabilities: readonly BoardPrivateProbability[]
  readonly declarations: readonly DeclarationEntry[]
}

export interface BoardEvent {
  readonly theme?: NonNullable<ActiveEvent['theme']>
  readonly successorThemes?: NonNullable<ActiveEvent['successorThemes']>
  readonly eventId: string
  readonly title: string
  readonly carryOverState: ActiveEvent['carryOverState']
  /** Round whose close produced the shown bands; null while none are published. */
  readonly bandsObservedInRound: number | null
  readonly outcomes: readonly BoardOutcome[]
  readonly traceKnowledge: readonly BoardTraceKnowledge[]
  readonly exposeFacts: readonly ExposeFactEntry[]
}

export interface BoardRoundStatus {
  readonly submittedCount: number
  readonly totalPlayers: number
  /** Null when the caller's player id is unknown. */
  readonly hasSubmitted: boolean | null
}

export interface BoardHandCard {
  readonly cardInstanceId: string
  readonly cardType: CardType
  readonly name: string
  readonly grade: CardGrade
  readonly effect: string
  readonly isPlayableThisRound: boolean
}

export interface BoardView {
  readonly gameId: string
  readonly objective?: Pick<GameStateView, 'objectiveMarkRules' | 'myObjectiveEvaluations' | 'myForesightReservation' | 'myForesightPreview' | 'myWriting' | 'weaverConnection'>
  readonly header: BoardHeader
  readonly players: readonly BoardPlayer[]
  readonly faction: BoardFaction
  readonly events: readonly BoardEvent[]
  /** Null while no decision window reports progress. */
  readonly roundStatus: BoardRoundStatus | null
  readonly hand: readonly BoardHandCard[]
  readonly blockedAnnihilates: readonly { readonly eraNumber: number; readonly roundNumber?: number | null }[]
}

const PHASE_LABELS: Readonly<Record<Phase, string>> = {
  LOBBY: 'Lobby',
  ERA_START: 'Era start',
  HAND_SELECTION: 'Hand selection',
  ACTION_ROUND_1: 'Action round',
  ACTION_ROUND_2: 'Action round',
  ACTION_ROUND_3: 'Action round',
  PARADOX_RESOLUTION: 'Paradox resolution',
  RESOLUTION: 'Resolution',
  ERA_END: 'Era end',
  GAME_ENDED: 'Game ended',
}

function isActionRound(phase: Phase): boolean {
  return phase.startsWith('ACTION_ROUND_')
}

function isDeclarationWindowOpen(state: GameStateView): boolean {
  return Boolean(state.phaseContext?.declarationOpen)
}

export function factionDisplayName(faction: Faction): string {
  return faction.charAt(0) + faction.slice(1).toLowerCase()
}

function deadlineFor(state: GameStateView): string | null {
  const deadlines = state.deadlines
  if (isDeclarationWindowOpen(state)) return deadlines?.declarationExpiresAt ?? null
  if (state.phase === 'HAND_SELECTION') return deadlines?.handSelectionExpiresAt ?? null
  if (isActionRound(state.phase)) return deadlines?.actionRoundExpiresAt ?? null
  if (state.phase === 'PARADOX_RESOLUTION') return deadlines?.paradoxResolutionExpiresAt ?? null
  return null
}

function headerFrom(state: GameStateView): BoardHeader {
  const roundNumber = state.roundNumber ?? null
  const showsRound = isActionRound(state.phase) || state.phase === 'PARADOX_RESOLUTION'
  return {
    eraNumber: state.eraNumber,
    ...(state.actionMode === 'TWO_SLOT' ? { twoSlot: true } : {}),
    phase: isDeclarationWindowOpen(state) ? 'DECLARATION' : state.phase,
    phaseLabel: isDeclarationWindowOpen(state) ? 'Declaration window' : PHASE_LABELS[state.phase],
    round: showsRound && roundNumber !== null ? { number: roundNumber, of: state.objectiveMarkRules ? 2 : ACTION_ROUNDS_PER_ERA } : null,
    deadline: deadlineFor(state),
  }
}

function playersFrom(state: GameStateView, currentPlayerId: string | null, knowledge: ReadyKnowledge): readonly BoardPlayer[] {
  const names = playerNameLookup(state)
  const usesEraPlacement = !state.objectiveMarkRules && state.victory?.standingsFormat === 'ERA_PLACEMENT'
  const players = state.players.map(({ playerId, score, faction, matchPoints, objectiveMarks }): BoardPlayer => {
    const isCurrentPlayer = playerId === currentPlayerId
    const visibleFaction = isCurrentPlayer ? (state.myFaction ?? faction ?? null) : (faction ?? null)
    return {
      playerId,
      ...(state.actionMode === 'TWO_SLOT' && isActionRound(state.phase) && state.readyPlayerIds ? { roundReady: state.readyPlayerIds.includes(playerId) || (isCurrentPlayer && Boolean(state.myRoundPlan?.planId)) } : {}),
      name: nameFor(playerId, names),
      score,
      ...(state.objectiveMarkRules && { objectiveMode: true, objectiveMarks }),
      matchPoints: usesEraPlacement ? matchPoints ?? undefined : undefined,
      isCurrentPlayer,
      factionName: visibleFaction ? factionDisplayName(visibleFaction) : null,
      declarations: knowledge.declarations.filter((entry) => entry.playerId === playerId),
      exposeFacts: knowledge.exposeFacts.filter((entry) => entry.targetPlayerId === playerId),
    }
  })
  if (!usesEraPlacement) return players

  const ranked = players.flatMap((player) => player.matchPoints ? [{ player, points: player.matchPoints }] : [])
    .sort((left, right) => compareMatchPoints(right.points, left.points))
  let place = 1
  return [
    ...ranked.map(({ player, points }, index) => {
      if (index > 0 && compareMatchPoints(points, ranked[index - 1].points) !== 0) place = index + 1
      return { ...player, place }
    }),
    ...players.filter((player) => player.matchPoints === undefined),
  ]
}

function factionFrom(state: GameStateView, knowledge: ReadyKnowledge): BoardFaction {
  const faction = state.myFaction ?? null
  const { victory } = state
  const showsThreshold = !state.objectiveMarkRules && (!victory || (victory.standingsFormat === 'TOTAL' && victory.normalVictory))
  const budgets = new Map((state.mySpecialBudgets ?? []).map((budget) => [budget.specialAction, budget]))
  return {
    faction,
    factionName: faction ? factionDisplayName(faction) : null,
    score: state.myScore,
    ...(state.objectiveMarkRules && { objectiveMode: true, objectiveMarks: state.myObjectiveMarks }),
    winScoreThreshold: showsThreshold ? (victory?.winScoreThreshold ?? null) : null,
    usesEraPlacement: !state.objectiveMarkRules && victory?.standingsFormat === 'ERA_PLACEMENT',
    earnedKnowledge: knowledge.revealedKnowledge,
    specials: faction
      ? (state.mySpecialActions ?? []).map((specialAction) => {
          const budget = budgets.get(specialAction)
          return {
            specialAction,
            name: specialDisplayName(specialAction),
            remainingThisEra: budget?.remainingUsesThisEra ?? null,
            remainingThisGame: budget?.remainingUsesThisGame ?? null,
          }
        })
      : [],
  }
}

function eventsFrom(state: GameStateView, knowledge: ReadyKnowledge): readonly BoardEvent[] {
  const bandsByEvent = new Map<string, PublicBandEvent>((state.publicBands ?? []).map((bands) => [bands.eventId, bands]))
  return state.activeEvents.map(({ eventId, title, carryOverState, outcomes, theme, successorThemes }) => {
    const bands = bandsByEvent.get(eventId)
    const bandByOutcome = new Map((bands?.outcomes ?? []).map(({ outcomeId, band }) => [outcomeId, toProbabilityBand(band)]))
    const eventKnowledge = knowledge.revealedKnowledge.filter((entry) => entry.kind !== 'HAND_CARD' && entry.eventId === eventId)
    return {
      eventId,
      title,
      carryOverState,
      ...(state.objectiveMarkRules && { theme, successorThemes }),
      bandsObservedInRound: bands?.observedInRound ?? null,
      outcomes: outcomes.map(({ outcomeId, description, initialProbability, openingWeight, openingEligible }) => ({
        ...(state.objectiveMarkRules && { printedWeight: initialProbability, openingWeight, openingEligible, openingRank: openingEligible && openingWeight !== undefined ? 1 + outcomes.filter(other => other.openingEligible && (other.openingWeight ?? 0) > openingWeight).length : undefined }),
        outcomeId,
        description,
        band: bandByOutcome.get(outcomeId) ?? 'unknown',
        privateProbabilities: eventKnowledge.flatMap((entry) => entry.kind === 'PROBABILITY'
          ? entry.outcomes.filter((outcome) => outcome.outcomeId === outcomeId).map((outcome) => ({
              ...outcome,
              observedInRound: entry.observedInRound,
              expiresAtEraEnd: entry.expiresAtEraEnd,
            }))
          : []),
        declarations: knowledge.declarations.filter((entry) => entry.eventId === eventId && entry.outcomeId === outcomeId),
      })),
      traceKnowledge: eventKnowledge.filter((entry): entry is BoardTraceKnowledge => entry.kind === 'INFLUENCE'),
      exposeFacts: knowledge.exposeFacts.filter((entry) => entry.signatureEventId === eventId),
    }
  })
}

function openWindowProgress(state: GameStateView): SubmissionProgress | undefined {
  if (isActionRound(state.phase)) return state.phaseContext?.actionRoundProgress
  if (state.phase === 'PARADOX_RESOLUTION') return state.phaseContext?.paradoxResolutionProgress
  return undefined
}

function roundStatusFrom(state: GameStateView, currentPlayerId: string | null): BoardRoundStatus | null {
  if (state.actionMode === 'TWO_SLOT' && isActionRound(state.phase)) {
    const ready = state.readyPlayerIds
    if (!ready) return null
    return { submittedCount: ready.length, totalPlayers: state.players.length, hasSubmitted: currentPlayerId === null ? null : Boolean(state.myRoundPlan?.planId || ready.includes(currentPlayerId)) }
  }
  const progress = openWindowProgress(state)
  if (!progress) return null
  return {
    submittedCount: progress.submittedCount,
    totalPlayers: progress.totalPlayers,
    hasSubmitted: currentPlayerId === null ? null : !progress.pendingPlayerIds.includes(currentPlayerId),
  }
}

function handFrom(state: GameStateView): readonly BoardHandCard[] {
  return state.myHand.map(({ cardInstanceId, cardType, grade, isPlayableThisRound }) => ({
    cardInstanceId,
    cardType,
    name: cardDisplayName(cardType),
    grade,
    effect: cardEffectSummary(cardType),
    isPlayableThisRound,
  }))
}

/** `currentPlayerId` is the caller's lobby player id, or null when the lobby does not identify it. */
export function toBoardView(state: GameStateView, currentPlayerId: string | null): BoardView {
  const knowledge = selectKnowledgeView(state)
  return {
    gameId: state.gameId,
    ...(state.objectiveMarkRules && { objective: { objectiveMarkRules: state.objectiveMarkRules, myObjectiveEvaluations: state.myObjectiveEvaluations, myForesightReservation: state.myForesightReservation, myForesightPreview: state.myForesightPreview, myWriting: state.myWriting, weaverConnection: state.weaverConnection } }),
    header: headerFrom(state),
    players: playersFrom(state, currentPlayerId, knowledge),
    faction: factionFrom(state, knowledge),
    events: eventsFrom(state, knowledge),
    roundStatus: roundStatusFrom(state, currentPlayerId),
    hand: handFrom(state),
    blockedAnnihilates: (state.mySubmissions ?? [])
      .filter((submission) => submission.window === 'ACTION' && submission.specialAction === 'ANNIHILATE'
        && submission.effect === 'BLOCKED_BY_CHAIN_PROTECTION')
      .map(({ eraNumber, roundNumber }) => ({ eraNumber, roundNumber })),
  }
}
