import { useState, type FormEvent } from 'react';
import { AtSign } from 'lucide-react';
import { normalizeLogin } from '../types';

interface ClaimLoginModalProps {
  defaultName: string;
  onClaim: (login: string, displayName: string) => Promise<void>;
}

export function ClaimLoginModal({ defaultName, onClaim }: ClaimLoginModalProps) {
  const [login, setLogin] = useState('');
  const [displayName, setDisplayName] = useState(defaultName);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onClaim(normalizeLogin(login), displayName.trim() || normalizeLogin(login));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить логин.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[950] bg-ink/60 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-surface border border-line rounded-3xl p-6 sm:p-8 space-y-5"
      >
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-ink font-bold text-xl">
            <AtSign className="w-5 h-5 text-signal" />
            Придумайте свой логин
          </div>
          <p className="text-sm text-muted leading-relaxed">
            По этому логину другие пользователи смогут найти вас и отправить заявку в контакты.
          </p>
        </div>

        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">Имя</label>
          <input
            type="text"
            maxLength={80}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Ваше имя"
            className="w-full h-11 px-3.5 rounded-xl bg-canvas border border-line text-sm text-ink focus:outline-none focus:border-ink"
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">Уникальный логин</label>
          <input
            type="text"
            autoCapitalize="none"
            maxLength={24}
            value={login}
            onChange={(e) => setLogin(e.target.value.replace(/[^a-zA-Z0-9_@]/g, ''))}
            placeholder="ivan_99"
            className="w-full h-11 px-3.5 rounded-xl bg-canvas border border-line text-sm text-ink font-mono focus:outline-none focus:border-ink"
          />
          <p className="text-xs text-muted mt-1.5">
            3–24 символа: строчные латинские буквы, цифры и подчёркивание (_).
          </p>
        </div>

        {error && <p className="text-sm font-semibold text-signal">{error}</p>}

        <button
          type="submit"
          disabled={saving || login.trim().length < 3}
          className="w-full h-12 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 disabled:opacity-50 transition-colors cursor-pointer"
        >
          {saving ? 'Сохранение...' : 'Сохранить логин и продолжить'}
        </button>
      </form>
    </div>
  );
}
