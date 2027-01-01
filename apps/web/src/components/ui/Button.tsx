import { clsx } from 'clsx'
import type { ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md'

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-strong',
  secondary: 'border border-border-strong bg-surface text-ink hover:bg-surface-2',
  ghost: 'text-ink-soft hover:bg-surface-2 hover:text-ink',
  // Soft fill keeps the label at AA contrast in both colour modes.
  danger: 'border border-danger bg-danger-soft text-danger hover:bg-danger hover:text-on-accent',
}

const sizes: Record<Size, string> = {
  // On phones every target stays at least 44px tall; desktop keeps the compact row.
  sm: 'h-11 px-3 text-sm md:h-9',
  // md is 44px tall — the minimum comfortable touch target.
  md: 'h-11 px-4 text-sm',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
}

export function Button({ variant = 'primary', size = 'md', className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={clsx(
        // Disabled keeps a readable label: ink-soft on surface-2 stays legible in both modes.
        'inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-ink-soft',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  )
}