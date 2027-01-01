import { migration001Core } from './001-core'
import { migration002Hypertables } from './002-hypertables'
import { migration003Aggregates } from './003-aggregates'
import { migration004CaggCurrentData } from './004-cagg-current-data'
import { migration005TicketLegsIndex } from './005-ticket-legs-index'
import { migration006ReadingsSourceIndex } from './006-readings-source-index'
import { migration007Ticketing } from './007-ticketing'
import { migration008CaggWindow } from './008-cagg-window'
import { migration009TicketBoughtIndex } from './009-ticket-bought-index'
import { migration010ResetDay } from './010-reset-day'
import type { Migration } from './types'

export type { Migration } from './types'

/** All migrations, in order. */
export const migrations: Migration[] = [
  migration001Core,
  migration002Hypertables,
  migration003Aggregates,
  migration004CaggCurrentData,
  migration005TicketLegsIndex,
  migration006ReadingsSourceIndex,
  migration007Ticketing,
  migration008CaggWindow,
  migration009TicketBoughtIndex,
  migration010ResetDay,
]