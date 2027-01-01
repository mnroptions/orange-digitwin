// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { sortStations } from './Stations'
import type { ApiStation } from '../lib/api'

function station(id: string, name: string, passengers: number | null): ApiStation {
  return { id, name, nameMr: name, lines: ['orange'], x: 0, y: 0, interchange: false, passengers, power_kw: null }
}

describe('sortStations', () => {
  const list = [station('b', 'Bhora', 300), station('a', 'Sitabuldi', 900), station('c', 'Khapri', null)]

  it('orders by passenger count, busiest first', () => {
    expect(sortStations(list, 'busiest').map((s) => s.name)).toEqual(['Sitabuldi', 'Bhora', 'Khapri'])
  })
  it('orders by passenger count, quietest first', () => {
    expect(sortStations(list, 'quietest').map((s) => s.name)).toEqual(['Khapri', 'Bhora', 'Sitabuldi'])
  })
  it('orders alphabetically by name', () => {
    expect(sortStations(list, 'name').map((s) => s.name)).toEqual(['Bhora', 'Khapri', 'Sitabuldi'])
  })
  it('does not mutate the input list', () => {
    const before = list.map((s) => s.id)
    sortStations(list, 'busiest')
    expect(list.map((s) => s.id)).toEqual(before)
  })
})