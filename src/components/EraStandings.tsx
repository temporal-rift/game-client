import type { GameHistoryResponse } from '../api/projection'
import type { BoardPlayer } from '../board/boardView'
import { formatMatchPoints } from '../game/matchPoints'
import { nameFor } from '../game/playerNames'

interface EraStandingsProps {
  readonly history: GameHistoryResponse | undefined
  readonly players: readonly BoardPlayer[]
  readonly onRetry?: () => void
}

export function EraStandings({ history, players, onRetry }: EraStandingsProps) {
  const eras = history?.eras.filter((era) => era.standings?.length) ?? []
  if (eras.length === 0 && !onRetry) return null

  const names = new Map(players.map((player) => [player.playerId, player.name]))
  return (
    <section className="board-round-summary" aria-label="Era standings">
      {eras.length > 0 && (
        <details>
          <summary>Era standings</summary>
          {eras.map((era) => (
            <section key={era.eraNumber}>
              <h3>Era {era.eraNumber}</h3>
              <ul>
                {era.standings?.map(({ playerId, eraScore, eraAward }) => (
                  <li key={playerId}>{nameFor(playerId, names)} · {eraScore} era points · {formatMatchPoints(eraAward)} match points awarded</li>
                ))}
              </ul>
            </section>
          ))}
        </details>
      )}
      {onRetry && <p role="alert">Could not refresh era standings. <button type="button" onClick={onRetry}>Retry</button></p>}
    </section>
  )
}
