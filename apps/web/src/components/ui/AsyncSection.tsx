import type { ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { describeError } from '../../lib/api'
import { ErrorState, LoadingState } from './States'

interface AsyncSectionProps<T> {
  query: UseQueryResult<T>
  children: (data: T) => ReactNode
}

/** Renders loading skeletons or an error card around a query result. */
export function AsyncSection<T>({ query, children }: AsyncSectionProps<T>) {
  if (query.isError) {
    return <ErrorState message={describeError(query.error)} onRetry={() => void query.refetch()} />
  }
  if (query.data === undefined) return <LoadingState rows={3} />
  return <>{children(query.data)}</>
}