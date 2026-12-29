import { useEffect, useState } from 'react';
import { Check, MapPin, PhoneIncoming, ShieldAlert, Volume2, VolumeX } from 'lucide-react';
import { alarmAudio } from '../lib/alarmAudio';
import { formatCoords, formatElapsed } from '../services/sosService';

interface IncomingCallOverlayProps {
  senderName: string;
  lat: number;
  lng: number;
  accuracy: number;
  startedMs: number;
  duressTriggered: boolean;
  isPreview?: boolean;
  onAcknowledge: () => void;
}

export function IncomingCallOverlay({
  senderName,
  lat,
  lng,
  accuracy,
  startedMs,
  duressTriggered,
  isPreview = false,
  onAcknowledge,
}: IncomingCallOverlayProps) {
  const [soundActive, setSoundActive] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    alarmAudio.start();
    setSoundActive(alarmAudio.isPlaying());

    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      window.clearInterval(timer);
      alarmAudio.stop();
    };
  }, []);

  const handleToggleSound = () => {
    if (soundActive) {
      alarmAudio.stop();
      setSoundActive(false);
    } else {
      alarmAudio.start();
      setSoundActive(alarmAudio.isPlaying());
    }
  };

  const handleOk = () => {
    alarmAudio.stop();
    onAcknowledge();
  };

  return (
    <div
      className="fixed inset-0 z-[1000] bg-signal text-white flex flex-col justify-between px-6 md:px-10 overlay-safe-pad select-none"
      role="alertdialog"
      aria-modal="true"
      aria-label="Входящий звонок тревоги"
    >
      {/* Top row */}
      <div className="flex items-center justify-between gap-4 max-w-xl w-full mx-auto">
        <div className="text-sm font-semibold text-white/90 whitespace-nowrap">
          {isPreview ? 'Проверка экрана звонка' : 'Входящая тревога SOS'}
        </div>
        <button
          onClick={handleToggleSound}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {soundActive ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          {soundActive ? 'Сирена' : 'Включить звук'}
        </button>
      </div>

      {/* Center alarm focal area */}
      <div className="flex flex-col items-center text-center max-w-lg w-full mx-auto my-auto py-8">
        <div className="relative mb-10">
          <div className="absolute -inset-6 rounded-full bg-white/20 animate-beacon-ring" />
          <div
            className="absolute -inset-12 rounded-full bg-white/10 animate-beacon-ring"
            style={{ animationDelay: '0.6s' }}
          />
          <div className="relative w-28 h-28 rounded-full bg-white text-signal flex items-center justify-center animate-alarm-pulse">
            <PhoneIncoming className="w-12 h-12" />
          </div>
        </div>

        <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight mb-3 text-balance">
          {senderName}
        </h1>
        <p className="text-lg md:text-xl font-medium text-white/90 mb-6">
          Экстренный вызов · {formatElapsed(startedMs, nowMs)}
        </p>

        {duressTriggered && (
          <div className="inline-flex items-center gap-2 bg-black/25 rounded-2xl px-4 py-3 text-sm font-semibold mb-6">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            Введён тихий PIN — возможна угроза
          </div>
        )}

        <div className="inline-flex items-center gap-2 text-sm text-white/90 font-mono tabular-nums">
          <MapPin className="w-4 h-4 shrink-0" />
          <span>{formatCoords(lat, lng)}</span>
          <span aria-hidden="true">·</span>
          <span>±{Math.round(accuracy)} м</span>
        </div>
      </div>

      {/* Primary action */}
      <div className="max-w-md w-full mx-auto pb-safe">
        <button
          onClick={handleOk}
          className="w-full h-16 rounded-2xl bg-white text-signal hover:bg-white/95 active:scale-[0.98] transition-all text-lg font-extrabold flex items-center justify-center gap-3 cursor-pointer"
        >
          <Check className="w-6 h-6" />
          ОК — открыть карту
        </button>
        <p className="text-center text-xs text-white/80 mt-3 leading-relaxed">
          Нажмите «ОК», чтобы выключить сигнал и перейти к онлайн-карте в реальном времени
        </p>
      </div>
    </div>
  );
}
