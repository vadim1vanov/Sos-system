import { useEffect, useState } from 'react';
import { Delete, Lock, X } from 'lucide-react';

interface PinModalProps {
  title: string;
  subtitle: string;
  maxLength?: number;
  error?: string;
  busy?: boolean;
  onSubmit: (pin: string) => void;
  onCancel: () => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];

export function PinModal({
  title,
  subtitle,
  maxLength = 6,
  error,
  busy = false,
  onSubmit,
  onCancel,
}: PinModalProps) {
  const [pin, setPin] = useState('');

  useEffect(() => {
    if (error) {
      setPin('');
    }
  }, [error]);

  const handleDigit = (digit: string) => {
    if (busy || pin.length >= maxLength) return;
    setPin((prev) => prev + digit);
  };

  const handleDelete = () => {
    if (busy) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleConfirm = () => {
    if (busy || pin.length < 4) return;
    onSubmit(pin);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleDelete();
      } else if (e.key === 'Enter' && pin.length >= 4) {
        onSubmit(pin);
      } else if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div
      className="fixed inset-0 z-[900] bg-ink/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full sm:max-w-sm bg-surface rounded-t-3xl sm:rounded-3xl p-6 pb-8 border border-line">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <div className="inline-flex items-center gap-2 text-ink font-bold text-lg">
              <Lock className="w-5 h-5 text-signal" />
              {title}
            </div>
            <p className="text-sm text-muted mt-1">{subtitle}</p>
          </div>
          <button
            onClick={onCancel}
            aria-label="Закрыть"
            className="w-11 h-11 rounded-xl flex items-center justify-center text-muted hover:text-ink hover:bg-canvas transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Masked PIN indicator */}
        <div className="h-14 rounded-2xl bg-canvas flex items-center justify-center gap-3 mb-2">
          {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
            <span
              key={i}
              className={`w-3.5 h-3.5 rounded-full transition-colors ${
                i < pin.length ? 'bg-ink' : 'bg-line'
              }`}
            />
          ))}
        </div>

        <div className="min-h-[24px] text-center mb-4">
          {error && <p className="text-xs font-semibold text-signal">{error}</p>}
        </div>

        {/* Keypad */}
        <div className="grid grid-cols-3 gap-2.5 mb-5">
          {KEYS.map((key, idx) => {
            if (key === '') return <div key={idx} />;
            if (key === 'del') {
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={handleDelete}
                  aria-label="Удалить цифру"
                  className="h-14 rounded-2xl bg-canvas hover:bg-line/70 active:scale-[0.97] transition-all flex items-center justify-center text-ink cursor-pointer"
                >
                  <Delete className="w-5 h-5" />
                </button>
              );
            }
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleDigit(key)}
                className="h-14 rounded-2xl bg-canvas hover:bg-line/70 active:scale-[0.97] transition-all text-xl font-bold text-ink tabular-nums cursor-pointer"
              >
                {key}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={pin.length < 4 || busy}
          onClick={handleConfirm}
          className="w-full h-12 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 disabled:opacity-40 transition-colors cursor-pointer"
        >
          {busy ? 'Проверка...' : 'Подтвердить PIN'}
        </button>
      </div>
    </div>
  );
}
