import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

let ReviewQueueFeedback: typeof import('./AdminVerification').ReviewQueueFeedback

beforeAll(async () => {
  vi.stubGlobal('window', {
    location: {
      protocol: 'http:',
      hostname: 'localhost',
    },
  })
  ;({ ReviewQueueFeedback } = await import('./AdminVerification'))
})

afterAll(() => {
  vi.unstubAllGlobals()
})

describe('ReviewQueueFeedback', () => {
  it('renders a loading state', () => {
    const markup = renderToStaticMarkup(
      <ReviewQueueFeedback
        loading
        error=""
        empty={false}
        emptyMessage="No applications."
        loadingMessage="Loading applications…"
      />,
    )
    expect(markup).toContain('role="status"')
    expect(markup).toContain('Loading applications')
  })

  it('renders a recoverable error state', () => {
    const markup = renderToStaticMarkup(
      <ReviewQueueFeedback
        loading={false}
        error="Review permission is required."
        empty={false}
        emptyMessage="No applications."
        loadingMessage="Loading applications…"
      />,
    )
    expect(markup).toContain('role="alert"')
    expect(markup).toContain('Review permission is required.')
  })

  it('renders an empty queue state', () => {
    const markup = renderToStaticMarkup(
      <ReviewQueueFeedback
        loading={false}
        error=""
        empty
        emptyMessage="No applications are awaiting review."
        loadingMessage="Loading applications…"
      />,
    )
    expect(markup).toContain('No applications are awaiting review.')
    expect(markup).toContain('role="status"')
  })
})
