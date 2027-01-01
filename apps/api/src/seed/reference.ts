import type { Queryable } from '../db/client'
import { DEFAULT_SETTINGS, getStationLineEntries, getSites, getStations } from '@twin/shared'
import { insertRows } from './bulk'

/** Seeds stations, sites and the default settings row. */
export async function seedReference(pool: Queryable): Promise<void> {
  const stationRows: [string, string, string, string[], number, number, string, string, boolean][] = []
  for (const station of getStations()) {
    const entry = getStationLineEntries(station.id)[0]
    stationRows.push([
      station.id,
      station.name,
      station.nameMr,
      station.lines,
      station.x,
      station.y,
      entry?.opened ?? '',
      entry?.layout ?? '',
      station.interchange,
    ])
  }
  await insertRows(pool, 'stations', ['id', 'name', 'name_mr', 'lines', 'x', 'y', 'opened', 'layout', 'interchange'], stationRows)

  const siteRows: [string, string, number, number][] = getSites().map((site) => [site.id, site.name, site.x, site.y])
  await insertRows(pool, 'sites', ['id', 'name', 'x', 'y'], siteRows)

  await pool.query(
    `INSERT INTO settings (id, passengers_high, power_high, pm25_high, traffic_high, tickets_per_train, updated_at)
     VALUES (true, $1, $2, $3, $4, $5, now())
     ON CONFLICT (id) DO UPDATE SET
       passengers_high = EXCLUDED.passengers_high,
       power_high = EXCLUDED.power_high,
       pm25_high = EXCLUDED.pm25_high,
       traffic_high = EXCLUDED.traffic_high,
       tickets_per_train = EXCLUDED.tickets_per_train,
       updated_at = now()`,
    [DEFAULT_SETTINGS.passengersHigh, DEFAULT_SETTINGS.powerHigh, DEFAULT_SETTINGS.pm25High, DEFAULT_SETTINGS.trafficHigh, DEFAULT_SETTINGS.ticketsPerTrain],
  )
}