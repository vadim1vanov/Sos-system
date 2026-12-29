import { useEffect, useRef, useState } from 'react';
import { Check, CheckCheck, Mic, Pause, Play } from 'lucide-react';
import {
  formatDurationSec,
  formatTimeShort,
  markAudioChunkListened,
  subscribeChunkReads,
} from '../services/sosService';
import type { AudioChunk, AudioReadReceipt, UserProfile } from '../types';

interface AudioBubbleProps {
  chunk: AudioChunk;
  alertId: string;
  me: UserProfile;
  isOwnerView: boolean;
}

function AudioBubble({ chunk, alertId, me, isOwnerView }: AudioBubbleProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [reads, setReads] = useState<AudioReadReceipt[]>([]);

  useEffect(() => {
    const unsub = subscribeChunkReads(alertId, chunk.id, isOwnerView, me.ownerId, setReads);
    return unsub;
  }, [alertId, chunk.id, isOwnerView, me.ownerId]);

  const listenedByMe = reads.some((r) => r.readerUid === me.ownerId);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      return;
    }
    el.play().catch(() => {});
    if (!isOwnerView && !listenedByMe) {
      markAudioChunkListened(alertId, chunk.id, me).catch(() => {});
    }
  };

  return (
    <div
      className={`rounded-2xl p-4 border transition-colors ${
        isOwnerView
          ? 'bg-canvas border-line'
          : listenedByMe
          ? 'bg-surface border-line'
          : 'bg-red-50/70 border-red-200'
      }`}
    >
      <audio
        ref={audioRef}
        src={chunk.audioData}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(100);
          if (!isOwnerView && !listenedByMe) {
            markAudioChunkListened(alertId, chunk.id, me).catch(() => {});
          }
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setCurrentSec(Math.floor(el.currentTime));
          if (el.duration && Number.isFinite(el.duration)) {
            setProgress(Math.min(100, (el.currentTime / el.duration) * 100));
          }
        }}
      />

      <div className="flex items-center gap-3.5">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'Пауза' : 'Воспроизвести'}
          className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
            isOwnerView
              ? 'bg-ink text-white hover:bg-ink/90'
              : listenedByMe
              ? 'bg-ink text-white hover:bg-ink/90'
              : 'bg-signal text-white hover:bg-signal-dark'
          }`}
        >
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-sm font-bold text-ink truncate">
              Аудио #{chunk.chunkIndex}
            </span>
            <span className="text-xs font-mono text-muted tabular-nums shrink-0">
              {formatDurationSec(playing ? currentSec : chunk.durationSec)}
            </span>
          </div>

          <div className="w-full h-1.5 rounded-full bg-line overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                isOwnerView || listenedByMe ? 'bg-ink' : 'bg-signal'
              }`}
              style={{ width: `${progress}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 mt-2 text-xs">
            <span className="text-muted font-mono tabular-nums">
              {formatTimeShort(chunk.recordedAt?.toMillis())}
            </span>

            {isOwnerView ? (
              <span className="inline-flex items-center gap-1 font-semibold text-muted">
                {reads.length > 0 ? (
                  <>
                    <CheckCheck className="w-3.5 h-3.5 text-safe" />
                    <span className="text-safe">Прослушано: {reads.length}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Отправлено
                  </>
                )}
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  listenedByMe ? 'text-safe' : 'text-signal'
                }`}
              >
                {listenedByMe ? (
                  <>
                    <CheckCheck className="w-3.5 h-3.5" />
                    Прослушано
                  </>
                ) : (
                  <>
                    <span className="w-2 h-2 rounded-full bg-signal" />
                    Не прослушано
                  </>
                )}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface AudioHistoryProps {
  alertId: string;
  chunks: AudioChunk[];
  me: UserProfile;
  isOwnerView: boolean;
  isRecordingNow?: boolean;
  recordingElapsedSec?: number;
  onForceSendCurrent?: () => void;
}

export function AudioHistory({
  alertId,
  chunks,
  me,
  isOwnerView,
  isRecordingNow = false,
  recordingElapsedSec = 0,
  onForceSendCurrent,
}: AudioHistoryProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-base font-bold text-ink">
          <Mic className={`w-4 h-4 ${isRecordingNow ? 'text-signal' : 'text-muted'}`} />
          История аудиосообщений
        </div>
        <span className="text-xs text-muted font-mono tabular-nums">
          {chunks.length} шт.
        </span>
      </div>

      {isRecordingNow && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-red-50 border border-red-200 rounded-2xl p-3.5">
          <div className="text-xs sm:text-sm font-semibold text-signal tabular-nums">
            Идёт запись фрагмента: {formatDurationSec(recordingElapsedSec)} / 01:00
          </div>
          {onForceSendCurrent && (
            <button
              type="button"
              onClick={onForceSendCurrent}
              className="h-9 px-3.5 rounded-xl bg-signal text-white text-xs font-semibold hover:bg-signal-dark transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Отправить сейчас
            </button>
          )}
        </div>
      )}

      {chunks.length === 0 ? (
        <div className="rounded-2xl bg-canvas border border-line p-5 text-center text-sm text-muted leading-relaxed">
          {isRecordingNow
            ? 'Первый минутный фрагмент записывается и отправится автоматически через минуту.'
            : 'Аудиосообщений пока нет.'}
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
          {chunks.map((chunk) => (
            <AudioBubble
              key={chunk.id}
              chunk={chunk}
              alertId={alertId}
              me={me}
              isOwnerView={isOwnerView}
            />
          ))}
        </div>
      )}
    </div>
  );
}
