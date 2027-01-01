import { useEffect, useRef, useState, type ReactNode } from 'react'
import { clsx } from 'clsx'

interface RevealProps {
  children: ReactNode
  className?: string
}

/**
 * Fades its content in when the block scrolls into view. Environments without
 * IntersectionObserver (tests, very old browsers) show the content immediately, and
 * the matching CSS keeps everything static under prefers-reduced-motion.
 */
export function Reveal({ children, className }: RevealProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (el === null || typeof IntersectionObserver === 'undefined') {
      setShown(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShown(true)
          io.disconnect()
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <div ref={ref} className={clsx('reveal', shown && 'reveal-in', className)}>
      {children}
    </div>
  )
}