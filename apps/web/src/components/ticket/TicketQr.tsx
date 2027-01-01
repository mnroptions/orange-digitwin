import { useMemo } from 'react'
import { encode } from 'uqr'

interface TicketQrProps {
  /** The ticket code, e.g. T4XK2M9Q. */
  code: string
  /** Rendered edge length in pixels. */
  size?: number
}

/** The two module colours: dark ink on white, readable in both colour modes. */
const DARK = '#14202e'
const LIGHT = '#ffffff'

/** Quiet-zone width around the pattern, in modules. */
const BORDER = 2

/** One of the three corner finder patterns, drawn as its own rings. */
function Finder({ x, y }: { x: number; y: number }) {
  return (
    <g className="qr-finder">
      <rect x={x} y={y} width={7} height={7} fill={DARK} />
      <rect x={x + 1} y={y + 1} width={5} height={5} fill={LIGHT} />
      <rect x={x + 2} y={y + 2} width={3} height={3} fill={DARK} />
    </g>
  )
}

/**
 * The QR pattern of a ticket code, drawn as a real SVG: the three finder
 * patterns as discrete corner shapes and every data module as its own rect,
 * so the pattern is directly visible on the page and reads as a QR code.
 * The code is generated locally from the ticket code — no user content reaches it.
 */
export function TicketQr({ code, size = 116 }: TicketQrProps) {
  const qr = useMemo(() => encode(`TWIN:${code}`, { border: BORDER }), [code])
  const n = qr.size

  // Every dark module except the three finder areas, which the corners draw.
  const modules = useMemo(() => {
    const out: Array<{ x: number; y: number }> = []
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const type = qr.types[y][x]
        // Skip the quiet zone and the finder areas; everything else is drawn.
        if (!qr.data[y][x] || type === 2 || type === -1) continue
        out.push({ x, y })
      }
    }
    return out
  }, [qr, n])

  // The symbol sits inside the quiet zone; the finder patterns anchor its corners.
  const symbol = n - 2 * BORDER

  return (
    <svg
      role="img"
      aria-label={`QR pattern of the ticket code ${code}`}
      viewBox={`0 0 ${n} ${n}`}
      shapeRendering="crispEdges"
      className="ticket-qr shrink-0 rounded-lg border border-border bg-white p-1.5"
      style={{ width: size, height: size }}
    >
      <rect x={0} y={0} width={n} height={n} fill={LIGHT} />
      <Finder x={BORDER} y={BORDER} />
      <Finder x={BORDER + symbol - 8} y={BORDER} />
      <Finder x={BORDER} y={BORDER + symbol - 8} />
      {modules.map(({ x, y }) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={DARK} />
      ))}
    </svg>
  )
}