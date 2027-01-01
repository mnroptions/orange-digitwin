import { getLine, type LineId } from '@twin/shared'
import { Badge } from './Badge'

/** Coloured dot for a metro line, matching the line colours on the map. */
export function LineDot({ line }: { line: LineId }) {
  const color = getLine(line)?.color ?? 'currentColor'
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
    />
  )
}

/** "Orange Line" / "Aqua Line" chips with the line colour dot. */
export function LineBadges({ lines }: { lines: LineId[] }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {lines.map((line) => (
        <Badge key={line}>
          <LineDot line={line} />
          {line === 'orange' ? 'Orange Line' : 'Aqua Line'}
        </Badge>
      ))}
    </span>
  )
}