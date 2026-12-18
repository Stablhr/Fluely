/** Soft blurred shapes behind a landing panel, like clouds in a pale sky. */
export default function Clouds({className = ''}: {className?: string}) {
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <span className="absolute -left-24 top-10 h-56 w-[28rem] rounded-full bg-white/70 blur-3xl dark:bg-white/[0.04]" />
      <span className="absolute -right-20 top-1/3 h-64 w-[30rem] rounded-full bg-white/60 blur-3xl dark:bg-white/[0.03]" />
      <span className="absolute bottom-0 left-1/3 h-48 w-[26rem] rounded-full bg-white/50 blur-3xl dark:bg-white/[0.03]" />
    </div>
  );
}
