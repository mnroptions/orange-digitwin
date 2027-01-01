import { useMemo } from 'react'
import { renderSVG } from 'uqr'

interface TicketQrProps {
  /** The ticket code, e.g. T4XK2M9Q. */
  code: string
  /** Rendered edge length in pixels. */
  size?: number
}

/**
 * The QR pattern of a ticket code, drawn as an SVG with the `uqr` package.
 * Dark modules on a light surface so it reads in both colour modes. The SVG
 * string is generated locally from the code — no user content reaches it.
 */
export function TicketQr({ code, size = 116 }: { code: string; size?: number }) {
  const svg = useMemo(
    () =>
      renderSVG(`TWIN:${code}`, {
        pixelSize: 4,
        border: 2,
        blackColor: '#14202e',
        whiteColor: '#ffffff',
      }),
    [code],
  )
  return (
    <div
      role="img"
      aria-label={`QR pattern of the ticket code ${code}`}
      className="ticket-qr shrink-0 rounded-lg border border-border bg-white p-1.5"
      style={{ width: size, height: size }}
      // The SVG markup comes from uqr for this component's own code string; it never
      // contains user content, scripts or event attributes.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}