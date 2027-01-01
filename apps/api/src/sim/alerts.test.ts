import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@twin/shared'
import { alertKey, planAlerts, thresholdFor } from './alerts'

describe('simulator alerts', () => {
  it('identifies a source and metric pair', () => {
    expect(alertKey('khapri', 'passengers')).toBe('khapri|passengers')
    expect(alertKey('khapri', 'passengers')).not.toBe(alertKey('khapri', 'power_kw'))
  })

  it('takes each metric limit from the settings', () => {
    expect(thresholdFor('passengers', DEFAULT_SETTINGS)).toBe(DEFAULT_SETTINGS.passengersHigh)
    expect(thresholdFor('power_kw', DEFAULT_SETTINGS)).toBe(DEFAULT_SETTINGS.powerHigh)
    expect(thresholdFor('pm25', DEFAULT_SETTINGS)).toBe(DEFAULT_SETTINGS.pm25High)
    expect(thresholdFor('traffic', DEFAULT_SETTINGS)).toBe(DEFAULT_SETTINGS.trafficHigh)
  })

  it('plans an alert only above the threshold and only when none is open', () => {
    const open = new Set<string>([alertKey('sitabuldi', 'passengers')])
    const candidates = planAlerts(
      [
        { sourceId: 'khapri', metric: 'passengers', value: DEFAULT_SETTINGS.passengersHigh + 1 },
        { sourceId: 'khapri', metric: 'passengers', value: DEFAULT_SETTINGS.passengersHigh },
        { sourceId: 'khapri', metric: 'passengers', value: DEFAULT_SETTINGS.passengersHigh - 1 },
        { sourceId: 'sitabuldi', metric: 'passengers', value: DEFAULT_SETTINGS.passengersHigh + 100 },
        { sourceId: 'automotive-square', metric: 'power_kw', value: DEFAULT_SETTINGS.powerHigh + 1 },
      ],
      DEFAULT_SETTINGS,
      open,
    )
    expect(candidates).toEqual([
      {
        sourceId: 'khapri',
        metric: 'passengers',
        value: DEFAULT_SETTINGS.passengersHigh + 1,
        threshold: DEFAULT_SETTINGS.passengersHigh,
      },
      {
        sourceId: 'automotive-square',
        metric: 'power_kw',
        value: DEFAULT_SETTINGS.powerHigh + 1,
        threshold: DEFAULT_SETTINGS.powerHigh,
      },
    ])
  })

  it('plans nothing when every reading is quiet or already alerted', () => {
    const open = new Set<string>([alertKey('khapri', 'passengers')])
    const candidates = planAlerts(
      [
        { sourceId: 'khapri', metric: 'passengers', value: DEFAULT_SETTINGS.passengersHigh + 5 },
        { sourceId: 'khapri', metric: 'pm25', value: DEFAULT_SETTINGS.pm25High - 5 },
      ],
      DEFAULT_SETTINGS,
      open,
    )
    expect(candidates).toEqual([])
  })
})