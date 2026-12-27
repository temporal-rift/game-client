import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CARD_TYPES, FACTIONS } from '../api/action'
import { CARD_REFERENCE, OBJECTIVE_RULES } from '../reference/playerReference'
import { PlayerReference } from './PlayerReference'

describe('PlayerReference', () => {
  it('searches and renders the special descriptions for the active objective rules', () => {
    render(<PlayerReference />)
    fireEvent.click(screen.getByRole('button', { name: 'Cards & factions' }))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'catalog' } })
    expect(screen.getByRole('heading', { name: 'Prophets' })).toBeVisible()
    expect(screen.getByText(/Round 1 can write a current outcome/)).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Erasers' })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'a miss costs points' } })
    expect(screen.getByText(/No matching rules/)).toBeVisible()
  })
  it('covers every card and faction from the contracts', () => {
    expect(Object.keys(CARD_REFERENCE).sort()).toEqual([...CARD_TYPES].sort())
    expect(Object.keys(OBJECTIVE_RULES).sort()).toEqual([...FACTIONS].sort())
    render(<PlayerReference faction="ACTIVISTS" />)
    fireEvent.click(screen.getByRole('button', { name: 'Cards & factions' }))
    expect(screen.getAllByRole('article')).toHaveLength(CARD_TYPES.length + FACTIONS.length)
    expect(screen.getByText('Activists · Your faction')).toBeInTheDocument()
    const stall = screen.getByRole('heading', { name: 'Stall' }).closest('article')
    expect(stall).toHaveTextContent('Rounds 1 and 2 before the final era.')
  })

  it('finds abilities within their faction and recovers an empty search', () => {
    render(<PlayerReference />)
    fireEvent.click(screen.getByRole('button', { name: 'Cards & factions' }))
    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: 'momentum' } })
    expect(screen.getByText('Momentum')).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'no-such-card' } })
    expect(screen.getByText(/No matching rules/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getAllByRole('article')).toHaveLength(CARD_TYPES.length + FACTIONS.length)
  })

  it('describes the objective rules in the rendered reference', () => {
    render(<PlayerReference />)
    fireEvent.click(screen.getByRole('button', { name: 'Cards & factions' }))
    const articleFor = (heading: string) => {
      const article = screen.getByRole('heading', { name: heading }).closest('article')
      if (!article) throw new Error(`expected an article for ${heading}`)
      return article
    }

    const revisionists = articleFor('Revisionists')
    expect(within(revisionists).getByText(/Rewrite an eligible opening underdog/)).toBeVisible()
    expect(within(articleFor('Erasers')).getByText(/Stall and Annihilate cannot share a plan/)).toBeVisible()
    expect(screen.queryByText(/a miss costs points/)).toBeNull()
  })
})
