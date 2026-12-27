import { endReasonLabel, type ResultsView, winTypeLabel } from '../results/resultsView'
import { RiftMark } from './icons'

interface ResultsPanelProps {
  readonly view: ResultsView
  readonly ownPlayerId: string | null
  readonly error: string | null
  readonly isRefreshing: boolean
  readonly onRefresh: () => void
}

function displayName(playerId: string, playerName: string | null, ownPlayerId: string | null): string {
  if (ownPlayerId !== null && playerId === ownPlayerId) {
    return playerName ? `${playerName} (you)` : 'You'
  }
  return playerName ?? `Player ${playerId.slice(0, 8)}`
}

function factionLabel(faction: string | null, isRevealed: boolean): string {
  if (!isRevealed) {
    return 'faction hidden until the final reveal'
  }
  return faction ?? 'faction withheld'
}

function WinnerList({ view, ownPlayerId }: { readonly view: Extract<ResultsView, { kind: 'complete' }>; readonly ownPlayerId: string | null }) {
  if (view.winners.length === 0) {
    return <p>No winners were recorded for this ending.</p>
  }
  return (
    <ul className="board-winners" aria-label="Winners">
      {view.winners.map((winner) => (
        <li key={winner.playerId}>
          <strong>{displayName(winner.playerId, winner.playerName, ownPlayerId)}</strong>
          {winner.faction ? <span> · {winner.faction}</span> : <span> · faction withheld</span>}
          <span> · {winner.objectiveMarks ?? '–'} marks</span>
          {winTypeLabel(winner.winType) && <span> · {winTypeLabel(winner.winType)}</span>}
        </li>
      ))}
    </ul>
  )
}

/**
 * Renders authoritative terminal facts only: the published winner set,
 * ending cause and final scores. Winners are never derived from score
 * order or faction guesses. Before the recorded reveal boundary, factions
 * stay withheld.
 */
export function ResultsPanel({ view, ownPlayerId, error, isRefreshing, onRefresh }: ResultsPanelProps) {
  if (view.kind === 'active') return null

  if (view.kind === 'waiting') {
    return (
      <section className="board-results" aria-label="Final results">
        <div className="board-results-heading">
          <RiftMark />
          <h2>Final results</h2>
        </div>
        <output>The game has ended. Final results are being prepared — refresh until the authoritative winners arrive.</output>
        <button type="button" aria-label="Refresh results" onClick={onRefresh} disabled={isRefreshing}>
          {isRefreshing ? 'Refreshing…' : 'Refresh results'}
        </button>
        {error && <p role="alert">{error}</p>}
      </section>
    )
  }

  return (
    <section className="board-results" aria-label="Final results">
      <div className="board-results-heading">
        <RiftMark />
        <h2>Final results</h2>
      </div>
      <p>
        <strong>{endReasonLabel(view.endReason)}</strong>
      </p>
      <h3>{view.winners.length > 1 ? 'Shared winners' : 'Winners'}</h3>
      <WinnerList view={view} ownPlayerId={ownPlayerId} />
      <h3>Final scores</h3>
      <ol className="board-final-scores" aria-label="Final scores">
        {view.scores.map((entry) => (
          <li key={entry.playerId} className={entry.isWinner ? 'is-winner' : undefined}>
            <span>{displayName(entry.playerId, entry.playerName, ownPlayerId)}</span>
            <span> · {entry.objectiveMarks ?? '–'} marks</span>
            {entry.isWinner && <span> · winner</span>}
            <span> · {factionLabel(entry.faction, view.isRevealed)}</span>
          </li>
        ))}
      </ol>
      {!view.isRevealed && <p>Factions remain hidden until the recorded reveal boundary permits the final reveal.</p>}
      <button type="button" aria-label="Refresh results" onClick={onRefresh} disabled={isRefreshing}>
        {isRefreshing ? 'Refreshing…' : 'Refresh results'}
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
