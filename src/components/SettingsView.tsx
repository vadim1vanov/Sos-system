import { useEffect, useState, type FormEvent } from 'react';
import { AtSign, BatteryCharging, Bell, Check, Lock, LogOut, Shield, Smartphone, Volume2 } from 'lucide-react';
import { alarmAudio } from '../lib/alarmAudio';
import { generateSalt, hashPin, isValidPinFormat } from '../lib/crypto';
import {
  getNativeMonitorStatus,
  isNativeApp,
  openFullScreenIntentSettings,
  openNotificationSettings,
  requestBatteryOptimizationExemption,
  scheduleNativeTestAlarm,
  triggerNativePollNow,
  type NativeMonitorStatus,
} from '../lib/nativeBridge';
import type { UserProfile, UserSettings } from '../types';

interface SettingsViewProps {
  profile: UserProfile;
  settings: UserSettings;
  onSaveSettings: (next: {
    pinHash: string;
    pinSalt: string;
    duressPinHash: string;
    holdSeconds: 0 | 1.5 | 3;
    alarmSoundEnabled: boolean;
    updateIntervalSec: 3 | 5 | 10;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function SettingsView({
  profile,
  settings,
  onSaveSettings,
  onSignOut,
}: SettingsViewProps) {
  const [holdSeconds, setHoldSeconds] = useState<0 | 1.5 | 3>(settings.holdSeconds);
  const [updateIntervalSec, setUpdateIntervalSec] = useState<3 | 5 | 10>(
    settings.updateIntervalSec
  );
  const [alarmSoundEnabled, setAlarmSoundEnabled] = useState<boolean>(
    settings.alarmSoundEnabled
  );
  const [newPin, setNewPin] = useState('');
  const [duressPin, setDuressPin] = useState('');
  const [clearDuress, setClearDuress] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [nativeStatus, setNativeStatus] = useState<NativeMonitorStatus | null>(null);
  const [testNotice, setTestNotice] = useState('');
  const nativeMode = isNativeApp();

  useEffect(() => {
    if (!nativeMode) return;
    let active = true;
    const refresh = () => {
      getNativeMonitorStatus()
        .then((s) => {
          if (active && s) setNativeStatus(s);
        })
        .catch(() => {});
    };
    refresh();
    const timer = window.setInterval(refresh, 3000);
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [nativeMode]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');

    if (newPin && !isValidPinFormat(newPin)) {
      setError('Основной PIN должен состоять из 4–6 цифр.');
      return;
    }
    if (duressPin && !isValidPinFormat(duressPin)) {
      setError('Тихий PIN должен состоять из 4–6 цифр.');
      return;
    }
    if (newPin && duressPin && newPin === duressPin) {
      setError('Основной и тихий PIN должны отличаться.');
      return;
    }

    setSaving(true);
    try {
      let pinSalt = settings.pinSalt;
      let pinHash = settings.pinHash;
      let duressPinHash = clearDuress ? '' : settings.duressPinHash;

      if (newPin) {
        if (settings.duressPinHash && !duressPin && !clearDuress) {
          setError('При смене основного PIN укажите также новый тихий PIN или очистите его.');
          setSaving(false);
          return;
        }
        pinSalt = generateSalt();
        pinHash = await hashPin(newPin, pinSalt);
        if (duressPin) {
          duressPinHash = await hashPin(duressPin, pinSalt);
        }
      } else if (duressPin) {
        const candidate = await hashPin(duressPin, pinSalt);
        if (candidate === pinHash) {
          setError('Тихий PIN не может совпадать с основным PIN.');
          setSaving(false);
          return;
        }
        duressPinHash = candidate;
      }

      await onSaveSettings({
        pinHash,
        pinSalt,
        duressPinHash,
        holdSeconds,
        alarmSoundEnabled,
        updateIntervalSec,
      });

      setNewPin('');
      setDuressPin('');
      setClearDuress(false);
      setMessage('Настройки сохранены.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения настроек.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
          Настройки
        </h1>
        <p className="text-sm text-muted mt-1 leading-relaxed">
          PIN по умолчанию: <span className="font-mono font-semibold text-ink">1234</span> · хранится в виде SHA-256 хеша.
        </p>
      </div>

      {/* Account info card */}
      <div className="bg-surface border border-line rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-canvas text-ink flex items-center justify-center shrink-0">
            <AtSign className="w-5 h-5 text-signal" />
          </div>
          <div className="min-w-0">
            <div className="text-base font-bold text-ink truncate">{profile.displayName}</div>
            <div className="text-sm font-mono text-muted">@{profile.login}</div>
          </div>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-canvas hover:bg-red-50 text-ink hover:text-signal text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Выйти из аккаунта
        </button>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface border border-line rounded-3xl p-6 space-y-5">
          <div className="flex items-center gap-2 text-lg font-bold text-ink">
            <Lock className="w-5 h-5 text-signal" />
            PIN-защита
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">
              Новый основной PIN (4–6 цифр)
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Оставьте пустым, чтобы не менять"
              className="w-full h-11 px-3.5 rounded-xl bg-canvas border border-line text-sm text-ink font-mono tracking-widest focus:outline-none focus:border-ink"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">
              Тихий PIN под принуждением
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={duressPin}
              onChange={(e) => {
                setDuressPin(e.target.value.replace(/\D/g, ''));
                setClearDuress(false);
              }}
              placeholder={settings.duressPinHash ? 'Установлен (введите новый)' : 'Не задан'}
              className="w-full h-11 px-3.5 rounded-xl bg-canvas border border-line text-sm text-ink font-mono tracking-widest focus:outline-none focus:border-ink"
            />
            {settings.duressPinHash && (
              <label className="inline-flex items-center gap-2 mt-2.5 text-xs font-medium text-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearDuress}
                  onChange={(e) => setClearDuress(e.target.checked)}
                  className="accent-signal"
                />
                Удалить тихий PIN
              </label>
            )}
          </div>
        </div>

        <div className="bg-surface border border-line rounded-3xl p-6 space-y-5">
          <div className="flex items-center gap-2 text-lg font-bold text-ink">
            <Shield className="w-5 h-5 text-ink" />
            Кнопка SOS и передача
          </div>

          <div>
            <span className="block text-sm font-semibold text-ink mb-2">
              Срабатывание кнопки
            </span>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-canvas rounded-xl">
              {([0, 1.5, 3] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setHoldSeconds(sec)}
                  className={`h-10 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    holdSeconds === sec
                      ? 'bg-white text-ink shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {sec === 0 ? 'Сразу' : `${String(sec).replace('.', ',')} с`}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-sm font-semibold text-ink mb-2">
              Интервал обновления координат
            </span>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-canvas rounded-xl">
              {([3, 5, 10] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setUpdateIntervalSec(sec)}
                  className={`h-10 rounded-lg text-sm font-semibold transition-colors tabular-nums cursor-pointer ${
                    updateIntervalSec === sec
                      ? 'bg-white text-ink shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {sec} с
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-1">
            <label className="flex items-center gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={alarmSoundEnabled}
                onChange={(e) => setAlarmSoundEnabled(e.target.checked)}
                className="w-4 h-4 accent-signal rounded"
              />
              <span className="text-sm font-semibold text-ink">Звук входящей тревоги</span>
            </label>

            <button
              type="button"
              onClick={() => alarmAudio.playShortBeep()}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-canvas text-ink text-sm font-semibold hover:bg-line/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              Тест
            </button>
          </div>
        </div>

        {nativeMode && (
          <div className="lg:col-span-2 bg-surface border border-line rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-lg font-bold text-ink">
                <Smartphone className="w-5 h-5 text-ink" />
                Приём тревоги при закрытом приложении
              </div>
              <span
                className={`text-xs font-semibold ${
                  nativeStatus?.running ? 'text-safe' : 'text-signal'
                }`}
              >
                {nativeStatus?.running ? 'Сервис работает' : 'Сервис остановлен'}
              </span>
            </div>

            {nativeStatus?.lastStatus && (
              <div className="px-3.5 py-2.5 rounded-xl bg-canvas border border-line text-xs font-mono text-muted break-words">
                {nativeStatus.lastStatus}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={async () => {
                  await openNotificationSettings();
                  const next = await getNativeMonitorStatus();
                  if (next) setNativeStatus(next);
                }}
                className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-canvas border border-line text-sm font-semibold text-ink hover:bg-line/60 transition-colors cursor-pointer"
              >
                <Bell className={`w-4 h-4 ${nativeStatus?.notificationsEnabled !== false ? 'text-safe' : 'text-signal'}`} />
                {nativeStatus?.notificationsEnabled === false ? 'Включить уведомления' : 'Уведомления ОК'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await requestBatteryOptimizationExemption();
                  const next = await getNativeMonitorStatus();
                  if (next) setNativeStatus(next);
                }}
                className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-canvas border border-line text-sm font-semibold text-ink hover:bg-line/60 transition-colors cursor-pointer"
              >
                <BatteryCharging className={`w-4 h-4 ${nativeStatus?.ignoringBattery ? 'text-safe' : 'text-signal'}`} />
                {nativeStatus?.ignoringBattery ? 'Батарея ОК' : 'Батарея: разрешить'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await openFullScreenIntentSettings();
                  const next = await getNativeMonitorStatus();
                  if (next) setNativeStatus(next);
                }}
                className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-canvas border border-line text-sm font-semibold text-ink hover:bg-line/60 transition-colors cursor-pointer"
              >
                <Shield className={`w-4 h-4 ${nativeStatus?.canFullScreen !== false ? 'text-safe' : 'text-signal'}`} />
                {nativeStatus?.canFullScreen === false ? 'Поверх блокировки' : 'Блокировка ОК'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={async () => {
                  setTestNotice('');
                  const ok = await scheduleNativeTestAlarm(5);
                  setTestNotice(
                    ok
                      ? 'Смахните приложение прямо сейчас — через 5 секунд должна сработать тревога.'
                      : 'Не удалось запустить тест (обновите APK).'
                  );
                }}
                className="h-10 px-4 rounded-xl bg-signal text-white text-sm font-semibold hover:bg-signal-dark transition-colors cursor-pointer"
              >
                Тест при закрытом (5 с)
              </button>
              <button
                type="button"
                onClick={async () => {
                  await triggerNativePollNow();
                  const next = await getNativeMonitorStatus();
                  if (next) setNativeStatus(next);
                }}
                className="h-10 px-4 rounded-xl bg-canvas border border-line text-ink text-sm font-semibold hover:bg-line/60 transition-colors cursor-pointer"
              >
                Проверить связь
              </button>
            </div>
            {testNotice && <p className="text-xs font-semibold text-ink">{testNotice}</p>}
          </div>
        )}

        <div className="lg:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-h-[24px]">
            {error && <p className="text-sm font-semibold text-signal">{error}</p>}
            {message && (
              <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-safe">
                <Check className="w-4 h-4" />
                {message}
              </p>
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="h-12 px-8 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            {saving ? 'Сохранение...' : 'Сохранить настройки'}
          </button>
        </div>
      </form>
    </div>
  );
}
