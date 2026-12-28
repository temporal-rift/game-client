import type { CardType, Faction, SpecialAction } from '../api/action'

export const OBJECTIVE_SPECIAL_RULES: Readonly<Record<SpecialAction, string>> = {
  ANNIHILATE: 'Round 2 only. Remove an eligible outcome, subject to protection and weight bounds. Removing the sole positive leader before erasure can earn a mark after clean settlement. Cannot share a plan with Stall.',
  CORRUPT: 'In an offered round, target an opponent’s card slot to invert its eligible effective probability shift.',
  CASCADE: 'Before Era 5, select an already-erased outcome to carry its erasure forward. Automatic re-erasure earns no new mark.',
  FORESIGHT: 'Round 1 can write a current outcome, preview the next era, or do both when offered. Round 2 can write if unused or reserve a previewed outcome instead of defending. Era 5 permits writing only.',
  SEAL: 'Select an outcome to lock its weight through era end, within the reported budget. Legal hard removal can still erase it.',
  FULFILLMENT: 'Rounds 1–2. Select the event of your active writing to arm its once-per-era defense. The first downward crossing below High in the final shifts can restore the minimum High weight if feasible.',
  REWRITE: 'Rounds 1–2. Lock a private eligible opening underdog. For a mark, your own effective inward contribution must be necessary to reverse the opening leaders at clean settlement.',
  MIMIC: 'When offered, choose an outcome to receive the strongest eligible effective direct inward transfer copied at base grade magnitude. A real copied contribution can qualify for Rewrite.',
  OBSCURE: 'Rounds 1–2. Protect your information against Trace and Intercept in the following round. No separate objective mark.',
  THREAD: 'Rounds 1–2. Anchor a live outcome. The first accepted matching successor Thread adds configured inward influence; first anchors and nonmatching restarts do not receive that bonus.',
  TAPESTRY: 'When offered with at least two active confirmed links and a pending anchor, protect that anchor against the first otherwise-feasible erasure this era.',
  REWEAVE: 'Rounds 1–2. Move your pending anchor to a different live outcome. The new link receives no extra Thread shift, and ordinary card targets stay fixed.',
  RALLY: 'Public declaration before Round 1. Boost eligible allied inward transfers in Round 1; your ordinary card stays independent. A mark requires your own effective inward card and the qualifying net gain.',
  EXPOSE: 'Round 2. Reveal an eligible opponent’s Round 1 shifting signature. Expose earns no separate mark.',
  MOMENTUM: 'Public declaration before Round 1 when your prior mark qualifies. Boost the opening target; your own ordinary inward contribution is still required for a mark.',
}

interface CardReference {
  readonly timing: string
  readonly grades: string
  readonly example: string
}

export const CARD_REFERENCE: Readonly<Record<CardType, CardReference>> = {
  PUSH: { timing: 'Action rounds, or an eligible paradox offer.', grades: 'Grades I, II and III increase the strength of the shift.', example: 'Choose the outcome you want to make more likely. Its gain is taken from the other eligible outcomes.' },
  SUPPRESS: { timing: 'Action rounds, or an eligible paradox offer.', grades: 'Grades I, II and III increase the strength of the shift.', example: 'Lower an unwanted outcome; its lost weight goes to the other eligible outcomes.' },
  SWING: { timing: 'Action rounds.', grades: 'Grades I, II and III transfer progressively more weight.', example: 'Select a source and a different destination on the same event. Weight moves from the source to the destination.' },
  AMPLIFY: { timing: 'Action rounds; name another player.', grades: 'Grades I, II and III increase the multiplier.', example: 'If your target plays a qualifying probability shift this round, its magnitude is multiplied. If they pass, there is nothing to amplify.' },
  INTERCEPT: { timing: 'Rounds 1 and 2; information arrives when the round closes.', grades: 'Grade I reveals one hand card; grade II reveals two. No grade III.', example: 'Target an opponent to learn cards still in their hand. An obscured opponent can show a decoy hand instead.' },
  SCAN: { timing: 'Rounds 1 and 2; information arrives when the round closes.', grades: 'Grade I names one event, II two distinct events, III every event of the era (one per player).', example: 'Choose events whose odds matter to you. Their exact probabilities are private to you and refreshed through the end of the era.' },
  TRACE: { timing: 'Reads the previous round. A newly drawn event has no history in Round 1.', grades: 'Grade I inspects one event; grade II covers all active events. No grade III.', example: 'Learn who influenced the event in the previous round. A traced Mimic identifies a Revisionist; other faction specials do not register.' },
  DECOY: { timing: 'Action rounds; no target.', grades: 'Single-grade card.', example: 'Choose a disguise category. The public round summary shows that category; no probability or information effect occurs.' },
  JAM: { timing: 'Rounds 1 and 2; applies to the following round of this era.', grades: 'Single-grade card.', example: 'Name an opponent to block their faction specials next round. They can still play a card.' },
  STALL: { timing: 'Rounds 1 and 2 before the final era.', grades: 'Single-grade card.', example: 'Delay an event until next era. It has no winner this era, so this era’s declarations and pending chain link cannot score from its later result.' },
  REDIRECT: { timing: 'Action rounds; name another player.', grades: 'Single-grade card.', example: 'Their Push, Suppress or Swing moves to the next eligible outcome in that event’s order. You choose the player, not the new destination.' },
  NULLIFY: { timing: 'Action rounds; names opponents acting in the same round.', grades: 'Grade I names one opponent; grade II names two distinct opponents. No grade III.', example: 'Cancel an eligible opponent action. In Round 1 this can also cancel the Activist’s Rally or Momentum declaration.' },
  COLLIDE: { timing: 'Action rounds; select two outcomes on the same event.', grades: 'Single-grade card.', example: 'Equalize the two selected weights. If they are still tied highest at resolution, they create a Dead Heat. Other shifts can change that tie.' },
  STABILIZE: { timing: 'Paradox resolution only; offered after a paradox is detected.', grades: 'Reactive card; only server-offered instances can be played.', example: 'Clear the event’s paradoxes without changing its weights. It can then resolve by its ordinary weighted draw if an eligible outcome remains.' },
  DETONATE: { timing: 'Paradox resolution only; offered after a paradox is detected.', grades: 'Reactive card; only server-offered instances can be played.', example: 'Two distinct Detonate players outnumber one Stabilize player. A tie favors Stabilize.' },
}

export const OBJECTIVE_RULES: Record<Faction, string> = {
  ERASERS: 'Annihilate in Round 2; opening rank is public. Removing the sole eligible leader before erasure can qualify at clean settlement. Stall and Annihilate cannot share a plan.',
  PROPHETS: 'Write a current outcome, preview privately, or reserve a catalog outcome as offered. A reserve competes with defense in Round 2.',
  REVISIONISTS: 'Rewrite an eligible opening underdog and make a real contribution; a copied contribution may qualify.',
  WEAVERS: 'Connect to matching successor themes. Restarting after denial when an opening match existed cannot score; Reweave moves only the link.',
  ACTIVISTS: 'Declare a public branch, achieve its qualifying weight and contribute with your own inward card. Momentum requires a prior mark.',
}
