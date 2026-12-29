import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  MapPin,
  PhoneIncoming,
  ShieldAlert,
} from 'lucide-react';
import { AudioHistory } from './AudioHistory';
import { LiveMap } from './LiveMap';
import {
  formatCoords,
  formatElapsed,
  formatTimeShort,
  subscribeAlertTrail,
  subscribeAudioChunks,
} from '../services/sosService';
import type { AlertDispatch, AudioChunk, TrailPoint, UserProfile } from '../types';

interface CallsViewProps {
  me: UserProfile;
  dispatches: AlertDispatch[];
  selectedId: string | null;
  onSelect: (dispatchId: string) => void;
  nowMs: number;
  onOpenPreviewCall: () => void;
}

export function CallsView({
  me,
  dispatches,
  selectedId,
  onSelect,
  nowMs,
  onOpenPreviewCall,
}: CallsViewProps) {
  const [showMap, setShowMap] = useState(false);
  const [audioChunks, setAudioChunks] = useState<AudioChunk[]>([]);
  const [trail, setTrail] = useState<TrailPoint[]>([]);
  const [copied, setCopied] = useState(false);

  const selected =
    dispatches.find((d) => d.id === selectedId) || dispatches[0] || null;

  useEffect(() => {
    if (!selected) {
      setAudioChunks([]);
      setTrail([]);
      return;
    }

    const unsubAudio = subscribeAudioChunks(selected.alertId, selected.ownerId, setAudioChunks);
    const unsubTrail = subscribeAlertTrail(selected.alertId, selected.ownerId, setTrail);
    return () => {
      unsubAudio();
      unsubTrail();
    };
  }, [selected?.alertId, selected?.ownerId]);

  const handleCopyCoords = async () => {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(formatCoords(selected.lat, selected.lng));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  if (dispatches.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
            Вызовы тревоги
          </h1>
          <p className="text-sm text-muted mt-1">
            Здесь появляются входящие сигналы, живые координаты и аудиозаписи от ваших контактов.
          </p>
        </div>

        <div className="bg-surface border border-line rounded-3xl p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-canvas text-muted mx-auto flex items-center justify-center">
            <PhoneIncoming className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-ink">Активных вызовов нет</h2>
          <p className="text-sm text-muted max-w-md mx-auto leading-relaxed">
            Когда кто-то из принятых контактов нажмёт SOS, у вас сразу зазвучит тревога и откроется это окно с картой и аудиосообщениями.
          </p>
          <button
            type="button"
            onClick={onOpenPreviewCall}
            className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-red-50 text-signal hover:bg-red-100 text-sm font-semibold transition-colors cursor-pointer"
          >
            <PhoneIncoming className="w-4 h-4" />
            Проверить экран звонка
          </button>
        </div>
      </div>
    );
  }

  const yandexUrl = selected
    ? `https://yandex.ru/maps/?pt=${selected.lng.toFixed(6)},${selected.lat.toFixed(6)}&z=16&l=map`
    : '#';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Call list sidebar */}
      <aside className="lg:col-span-4 bg-surface border border-line rounded-3xl overflow-hidden">
        <div className="px-5 py-4 border-b border-line">
          <h1 className="text-lg font-bold text-ink">Вызовы ({dispatches.length})</h1>
        </div>
        <div className="divide-y divide-line max-h-[560px] overflow-y-auto">
          {dispatches.map((d) => {
            const isSelected = selected?.id === d.id;
            const isLive = d.status !== 'ended';
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => onSelect(d.id)}
                className={`w-full text-left p-4 transition-colors cursor-pointer ${
                  isSelected ? 'bg-red-50/70' : 'hover:bg-canvas/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-ink truncate">{d.ownerName}</span>
                  <span
                    className={`text-xs font-semibold whitespace-nowrap ${
                      isLive ? 'text-signal' : 'text-muted'
                    }`}
                  >
                    {isLive ? 'В эфире' : 'Завершено'}
                  </span>
                </div>
                <div className="text-xs text-muted mt-1 flex items-center gap-2 font-mono tabular-nums">
                  <span>@{d.ownerLogin}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatTimeShort(d.startedAt?.toMillis())}</span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Selected receiver alert window */}
      {selected && (
        <section className="lg:col-span-8 bg-surface border border-line rounded-3xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-ink">
                {selected.ownerName}
              </h2>
              <p className="text-sm text-muted mt-0.5 font-mono tabular-nums">
                @{selected.ownerLogin} ·{' '}
                {selected.status === 'ended'
                  ? 'Тревога завершена'
                  : `В эфире ${formatElapsed(selected.startedAt?.toMillis() ?? nowMs, nowMs)}`}
              </p>
            </div>
            <span
              className={`text-sm font-bold ${
                selected.status === 'ended' ? 'text-muted' : 'text-signal'
              }`}
            >
              {selected.status === 'ended' ? 'Архив' : 'Активная тревога'}
            </span>
          </div>

          {selected.duressTriggered && (
            <div className="flex items-center gap-2 bg-red-50 text-signal rounded-2xl p-3.5 text-sm font-semibold">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              Введён тихий PIN — человек может быть под принуждением
            </div>
          )}

          {/* TWO PRIMARY BUTTONS requested by user */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setShowMap((prev) => !prev)}
              className={`h-13 px-5 rounded-2xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                showMap
                  ? 'bg-ink text-white hover:bg-ink/90'
                  : 'bg-signal text-white hover:bg-signal-dark'
              }`}
            >
              <MapPin className="w-4 h-4" />
              {showMap ? 'Скрыть карту' : 'Посмотреть на карте позицию'}
            </button>

            <a
              href={yandexUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-13 px-5 rounded-2xl bg-canvas border border-line hover:bg-line/60 text-ink text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              Открыть в Яндекс.Картах
            </a>
          </div>

          {/* LIVE COORDINATES DIRECTLY BELOW THE TWO BUTTONS */}
          <div className="bg-canvas border border-line rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-muted mb-1">
                Координаты в реальном времени
              </div>
              <div className="font-mono text-lg font-bold text-ink tabular-nums">
                {formatCoords(selected.lat, selected.lng)}
              </div>
              <div className="text-xs text-muted mt-1 tabular-nums">
                Точность ±{Math.round(selected.accuracy)} м
                {selected.speed !== undefined && ` · ${(selected.speed * 3.6).toFixed(1)} км/ч`}
                {' · Обновлено '}
                {formatTimeShort(selected.updatedAt?.toMillis())}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyCoords}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-surface border border-line text-sm font-semibold text-ink hover:bg-canvas transition-colors shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-safe" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Скопировано' : 'Копировать'}
            </button>
          </div>

          {showMap && (
            <LiveMap
              lat={selected.lat}
              lng={selected.lng}
              accuracy={selected.accuracy}
              trail={trail.map((p) => ({ lat: p.lat, lng: p.lng }))}
              isAlertActive={selected.status !== 'ended'}
              label={`Позиция: ${selected.ownerName}`}
              heightClass="h-[340px] lg:h-[400px]"
            />
          )}

          {/* MESSENGER-STYLE AUDIO HISTORY BELOW COORDINATES */}
          <div className="pt-2 border-t border-line">
            <AudioHistory
              alertId={selected.alertId}
              chunks={audioChunks}
              me={me}
              isOwnerView={false}
            />
          </div>
        </section>
      )}
    </div>
  );
}
