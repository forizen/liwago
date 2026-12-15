import QRCode from 'qrcode'
import { useMemo } from 'react'

/**
 * A QR code as one SVG path: dark modules on white, with the quiet zone scanners need. Always black on
 * white, also in the dark theme — a cashier's camera reads that best.
 */
export function QrCode({ value, label, className = '' }: { value: string; label: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' })
    const commands: string[] = []
    for (let row = 0; row < modules.size; row++) {
      for (let column = 0; column < modules.size; column++) {
        if (modules.get(row, column)) commands.push(`M${column} ${row}h1v1h-1z`)
      }
    }
    return { size: modules.size, path: commands.join('') }
  }, [value])

  const quiet = 4
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-quiet} ${-quiet} ${size + quiet * 2} ${size + quiet * 2}`}
      shapeRendering="crispEdges"
      className={`block bg-white ${className}`}
    >
      <path d={path} fill="#000" />
    </svg>
  )
}
