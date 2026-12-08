interface ProgressBarProps {
  /** 0-100 */
  value: number
  /** Accessible name. Without one the bar is decorative and hidden from assistive technology. */
  label?: string
  className?: string
}

export function ProgressBar({ value, label, className = '' }: ProgressBarProps) {
  return (
    <span
      role={label ? 'progressbar' : undefined}
      aria-label={label}
      aria-valuenow={label ? value : undefined}
      aria-hidden={label ? undefined : true}
      className={`block overflow-hidden rounded-full bg-white/10 ${className}`}
    >
      <span
        className="block h-full rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 transition-[width] duration-500 ease-out motion-reduce:transition-none"
        style={{ width: `${value}%` }}
      />
    </span>
  )
}
