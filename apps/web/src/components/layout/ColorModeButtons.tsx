import { Monitor, Moon, Sun } from 'lucide-react'
import { clsx } from 'clsx'
import { useColorMode, type ColorMode } from '../../colormode'

const options: { value: ColorMode; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light colour mode', Icon: Sun },
  { value: 'dark', label: 'Dark colour mode', Icon: Moon },
  { value: 'system', label: 'System colour mode', Icon: Monitor },
]

/** The three colour-mode buttons; the active one is highlighted. */
export function ColorModeButtons({ compact = false }: { compact?: boolean }) {
  const { mode, setMode } = useColorMode()
  return (
    <div className="flex gap-1" role="group" aria-label="Colour mode">
      {options.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => setMode(value)}
          aria-label={label}
          aria-pressed={mode === value}
          className={clsx(
            'flex cursor-pointer items-center justify-center rounded-lg transition-colors',
            // Compact buttons stay ≥44px on phones, compact on desktop.
            compact ? 'h-11 w-11 md:h-9 md:w-9' : 'h-10 w-10',
            mode === value ? 'bg-accent-soft text-accent-text' : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
          )}
        >
          <Icon size={compact ? 16 : 18} aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}