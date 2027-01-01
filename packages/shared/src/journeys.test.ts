import { describe, expect, it } from 'vitest'
import { fareAmount, isRouteable, journeysAt } from './journeys'

describe('fares', () => {
  it('follows the distance tiers', () => {
    expect(fareAmount(0)).toBe(10)
    expect(fareAmount(3)).toBe(10)
    expect(fareAmount(3.1)).toBe(15)
    expect(fareAmount(6)).toBe(15)
    expect(fareAmount(6.1)).toBe(20)
    expect(fareAmount(9)).toBe(20)
    expect(fareAmount(9.1)).toBe(25)
    expect(fareAmount(12)).toBe(25)
    expect(fareAmount(12.1)).toBe(30)
    expect(fareAmount(18)).toBe(30)
    expect(fareAmount(18.1)).toBe(35)
    expect(fareAmount(30)).toBe(35)
  })
})

describe('journeys', () => {
  const at = new Date('2026-06-15T03:30:00Z') // 09:00 India time

  it('routes a single-line journey with one leg', () => {
    const plans = journeysAt('khapri', 'sitabuldi', at, 5)
    expect(plans.length).toBeGreaterThan(0)
    const plan = plans[0]
    expect(plan.legs.length).toBe(1)
    expect(plan.legs[0].from).toBe('khapri')
    expect(plan.legs[0].to).toBe('sitabuldi')
    expect(plan.amount).toBe(fareAmount(plan.km))
  })

  it('routes a cross-line journey with two legs via the interchange', () => {
    const plans = journeysAt('khapri', 'prajapati-nagar', at, 1)
    expect(plans.length).toBe(1)
    const legs = plans[0].legs
    expect(legs.length).toBe(2)
    expect(legs[0].line).toBe('orange')
    expect(legs[1].line).toBe('aqua')
    expect(legs[0].to).toBe('sitabuldi')
    expect(legs[1].from).toBe('sitabuldi')
    const changeMs = Date.parse(legs[1].departs) - Date.parse(legs[0].arrives)
    expect(changeMs).toBeGreaterThanOrEqual(3 * 60_000)
  })

  it('respects the requested count', () => {
    expect(journeysAt('khapri', 'sitabuldi', at, 2).length).toBe(2)
    expect(journeysAt('khapri', 'khapri', at, 5)).toEqual([])
    expect(journeysAt('nope', 'sitabuldi', at, 5)).toEqual([])
    expect(journeysAt('khapri', 'nope', at, 5)).toEqual([])
  })

  it('rolls over to the next morning after the last train', () => {
    const late = new Date('2026-06-15T18:00:00Z') // 23:30 India time
    const plans = journeysAt('khapri', 'sitabuldi', late, 5)
    expect(plans.length).toBe(5)
    // The first journey of the next day leaves the line origin at 06:00.
    expect(plans[0].legs[0].trainId).toMatch(/-20260616-0600$/)
    expect(plans[4].legs[0].trainId).toMatch(/-20260616-0640$/)
  })

  it('rolls two-leg journeys over too', () => {
    const late = new Date('2026-06-15T18:00:00Z')
    const plans = journeysAt('khapri', 'prajapati-nagar', late, 2)
    expect(plans.length).toBe(2)
    expect(plans[0].legs.length).toBe(2)
    expect(plans[0].legs[0].trainId).toMatch(/-20260616-0600$/)
  })

  it('only reports routes that exist', () => {
    expect(isRouteable('khapri', 'prajapati-nagar')).toBe(true)
    expect(isRouteable('khapri', 'khapri')).toBe(false)
    expect(isRouteable('nope', 'khapri')).toBe(false)
    expect(isRouteable('khapri', 'nope')).toBe(false)
  })
})