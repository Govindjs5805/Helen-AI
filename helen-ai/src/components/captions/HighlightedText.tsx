import { findKeywordMatches, splitCaptionHighlights } from '@/services/captionBuffer'

interface HighlightedTextProps {
  text: string
  keywords: readonly string[]
}

/**
 * Renders caption text with keyword hits marked by a solid background and an
 * underline, so the highlight never depends on colour alone.
 */
export function HighlightedText({ text, keywords }: HighlightedTextProps) {
  if (keywords.length === 0) return <>{text}</>
  const segments = splitCaptionHighlights(text, findKeywordMatches(text, keywords))
  return (
    <>
      {segments.map((segment, index) =>
        segment.isMatch ? (
          <mark
            key={`${index}-${segment.text}`}
            className="rounded-sm bg-yellow-300 px-0.5 text-black underline decoration-2 underline-offset-2"
          >
            {segment.text}
          </mark>
        ) : (
          <span key={`${index}-${segment.text}`}>{segment.text}</span>
        )
      )}
    </>
  )
}
