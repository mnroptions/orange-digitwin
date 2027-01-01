/** The Orange DigiTwin logo mark: an orange fruit with the two metro lines crossing it. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="Orange DigiTwin logo">
      <circle cx="24" cy="27" r="17" fill="#f97316" />
      <path d="M24 10 C26 5, 31 3.5, 34.5 5 C33 9.5, 28.5 11.5, 24 10.5 Z" fill="#4ade80" />
      <path d="M9 33 L39 21" stroke="#06b6d4" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M9 21 L39 33" stroke="#fde68a" strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  )
}