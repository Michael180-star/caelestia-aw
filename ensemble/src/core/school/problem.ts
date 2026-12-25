import type { FeedProblem } from '../types'

export class FeedError extends Error {
  constructor(
    readonly reason: FeedProblem,
    detail = '',
  ) {
    super(detail || reason)
  }
}
