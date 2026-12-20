const VARIANT_CLASSES = {
  primary:
    'bg-saffron text-parchment shadow-sm hover:bg-saffron-dark active:translate-y-px focus-visible:ring-saffron/50',
  secondary:
    'bg-sand text-ink border border-cream-border hover:bg-[#f0dec0] active:translate-y-px focus-visible:ring-saffron/40',
  outline:
    'bg-parchment text-ink border border-cream-border hover:border-saffron/60 hover:text-saffron-dark focus-visible:ring-saffron/40',
  ghost:
    'bg-transparent text-ink-muted hover:bg-sand/70 hover:text-ink focus-visible:ring-saffron/40',
  danger:
    'bg-terracotta text-parchment hover:bg-[#9c3623] active:translate-y-px focus-visible:ring-terracotta/50',
}

const SIZE_CLASSES = {
  sm: 'px-3.5 py-2 text-xs gap-1.5',
  md: 'px-5 py-2.5 text-sm gap-2',
  lg: 'px-6 py-3.5 text-sm sm:text-base gap-2.5',
}

export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  disabled = false,
  ...props
}) {
  const variantClass = VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary
  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.md

  return (
    <button
      type={type}
      disabled={disabled}
      className={`inline-flex cursor-pointer items-center justify-center rounded-full font-semibold transition-all duration-200 focus:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-55 ${variantClass} ${sizeClass} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}
