import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

// Six-dot PIN field. A real (hidden) numeric input keeps keyboard, paste and mobile keypads working.
export default function PinDots({ value, onChange, onComplete, disabled, error, autoFocus = true, label = "HR PIN", testid = "hr-pin-input" }) {
  const ref = useRef(null);
  useEffect(() => { if (autoFocus && !disabled) ref.current?.focus(); }, [autoFocus, disabled]);
  useEffect(() => { if (error) ref.current?.focus(); }, [error]);

  const handle = (e) => {
    const v = e.target.value.replace(/\D/g, "").slice(0, 6);
    onChange(v);
    if (v.length === 6) onComplete?.(v);
  };

  return (
    <label className="block cursor-text" onClick={() => ref.current?.focus()}>
      <span className="sr-only">{label}</span>
      <input
        ref={ref} value={value} onChange={handle} disabled={disabled}
        type="password" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6}
        className="sr-only peer" data-testid={testid} aria-invalid={!!error}
      />
      <div className={cn("flex items-center justify-center gap-3 rounded-2xl px-5 py-4 transition-colors",
        "ring-1 ring-white/10 bg-white/[0.04] peer-focus:ring-white/40", error && "animate-[hrshake_.36s_ease-in-out] ring-rose-400/70")}>
        {Array.from({ length: 6 }).map((_, i) => (
          <span key={i} aria-hidden
            className={cn("h-3.5 w-3.5 rounded-full transition-all duration-150",
              i < value.length ? "bg-white scale-100" : "bg-white/15 scale-90",
              i === value.length && !disabled && "ring-2 ring-white/50 ring-offset-2 ring-offset-[#16213E]")} />
        ))}
      </div>
      <style>{`@keyframes hrshake{0%,100%{transform:translateX(0)}20%{transform:translateX(-8px)}40%{transform:translateX(7px)}60%{transform:translateX(-5px)}80%{transform:translateX(3px)}}
      @media (prefers-reduced-motion: reduce){[class*="hrshake"]{animation:none!important}}`}</style>
    </label>
  );
}
