import { useId, useState } from 'react'
import { CARD_TYPES, FACTIONS, type Faction } from '../api/action'
import { cardDisplayName, cardEffectSummary, FACTION_SPECIALS, specialDisplayName, specialEffectSummary } from '../action/actionRules'
import { factionDisplayName } from '../board/boardView'
import { CARD_REFERENCE, FACTION_REFERENCE, OBJECTIVE_SPECIAL_RULES, SPECIAL_TIMING } from '../reference/playerReference'

const OBJECTIVE_RULES: Record<Faction, string> = {
  ERASERS: 'Annihilate in Round 2; opening rank is public. Removing the sole eligible leader before erasure can qualify at clean settlement. Stall and Annihilate cannot share a plan.',
  PROPHETS: 'Write a current outcome, preview privately, or reserve a catalog outcome as offered. A reserve competes with defense in Round 2.',
  REVISIONISTS: 'Rewrite an eligible opening underdog and make a real contribution; a copied contribution may qualify.',
  WEAVERS: 'Connect to matching successor themes. Restarting after denial when an opening match existed cannot score; Reweave moves only the link.',
  ACTIVISTS: 'Declare a public branch, achieve its qualifying weight and contribute with your own inward card. Momentum requires a prior mark.',
}

export function PlayerReference({ faction = null, objectiveMode = false }: { readonly faction?: Faction | null; readonly objectiveMode?: boolean }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const panelId = useId()
  const query = search.trim().toLocaleLowerCase()
  const cards = CARD_TYPES.filter((type) => [cardDisplayName(type), cardEffectSummary(type), ...Object.values(CARD_REFERENCE[type])].join(' ').toLocaleLowerCase().includes(query))
  const specialRule = (special: keyof typeof OBJECTIVE_SPECIAL_RULES) => objectiveMode ? OBJECTIVE_SPECIAL_RULES[special] : `${specialEffectSummary(special)} ${SPECIAL_TIMING[special]}`
  const factions = FACTIONS.filter((type) => {
    const rules = objectiveMode ? [OBJECTIVE_RULES[type]] : Object.values(FACTION_REFERENCE[type])
    return [factionDisplayName(type), ...rules, ...FACTION_SPECIALS[type].map(special => `${specialDisplayName(special)} ${specialRule(special)}`)].join(' ').toLocaleLowerCase().includes(query)
  })

  return (
    <aside className="player-reference" aria-label="Player reference">
      <button type="button" className="reference-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        {open ? 'Close cards & factions' : 'Cards & factions'}
      </button>
      {open && (
        <section id={panelId} className="reference-panel" aria-label="Cards and factions reference">
          <h2>Learn the cards and factions</h2>
          <p>Keep this guide open while you choose. Your selection stays on the board.</p>
          {objectiveMode ? <p>Five eras. Keep five cards, declare if entitled, then commit two independent slots in each of three action rounds. A separate paradox response may follow. One mark per era; highest total shares the win.</p> : <p>Each era: keep five of seven cards → optional Activist declaration → three action rounds → resolution. Each action round allows one card, one special, or a pass. A leading probability is a chance, not a guaranteed win.</p>}
          <label className="reference-search"><span>Search cards, factions or abilities</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          {search && <button type="button" onClick={() => setSearch('')}>Clear search</button>}
          <p><output>{cards.length} cards · {factions.length} factions</output></p>
          {cards.length + factions.length === 0 && <p>No matching rules. Try a card, faction or ability name.</p>}
          <div className="reference-grid">
            {cards.map((type) => (
              <article className="reference-entry" key={type}>
                <h3>{cardDisplayName(type)}</h3>
                <p>{cardEffectSummary(type)}</p>
                <dl>
                  <dt>When and where</dt><dd>{CARD_REFERENCE[type].timing}</dd>
                  <dt>Grades</dt><dd>{CARD_REFERENCE[type].grades}</dd>
                  <dt>Example</dt><dd>{CARD_REFERENCE[type].example}</dd>
                </dl>
              </article>
            ))}
            {factions.map((type) => (
              <article className="reference-entry" key={type}>
                <h3>{factionDisplayName(type)}{type === faction ? ' · Your faction' : ''}</h3>
                {objectiveMode ? <p>{OBJECTIVE_RULES[type]}</p> : <><p>{FACTION_REFERENCE[type].goal}</p><p>{FACTION_REFERENCE[type].scoring}</p></>}
                <dl>
                  {FACTION_SPECIALS[type].map((special) => (
                    <div key={special}><dt>{specialDisplayName(special)}</dt><dd>{specialRule(special)}</dd></div>
                  ))}
                  {!objectiveMode && <><dt>Example</dt><dd>{FACTION_REFERENCE[type].example}</dd></>}
                </dl>
              </article>
            ))}
          </div>
        </section>
      )}
    </aside>
  )
}
