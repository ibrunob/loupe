/** "Loupe" with its o drawn as the lens. */
export function Wordmark({ className = "text-xl" }: { className?: string }) {
  return (
    <span className={`inline-flex items-baseline font-display font-bold tracking-tight text-ink ${className}`}>
      L
      <svg viewBox="0 0 20 20" className="mx-[0.02em] inline-block h-[0.62em] w-[0.62em] self-center translate-y-[0.08em]" aria-hidden>
        <circle cx="10" cy="10" r="7.2" fill="var(--color-lens-wash)" stroke="var(--color-lens)" strokeWidth="3.2" />
        <circle cx="10" cy="10" r="9.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
      upe
    </span>
  );
}
