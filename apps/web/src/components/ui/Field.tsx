import { clsx } from 'clsx'
import type { InputHTMLAttributes, SelectHTMLAttributes } from 'react'

const controlClass =
  'h-11 w-full rounded-lg border bg-surface px-3 text-ink placeholder:text-ink-faint disabled:opacity-60'

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  id: string
  error?: string | null
}

/** Labelled text input with visible label, focus ring and inline error. */
export function TextField({ label, id, error, className, ...props }: TextFieldProps) {
  return (
    <div className={clsx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={clsx(controlClass, error ? 'border-danger' : 'border-border-strong')}
        {...props}
      />
      {error !== undefined && error !== null && (
        <p id={`${id}-error`} role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string
  id: string
  error?: string | null
}

/** Labelled select; options are passed as children. */
export function SelectField({ label, id, error, className, ...props }: SelectFieldProps) {
  return (
    <div className={clsx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        className={clsx(controlClass, 'cursor-pointer', error ? 'border-danger' : 'border-border-strong')}
        {...props}
      />
      {error !== undefined && error !== null && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}