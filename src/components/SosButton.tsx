import { useEffect, useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

interface SosButtonProps {
  holdSeconds: 0 | 1.5 | 3;
  isActive: boolean;
  disabled?: boolean;
  onActivate: () => void;
  onRequestStop: () => void;
}

export function SosButton({
  holdSeconds,
  isActive,
  disabled = false,
  onActivate,
  onRequestStop,
}: SosButtonProps) {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const triggeredRef = useRef(false);

  const stopHold = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHolding(false);
    setProgress(0);
    triggeredRef.current = false;
  };

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const beginHold = () => {
    if (disabled || isActive || holding || holdSeconds === 0) return;
    setHolding(true);
    triggeredRef.current = false;
    startRef.current = performance.now();
    const durationMs = holdSeconds * 1000;

    const step = (now: number) => {
      const pct = Math.min(1, (now - startRef.current) / durationMs);
      setProgress(pct);
      if (pct >= 1) {
        if (!triggeredRef.current) {
          triggeredRef.current = true;
          stopHold();
          onActivate();
        }
        return;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  };

  const radius = 116;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  if (isActive) {
    return (
      <div className="flex flex-col items-center">
        <div className="relative flex items-center justify-center w-64 h-64 sm:w-72 sm:h-72">
          <div className="absolute inset-0 rounded-full bg-signal/20 animate-beacon-ring" />
          <div
            className="absolute inset-0 rounded-full bg-signal/12 animate-beacon-ring"
            style={{ animationDelay: '0.65s' }}
          />
          <button
            type="button"
            onClick={onRequestStop}
            className="relative z-10 w-52 h-52 sm:w-56 sm:h-56 rounded-full bg-signal text-white flex flex-col items-center justify-center shadow-[0_24px_60px_-15px_rgba(217,45,32,0.55)] hover:bg-signal-dark active:scale-[0.97] transition-all cursor-pointer select-none"
          >
            <ShieldAlert className="w-10 h-10 mb-2" />
            <span className="text-3xl font-extrabold tracking-tight">SOS</span>
            <span className="text-sm font-medium text-white/90 mt-1">Остановить (PIN)</span>
          </button>
        </div>
        <p className="text-sm text-muted mt-6 text-center max-w-xs leading-relaxed">
          Идёт передача координат и минутная запись аудио. Остановка возможна только по PIN-коду.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex items-center justify-center w-64 h-64 sm:w-72 sm:h-72">
        {holdSeconds > 0 && (
          <svg
            className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
            viewBox="0 0 260 260"
          >
            <circle cx="130" cy="130" r={radius} fill="none" stroke="#E6E6E2" strokeWidth="6" />
            <circle
              cx="130"
              cy="130"
              r={radius}
              fill="none"
              stroke="#D92D20"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
        )}

        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            if (holdSeconds === 0 && !disabled && !isActive) {
              onActivate();
            }
          }}
          onPointerDown={beginHold}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          onContextMenu={(e) => e.preventDefault()}
          className={`relative z-10 w-52 h-52 sm:w-56 sm:h-56 rounded-full flex flex-col items-center justify-center transition-transform select-none touch-none cursor-pointer ${
            holding
              ? 'bg-signal-dark text-white scale-[0.95]'
              : 'bg-signal text-white hover:bg-signal-dark active:scale-[0.96] shadow-[0_20px_50px_-15px_rgba(217,45,32,0.42)]'
          } disabled:opacity-50 disabled:cursor-not-allowed`}
        >
          <span className="text-5xl font-extrabold tracking-tight leading-none">SOS</span>
          <span className="text-sm font-medium text-white/90 mt-2.5">
            {holdSeconds === 0
              ? 'Нажмите для тревоги'
              : holding
              ? 'Продолжайте держать'
              : `Удерживайте ${String(holdSeconds).replace('.', ',')} с`}
          </span>
        </button>
      </div>

      <p className="text-sm text-muted mt-6 text-center max-w-xs leading-relaxed">
        {holdSeconds === 0
          ? 'Тревога, живые координаты и запись аудио включаются мгновенно одним нажатием.'
          : 'Режим удержания защищает от случайного нажатия. Его можно сменить в «Настройках».'}
      </p>
    </div>
  );
}
