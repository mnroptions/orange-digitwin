/** A migration: a version and a list of SQL statements. The runner executes every
 * statement one by one, outside of a transaction, because a continuous aggregate
 * cannot be created inside a transaction block. All statements must be idempotent. */
export interface Migration {
  version: string
  name: string
  statements: string[]
}