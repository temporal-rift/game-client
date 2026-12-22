import { CARD_CATEGORIES, cardCategoryDisplayName, specialDisplayName } from '../action/actionRules'
import { actionSelectionFor, describeTargets, pickDisguise, targetPrompt, type ActionSelection, type OpenActionRoundView, type SelectedChoice } from '../action/actionTargeting'
import type { AcceptedDecision } from '../action/actionView'
import type { ActionSubmissionSession } from '../action/useActionSubmission'
import type { BoardRoundStatus } from '../board/boardView'
import { CardIllustration, SpecialIllustration } from '../illustrations/catalog'
import type { IllustrationSkin } from '../illustrations/catalogData'
import type { ParadoxResolutionSession } from '../paradox/useParadoxResolution'
import { RejectionNotice, TargetLines } from './DecisionParts'
import { ParadoxDecisionControls, ParadoxDecisionPanel } from './ParadoxDecision'
import { OBJECTIVE_SPECIAL_RULES } from '../reference/playerReference'

interface ActionRailProps {
  readonly roundStatus: BoardRoundStatus | null
  /** Null on a game page without the caller's own seat. */
  readonly action: ActionSubmissionSession | null
  /** The open round the caller can still act in, with the resolved selection; null otherwise. */
  readonly decision: { readonly round: OpenActionRoundView; readonly selection: ActionSelection } | null
  /** Null on a game page without the caller's own seat. */
  readonly paradox?: ParadoxResolutionSession | null
  /** Whether the caller can still choose in an open paradox-resolution phase. */
  readonly canResolve?: boolean
  readonly illustrationSkin: IllustrationSkin
}

function ownStateLabel(hasSubmitted: boolean | null): string | null {
  if (hasSubmitted === null) return null
  return hasSubmitted ? 'You have submitted' : 'You have not submitted'
}

function DisguiseChoice({ selection, onPick }: { readonly selection: ActionSelection; readonly onPick: ActionSubmissionSession['retarget'] }) {
  return (
    <fieldset className="disguise-choice" aria-label="Choose a disguise">
      {CARD_CATEGORIES.map((category) => (
        <button key={category} type="button" aria-pressed={selection.coordinates.disguiseCategory === category} onClick={() => onPick(pickDisguise(category))}>
          {cardCategoryDisplayName(category)}
        </button>
      ))}
    </fieldset>
  )
}

function DraftSummary({
  round,
  selection,
  onRetarget,
  illustrationSkin,
}: {
  readonly round: OpenActionRoundView
  readonly selection: ActionSelection
  readonly onRetarget: ActionSubmissionSession['retarget']
  readonly illustrationSkin: IllustrationSkin
}) {
  const { choice } = selection
  if (!choice) {
    return <p className="decision-hint">{round.twoSlot ? 'Choose any available card and faction special, or pass.' : 'Choose a card in your hand or a faction special, or pass.'}</p>
  }
  if (choice.kind === 'pass') {
    return (
      <>
        <p className="decision-name">Pass</p>
        <p className="decision-effect">{round.twoSlot && round.plan?.declaration ? 'Your fixed declaration remains committed. Your card slot is empty.' : 'You play no card or special this round.'}</p>
      </>
    )
  }
  const prompt = selection.targetMode ? targetPrompt(selection.targetMode, selection.coordinates, selection.listSize) : null
  const targets = describeTargets(selection.coordinates, { events: round.activeEvents, opponents: round.opponents, preview: round.preview })
  let effect = choice.kind === 'card' ? choice.card.effectSummary : choice.special.effectSummary
  if (choice.kind === 'special' && round.objectiveMode) effect = OBJECTIVE_SPECIAL_RULES[choice.special.specialAction]
  return (
    <>
      <span className="decision-art">
        {choice.kind === 'card' ? (
          <CardIllustration cardType={choice.card.cardType} skin={illustrationSkin} />
        ) : (
          <SpecialIllustration specialAction={choice.special.specialAction} skin={illustrationSkin} />
        )}
      </span>
      <p className="decision-name">{choice.kind === 'card' ? choice.card.name : choice.special.name}</p>
      <p className="decision-grade">{choice.kind === 'card' ? `Grade ${choice.card.grade}` : 'Faction special'}</p>
      <TargetLines label="Chosen targets" lines={targets} />
      {selection.targetMode === 'DISGUISE' && <DisguiseChoice selection={selection} onPick={onRetarget} />}
      {round.twoSlot && choice.kind === 'card' && choice.card.cardType === 'NULLIFY' && (selection.coordinates.targetPlayerIds ?? []).map((playerId) => (
        <fieldset key={playerId} aria-label={`Nullify ${round.opponents.find((opponent) => opponent.playerId === playerId)?.playerName ?? 'opponent'} slot`}>
          {(['CARD', 'SPECIAL'] as const).map((slot) => <button key={slot} type="button" aria-pressed={selection.coordinates.nullifyTargets?.some((target) => target.playerId === playerId && target.slot === slot) ?? false} onClick={() => onRetarget({ ...selection.coordinates, nullifyTargets: [...(selection.coordinates.nullifyTargets ?? []).filter((target) => target.playerId !== playerId), { playerId, slot }] })}>{slot === 'CARD' ? 'Card' : 'Faction'}</button>)}
        </fieldset>
      ))}
      {round.objectiveMode && choice.kind === 'special' && choice.special.specialAction === 'FORESIGHT' && <fieldset aria-label="Forecast mode">
        {choice.special.foresightModes?.map(mode => <button key={mode} type="button" aria-pressed={selection.coordinates.foresightMode === mode} onClick={() => onRetarget({ foresightMode: mode })}>{mode.replaceAll('_', ' ')}</button>)}
        {selection.coordinates.foresightMode === 'RESERVE' && round.preview?.revealedEvents.map(event => <div key={event.catalogEventId}><strong>{event.title}</strong>{event.outcomes.map((outcome, index) => <button type="button" key={outcome.catalogOutcomeId} aria-pressed={selection.coordinates.reservation?.catalogEventId === event.catalogEventId && selection.coordinates.reservation.outcomeIndex === index} onClick={() => onRetarget({ foresightMode: 'RESERVE', reservation: { catalogEventId: event.catalogEventId, outcomeIndex: index } })}>{outcome.description} · {outcome.initialProbability}%</button>)}</div>)}
      </fieldset>}
      {prompt && <p className="decision-hint">{prompt}</p>}
      <p className="decision-effect">{effect}</p>
    </>
  )
}

function AcceptedSummary({ decision }: { readonly decision: AcceptedDecision | null }) {
  return (
    <>
      <output className="decision-status">Your action is submitted for this round. Private until round closure.</output>
      {decision && (
        <>
          <p className="decision-name">{decision.summary}</p>
          <TargetLines label="Submitted targets" lines={decision.targets} />
        </>
      )}
    </>
  )
}

function choiceName(choice: SelectedChoice): string {
  switch (choice.kind) {
    case 'card': return choice.card.name
    case 'special': return choice.special.name
    case 'pass': return 'Pass'
  }
}

function RoundPlanSummary({ action, round, decision, illustrationSkin }: {
  readonly action: ActionSubmissionSession
  readonly round: OpenActionRoundView
  readonly decision: ActionRailProps['decision']
  readonly illustrationSkin: IllustrationSkin
}) {
  const plan = round.plan
  const otherSelection = action.otherDraft ? actionSelectionFor(round, action.otherDraft) : null
  const targets = { events: round.activeEvents, opponents: round.opponents, preview: round.preview }
  const declaration = plan?.declaration
  const locked = Boolean(plan?.planId)
  const committedCard = plan?.card ? round.hand.find((card) => card.cardInstanceId === plan.card?.cardInstanceId) : null
  const otherChoice = otherSelection?.choice
  return (
    <>
      {round.hasSubmitted && (
        <output className="decision-status">{locked ? 'Your round plan is locked.' : 'Your plan is committed. Waiting for the private receipt.'}</output>
      )}
      {locked && (
        <>
          <p className="decision-name">Card slot · {plan?.card ? committedCard?.name ?? 'Card committed' : 'Empty'}</p>
          {plan?.card && <TargetLines label="Card targets" lines={describeTargets(plan.card, targets)} />}
        </>
      )}
      {locked && !declaration && (
        <>
          <p className="decision-name">Faction slot · {plan?.special ? specialDisplayName(plan.special.specialAction) : 'Empty'}</p>
          {plan?.special && <TargetLines label="Faction targets" lines={describeTargets(plan.special, targets)} />}
        </>
      )}
      {declaration && (
        <>
          <p className="decision-name">Faction slot · {specialDisplayName(declaration.mode)} (fixed)</p>
          <TargetLines label="Declaration targets" lines={describeTargets(declaration, targets)} />
        </>
      )}
      {decision && (
        <>
          <p className="decision-grade">{action.draft.kind === 'special' ? 'Faction slot' : 'Card slot'}</p>
          <DraftSummary round={round} selection={decision.selection} onRetarget={action.retarget} illustrationSkin={illustrationSkin} />
          {otherSelection && otherChoice && (
            <>
              <p className="decision-grade">{otherChoice.kind === 'card' ? 'Card slot' : 'Faction slot'}</p>
              <button type="button" disabled={action.submitPhase.kind === 'submitting'} onClick={action.focusOther}>
                {choiceName(otherChoice)} · Edit targets
              </button>
              <TargetLines label="Other slot targets" lines={describeTargets(otherSelection.coordinates, targets)} />
            </>
          )}
          {!otherChoice && action.draft.kind === 'special' && <p className="decision-grade">Card slot · Empty</p>}
          {!otherChoice && action.draft.kind !== 'special' && !declaration && <p className="decision-grade">Faction slot · Empty</p>}
        </>
      )}
      {!round.hasSubmitted && !decision && (
        <output className="decision-status">{action.submitPhase.kind === 'awaiting-projection' ? 'Your plan is accepted. Waiting for the participant view.' : 'Waiting for current round availability.'}</output>
      )}
    </>
  )
}

function DecisionPanel({ action, decision, illustrationSkin }: Omit<ActionRailProps, 'roundStatus'>) {
  const round = action?.view.kind === 'open' ? action.view : null
  if (!action || !round) return null
  let body
  if (round.twoSlot) {
    body = <RoundPlanSummary action={action} round={round} decision={decision} illustrationSkin={illustrationSkin} />
  } else if (round.hasSubmitted) {
    body = <AcceptedSummary decision={round.acceptedDecision} />
  } else if (decision) {
    body = <DraftSummary round={decision.round} selection={decision.selection} onRetarget={action.retarget} illustrationSkin={illustrationSkin} />
  } else {
    body = <output className="decision-status">Waiting for game state to reflect your action.</output>
  }
  return (
    <section className="decision-panel" aria-live="polite">
      <h2 className="panel-eyebrow">{round.twoSlot ? 'Your round plan' : 'Your action'}</h2>
      {body}
      <p className="hidden-weights">Exact live weights remain hidden. The server validates your action.</p>
    </section>
  )
}

function DecisionControls({ action, selection }: { readonly action: ActionSubmissionSession; readonly selection: ActionSelection }) {
  const isSubmitting = action.submitPhase.kind === 'submitting'
  const round = action.view.kind === 'open' ? action.view : null
  const otherComplete = !round || !action.otherDraft || action.otherDraft.kind === 'none' || actionSelectionFor(round, action.otherDraft).isComplete
  const confirmLabel = round?.twoSlot ? 'Commit round plan' : 'Confirm action'
  return (
    <div className="decision-controls">
      <button type="button" className="confirm-action" onClick={() => void action.confirm()} disabled={!selection.isComplete || !otherComplete || isSubmitting}>
        {isSubmitting ? 'Submitting…' : confirmLabel}
      </button>
      <div className="decision-secondary">
        <button type="button" aria-pressed={action.draft.kind === 'pass'} onClick={action.choosePass} disabled={isSubmitting}>
          Pass
        </button>
        {selection.choice && (
          <button type="button" onClick={action.clearDraft} disabled={isSubmitting}>
            Clear selection
          </button>
        )}
      </div>
      <p className="decision-rule">{round?.twoSlot ? 'Both slots lock irrevocably together. Either may be empty.' : 'One action or a pass this round'}</p>
    </div>
  )
}

/** The caller's decision for the open window, who has decided (never what), and the window's controls. */
export function ActionRail({ roundStatus, action, decision, paradox = null, canResolve = false, illustrationSkin }: ActionRailProps) {
  const ownState = roundStatus ? ownStateLabel(roundStatus.hasSubmitted) : null
  const inParadoxPhase = paradox !== null && paradox.view.kind !== 'unavailable'
  return (
    <aside className="action-rail">
      {inParadoxPhase ? (
        <ParadoxDecisionPanel session={paradox} illustrationSkin={illustrationSkin} />
      ) : (
        <DecisionPanel action={action} decision={decision} illustrationSkin={illustrationSkin} />
      )}
      <section className="round-status-panel" aria-labelledby="round-status-heading">
        <h2 id="round-status-heading" className="panel-eyebrow">
          Round status
        </h2>
        {roundStatus ? (
          <>
            <p className="submission-count">
              {roundStatus.submittedCount} / {roundStatus.totalPlayers} players submitted
            </p>
            {ownState && (
              <p className="submission-state">
                <span className="status-dot" aria-hidden="true" />
                {ownState}
              </p>
            )}
          </>
        ) : (
          <p className="submission-count">No decision window is open</p>
        )}
        {action && decision && <DecisionControls action={action} selection={decision.selection} />}
        {paradox && canResolve && <ParadoxDecisionControls session={paradox} />}
        {action && (
          <RejectionNotice rejection={action.rejection} keepsSelection={action.draft.kind !== 'none'} onDismiss={action.dismissRejection} />
        )}
        {paradox && (
          <RejectionNotice
            rejection={paradox.rejection}
            keepsSelection={paradox.draft.kind !== 'none' && paradox.view.kind === 'open'}
            onDismiss={paradox.dismissRejection}
          />
        )}
      </section>
    </aside>
  )
}
