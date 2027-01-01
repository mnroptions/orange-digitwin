import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { MoreHorizontal } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  Icon: LucideIcon
}

/**
 * The phone "More" menu: every navigation item that does not fit in the
 * bottom bar. Escape, a tap outside the sheet, or navigating to another page
 * closes it; Escape returns focus to the button that opened it.
 */
export function MoreMenu({ items }: { items: NavItem[] }) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const location = useLocation()

  useEffect(() => {
    setOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open])

  useEffect(() => {
    if (open) panelRef.current?.focus()
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label="More menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${
          open ? 'text-accent-text' : 'text-ink-soft'
        }`}
      >
        <MoreHorizontal size={20} aria-hidden="true" />
        More
      </button>
      {open && (
        <div
          ref={panelRef}
          tabIndex={-1}
          className="sheet-up fixed inset-x-0 bottom-[calc(3.25rem+env(safe-area-inset-bottom))] z-30 rounded-t-2xl border border-border bg-surface focus:outline-none"
        >
          <nav aria-label="More">
            <ul className="py-1">
              {items.map(({ to, label, Icon }) => (
                <li key={to}>
                  <Link
                    to={to}
                    className="flex items-center gap-3 px-4 py-3 text-sm font-medium text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
                  >
                    <Icon size={18} aria-hidden="true" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      )}
    </>
  )
}