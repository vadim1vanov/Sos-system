import { useState, type FormEvent } from 'react';
import { LogIn, PhoneIncoming, UserPlus } from 'lucide-react';
import { SosButton } from './SosButton';

interface AuthScreenProps {
  busy: boolean;
  onGoogleSignIn: () => Promise<void>;
  onLoginPasswordSubmit: (
    mode: 'login' | 'register',
    login: string,
    password: string,
    displayName: string
  ) => Promise<void>;
  onOpenPreviewCall: () => void;
}

export function AuthScreen({
  busy,
  onGoogleSignIn,
  onLoginPasswordSubmit,
  onOpenPreviewCall,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onLoginPasswordSubmit(mode, login, password, displayName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('operation-not-allowed')) {
        setError('Вход по логину и паролю нужно включить в Firebase Console → Authentication → Email/Password.');
      } else if (msg.includes('invalid-credential') || msg.includes('wrong-password') || msg.includes('user-not-found')) {
        setError('Неверный логин или пароль.');
      } else if (msg.includes('email-already-in-use')) {
        setError('Этот логин уже зарегистрирован. Переключитесь на «Вход».');
      } else {
        setError(msg || 'Не удалось выполнить вход.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center min-h-[calc(100vh-10rem)]">
      <div className="lg:col-span-6 space-y-6">
        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-ink leading-[1.1] text-balance">
          Кнопка SOS, живой звук и карта в реальном времени
        </h1>
        <p className="text-base sm:text-lg text-muted max-w-xl leading-relaxed">
          Одно нажатие запускает экстренный звонок всем подтверждённым контактам, отправляет точную геопозицию и каждую минуту записывает аудио до остановки по PIN-коду.
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={onOpenPreviewCall}
            className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-2xl bg-surface border border-line hover:bg-canvas text-ink text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <PhoneIncoming className="w-4 h-4 text-signal" />
            Проверить экран звонка
          </button>
        </div>

        <div className="hidden lg:flex justify-start pt-4">
          <SosButton
            holdSeconds={0}
            isActive={false}
            disabled={false}
            onActivate={() => {
              const el = document.getElementById('auth-card-login');
              el?.focus();
            }}
            onRequestStop={() => {}}
          />
        </div>
      </div>

      <div className="lg:col-span-6 flex items-center justify-center">
        <div className="w-full max-w-md bg-surface border border-line rounded-3xl p-6 sm:p-8 space-y-5">
          <div className="grid grid-cols-2 gap-1 p-1 bg-canvas rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`h-10 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                mode === 'login' ? 'bg-white text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              Вход
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`h-10 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                mode === 'register' ? 'bg-white text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              Регистрация
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">Имя</label>
                <input
                  type="text"
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Как вас будут видеть контакты"
                  className="w-full h-11 px-3.5 rounded-xl bg-canvas border border-line text-sm text-ink focus:outline-none focus:border-ink"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-ink mb-1.5">Логин</label>
              <input
                id="auth-card-login"
                type="text"
                autoCapitalize="none"
                autoComplete="username"
                maxLength={24}
                value={login}
                onChange={(e) => setLogin(e.target.value.replace(/[^a-zA-Z0-9_@]/g, ''))}
                placeholder="ivan_99"
                className="w-full h-11 px-3.5 rounded-xl bg-canvas border border-line text-sm text-ink font-mono focus:outline-none focus:border-ink"
              />
              {mode === 'register' && (
                <p className="text-xs text-muted mt-1">
                  3–24 символа (латиница, цифры, _). По этому логину вас найдут контакты.
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-semibold text-ink mb-1.5">Пароль</label>
              <input
                type="password"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Минимум 6 символов"
                className="w-full h-11 px-3.5 rounded-xl bg-canvas border border-line text-sm text-ink focus:outline-none focus:border-ink"
              />
            </div>

            {error && <p className="text-xs font-semibold text-signal leading-relaxed">{error}</p>}

            <button
              type="submit"
              disabled={submitting || busy}
              className="w-full h-12 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {mode === 'register' ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
              {submitting
                ? 'Подождите...'
                : mode === 'register'
                ? 'Создать аккаунт'
                : 'Войти по логину'}
            </button>
          </form>

          <div className="flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-line" />
            или
            <span className="h-px flex-1 bg-line" />
          </div>

          <button
            type="button"
            disabled={busy || submitting}
            onClick={onGoogleSignIn}
            className="w-full h-12 rounded-xl bg-surface border border-line hover:bg-canvas text-ink text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <LogIn className="w-4 h-4 text-signal" />
            Войти через Google
          </button>

          <p className="text-xs text-muted text-center leading-relaxed">
            Сессия сохраняется на устройстве, пока вы сами не нажмёте «Выйти».
          </p>
        </div>
      </div>
    </div>
  );
}
