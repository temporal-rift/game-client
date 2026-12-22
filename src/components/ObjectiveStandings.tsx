import type { BoardView } from '../board/boardView'
import type { GameHistoryResponse } from '../api/projection'
import { describeReservation } from '../action/actionTargeting'

function catchUpLabel(marks: number, lead: number, remaining: number): string {
  if (marks === lead) return 'Leading'
  if (marks + remaining > lead) return 'Can overtake'
  if (marks + remaining === lead) return 'Can tie'
  return 'Cannot catch the current lead'
}

export function ObjectiveStandings({ view, history, onRetry }: { readonly view: BoardView; readonly history?: GameHistoryResponse; readonly onRetry?: () => void }) {
  const objective = view.objective
  if (!objective?.objectiveMarkRules) return null
  const eras = history?.eras.filter(era => era.objectiveMarks !== undefined) ?? []
  const completedEras = view.header.phase === 'ERA_END' ? view.header.eraNumber : view.header.eraNumber - 1
  const remaining = view.header.phase === 'GAME_ENDED' ? 0 : Math.max(0, objective.objectiveMarkRules.maxEras - completedEras)
  const totals = view.players.flatMap(player => player.objectiveMarks === undefined ? [] : [player.objectiveMarks])
  const lead = Math.max(0, ...totals)
  const name = (id: string) => view.players.find(player => player.playerId === id)?.name ?? 'Player'
  const resolvedEvents = history?.eras.flatMap(era => era.outcomes) ?? []
  const eventTitle = (id: string) => view.events.find(event => event.eventId === id)?.title ?? resolvedEvents.find(event => event.eventId === id)?.title ?? `Event ${id}`
  const target = ({eventId, outcomeId}: {eventId: string; outcomeId: string}) => {
    const event = view.events.find(entry => entry.eventId === eventId)
    if (event) return `${event.title} · ${event.outcomes.find(entry => entry.outcomeId === outcomeId)?.description ?? outcomeId}`
    const resolved = resolvedEvents.find(entry => entry.eventId === eventId)
    if (resolved?.winningOutcomeId === outcomeId) return `${resolved.title} · ${resolved.winningOutcomeDescription}`
    const title = resolved?.title ?? `Event ${eventId}`
    return `${title} · Outcome ${outcomeId}`
  }
  const reservation = objective.myForesightReservation
  return <section className="board-round-summary" aria-label="Objective marks">
    <h2>Objective marks</h2>
    <p>{remaining} eras remaining · Up to {objective.objectiveMarkRules.maxMarksPerEra} mark per era · Highest total wins; ties share the win.</p>
    {remaining > 0 && totals.length === view.players.length && <ul>{view.players.map(player => <li key={player.playerId}>{player.name} · {player.objectiveMarks} marks · {catchUpLabel(player.objectiveMarks ?? 0, lead, remaining)}</li>)}</ul>}
    {eras.length > 0 && <details><summary>Mark history</summary>{eras.map(era => <div key={era.eraNumber}><h3>Era {era.eraNumber}</h3><ul>{era.objectiveMarks?.map(mark => <li key={mark.playerId}>{name(mark.playerId)} · +{mark.delta} · {mark.total} total</li>)}</ul></div>)}</details>}
    {objective.myForesightPreview?.revealedEvents.length ? <details><summary>Private preview · Era {objective.myForesightPreview.nextEraNumber}</summary>{objective.myForesightPreview.revealedEvents.map(event => <div key={event.catalogEventId}><strong>{event.title}</strong><ul>{event.outcomes.map(outcome => <li key={outcome.catalogOutcomeId}>{outcome.description} · Printed {outcome.initialProbability}%</li>)}</ul></div>)}</details> : null}
    {onRetry && <p role="alert">Could not refresh mark history. <button type="button" onClick={onRetry}>Retry</button></p>}
    {reservation && <p>Private reservation · Era {reservation.reservedEra} · {describeReservation(reservation, objective.myForesightPreview)} · {reservation.status}
      {reservation.boundEventId && reservation.boundOutcomeId && ` · Bound to ${target({ eventId: reservation.boundEventId, outcomeId: reservation.boundOutcomeId })}`}
    </p>}
    {objective.myWriting && <p>Private active writing · {target(objective.myWriting)}</p>}
    {objective.myObjectiveEvaluations?.map(evaluation => <p key={`${evaluation.eraNumber}-${evaluation.eventId}`}>Your era {evaluation.eraNumber} result · {evaluation.reason.replaceAll('_', ' ').toLowerCase()}</p>)}
    {objective.weaverConnection && <details open><summary>Public Weaver connection</summary>
      <p>Successors · {objective.weaverConnection.successorThemes.join(', ')}</p>
      <p>{objective.weaverConnection.openingMatchingEventIds.length > 0 ? 'A restart after denial of an opening match cannot score this era.' : 'No opening match was recorded.'}</p>
      <p>Opening matches · {objective.weaverConnection.openingMatchingEventIds.map(eventTitle).join(', ') || 'None'}</p>
      {objective.weaverConnection.pendingLink && <p>Pending · {target(objective.weaverConnection.pendingLink)}</p>}
      <h3>Active links</h3><ol>{objective.weaverConnection.activeLinks.map(link => <li key={`${link.eraNumber}-${link.eventId}`}>Era {link.eraNumber} · {target(link)}</li>)}</ol>
      <h3>Confirmed history</h3><ol>{objective.weaverConnection.confirmedHistory.map(link => <li key={`${link.eraNumber}-${link.eventId}`}>Era {link.eraNumber} · {target(link)}</li>)}</ol>
    </details>}
  </section>
}
