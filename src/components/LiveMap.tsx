import { useEffect, useRef, useState } from 'react';
import { Crosshair, ExternalLink, MapPin, Navigation } from 'lucide-react';
import { formatCoords } from '../services/sosService';

interface LiveMapProps {
  lat: number;
  lng: number;
  accuracy: number;
  trail: Array<{ lat: number; lng: number }>;
  isAlertActive: boolean;
  label: string;
  heightClass?: string;
}

interface YMapsMap {
  geoObjects: { add: (obj: unknown) => void };
  setCenter: (center: [number, number], zoom?: number, opts?: Record<string, unknown>) => void;
  panTo: (center: [number, number], opts?: Record<string, unknown>) => void;
  getZoom: () => number;
  events: { add: (name: string, handler: () => void) => void };
  destroy: () => void;
}

interface YMapsGeoObject {
  geometry: {
    setCoordinates: (coords: unknown) => void;
    setRadius?: (radius: number) => void;
  };
  properties: {
    set: (key: string, value: unknown) => void;
  };
  options: {
    set: (key: string, value: unknown) => void;
  };
}

interface YMapsNamespace {
  ready: (cb: () => void) => void;
  Map: new (container: HTMLElement, state: Record<string, unknown>, options?: Record<string, unknown>) => YMapsMap;
  Placemark: new (
    coords: [number, number],
    properties: Record<string, unknown>,
    options?: Record<string, unknown>
  ) => YMapsGeoObject;
  Circle: new (
    geometry: [[number, number], number],
    properties: Record<string, unknown>,
    options?: Record<string, unknown>
  ) => YMapsGeoObject;
  Polyline: new (
    geometry: Array<[number, number]>,
    properties: Record<string, unknown>,
    options?: Record<string, unknown>
  ) => YMapsGeoObject;
  templateLayoutFactory: {
    createClass: (template: string) => unknown;
  };
}

declare global {
  interface Window {
    ymaps?: YMapsNamespace;
  }
}

let ymapsLoaderPromise: Promise<YMapsNamespace> | null = null;

function loadYandexMaps(apiKey: string): Promise<YMapsNamespace> {
  if (window.ymaps) {
    return new Promise((resolve) => {
      window.ymaps!.ready(() => resolve(window.ymaps!));
    });
  }
  if (ymapsLoaderPromise) return ymapsLoaderPromise;

  ymapsLoaderPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://api-maps.yandex.ru/2.1/?apikey=${encodeURIComponent(apiKey)}&lang=ru_RU`;
    script.async = true;
    script.onload = () => {
      if (!window.ymaps) {
        ymapsLoaderPromise = null;
        reject(new Error('Yandex Maps SDK did not initialize'));
        return;
      }
      window.ymaps.ready(() => resolve(window.ymaps!));
    };
    script.onerror = () => {
      ymapsLoaderPromise = null;
      reject(new Error('Failed to load Yandex Maps SDK'));
    };
    document.head.appendChild(script);
  });

  return ymapsLoaderPromise;
}

function buildMarkerTemplate(isAlertActive: boolean): string {
  if (isAlertActive) {
    return `<div style="position:relative;width:30px;height:30px;transform:translate(-15px,-15px);display:flex;align-items:center;justify-content:center;">
      <div class="animate-beacon-ring" style="position:absolute;inset:0;border-radius:9999px;background:rgba(217,45,32,0.45);"></div>
      <div style="width:16px;height:16px;border-radius:9999px;background:#D92D20;border:3px solid #FFFFFF;box-shadow:0 4px 12px rgba(217,45,32,0.45);position:relative;z-index:2;"></div>
    </div>`;
  }
  return `<div style="width:18px;height:18px;transform:translate(-9px,-9px);border-radius:9999px;background:#141517;border:3px solid #FFFFFF;box-shadow:0 4px 12px rgba(20,21,23,0.35);"></div>`;
}

export function LiveMap({
  lat,
  lng,
  accuracy,
  trail,
  isAlertActive,
  label,
  heightClass = 'h-[420px] lg:h-[560px]',
}: LiveMapProps) {
  const apiKey = (import.meta.env.VITE_YANDEX_MAPS_API_KEY as string | undefined)?.trim() || '';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<YMapsMap | null>(null);
  const ymapsRef = useRef<YMapsNamespace | null>(null);
  const markerRef = useRef<YMapsGeoObject | null>(null);
  const circleRef = useRef<YMapsGeoObject | null>(null);
  const polylineRef = useRef<YMapsGeoObject | null>(null);
  const [follow, setFollow] = useState(true);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing_key' | 'error'>(
    apiKey ? 'loading' : 'missing_key'
  );

  const yandexExternalUrl = `https://yandex.ru/maps/?pt=${lng.toFixed(6)},${lat.toFixed(6)}&z=16&l=map`;

  useEffect(() => {
    if (!apiKey) {
      setStatus('missing_key');
      return;
    }

    let cancelled = false;
    setStatus('loading');

    loadYandexMaps(apiKey)
      .then((ymaps) => {
        if (cancelled || !containerRef.current) return;
        ymapsRef.current = ymaps;

        const color = isAlertActive ? '#D92D20' : '#141517';
        const map = new ymaps.Map(
          containerRef.current,
          {
            center: [lat, lng],
            zoom: 16,
            controls: ['zoomControl', 'typeSelector'],
          },
          {
            suppressMapOpenBlock: true,
          }
        );

        map.events.add('actionbegin', () => {
          setFollow(false);
        });

        const iconLayout = ymaps.templateLayoutFactory.createClass(
          buildMarkerTemplate(isAlertActive)
        );

        const circle = new ymaps.Circle(
          [[lat, lng], Math.max(12, Math.min(accuracy || 25, 2500))],
          {},
          {
            fillColor: isAlertActive ? '#D92D201A' : '#14151714',
            strokeColor: color,
            strokeOpacity: 0.7,
            strokeWidth: 1.5,
          }
        );

        const initialTrail: Array<[number, number]> =
          trail.length > 0 ? trail.map((p) => [p.lat, p.lng]) : [[lat, lng]];

        const polyline = new ymaps.Polyline(
          initialTrail,
          {},
          {
            strokeColor: color,
            strokeOpacity: 0.8,
            strokeWidth: 4,
          }
        );

        const marker = new ymaps.Placemark(
          [lat, lng],
          {
            hintContent: label,
            balloonContent: `<div style="font-family:Manrope,sans-serif;font-weight:600;font-size:13px;color:#141517;">${label}</div>`,
          },
          {
            iconLayout,
            zIndex: 1000,
          }
        );

        map.geoObjects.add(circle);
        map.geoObjects.add(polyline);
        map.geoObjects.add(marker);

        mapRef.current = map;
        circleRef.current = circle;
        polylineRef.current = polyline;
        markerRef.current = marker;
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });

    return () => {
      cancelled = true;
      mapRef.current?.destroy();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
      polylineRef.current = null;
    };
    // Initialize Yandex Map once per API key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);

  useEffect(() => {
    const map = mapRef.current;
    const ymaps = ymapsRef.current;
    const marker = markerRef.current;
    const circle = circleRef.current;
    const polyline = polylineRef.current;
    if (!map || !ymaps || !marker || !circle || !polyline) return;

    const color = isAlertActive ? '#D92D20' : '#141517';
    const iconLayout = ymaps.templateLayoutFactory.createClass(buildMarkerTemplate(isAlertActive));

    marker.geometry.setCoordinates([lat, lng]);
    marker.options.set('iconLayout', iconLayout);
    marker.properties.set('hintContent', label);
    marker.properties.set(
      'balloonContent',
      `<div style="font-family:Manrope,sans-serif;font-weight:600;font-size:13px;color:#141517;">${label}</div>`
    );

    circle.geometry.setCoordinates([lat, lng]);
    circle.geometry.setRadius?.(Math.max(12, Math.min(accuracy || 25, 2500)));
    circle.options.set('strokeColor', color);
    circle.options.set('fillColor', isAlertActive ? '#D92D201A' : '#14151714');

    const coords: Array<[number, number]> =
      trail.length > 0 ? trail.map((p) => [p.lat, p.lng]) : [[lat, lng]];
    polyline.geometry.setCoordinates(coords);
    polyline.options.set('strokeColor', color);

    if (follow) {
      map.panTo([lat, lng], { flying: false, duration: 400 });
    }
  }, [lat, lng, accuracy, trail, isAlertActive, label, follow]);

  const handleRecenter = () => {
    setFollow(true);
    mapRef.current?.setCenter([lat, lng], Math.max(mapRef.current.getZoom(), 16), {
      duration: 300,
    });
  };

  if (status === 'missing_key' || status === 'error') {
    return (
      <div
        className={`relative w-full ${heightClass} rounded-3xl overflow-hidden border border-line bg-surface flex items-center justify-center p-6 sm:p-10`}
      >
        <div className="max-w-md text-center space-y-4">
          <div
            className={`w-14 h-14 rounded-2xl mx-auto flex items-center justify-center ${
              isAlertActive ? 'bg-red-50 text-signal' : 'bg-canvas text-ink'
            }`}
          >
            <MapPin className="w-7 h-7" />
          </div>

          <div>
            <h3 className="text-xl font-bold text-ink">
              {status === 'missing_key'
                ? 'Подключите ключ Яндекс.Карт'
                : 'Не удалось загрузить Яндекс.Карты'}
            </h3>
            <p className="text-sm text-muted mt-2 leading-relaxed">
              {status === 'missing_key'
                ? 'Добавьте секрет VITE_YANDEX_MAPS_API_KEY (получить бесплатно можно в кабинете разработчика Яндекс: «JavaScript API и HTTP Геокодер») и перезагрузите приложение.'
                : 'Проверьте правильность ключа VITE_YANDEX_MAPS_API_KEY и разрешённые домены (HTTP Referer) в кабинете разработчика Яндекса.'}
            </p>
          </div>

          <div className="bg-canvas rounded-2xl px-4 py-3 text-sm font-mono font-semibold text-ink tabular-nums">
            {formatCoords(lat, lng)}
            <span className="text-muted font-sans font-medium ml-2">
              ±{Math.round(accuracy)} м · точек: {Math.max(1, trail.length)}
            </span>
          </div>

          <a
            href={yandexExternalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4" />
            Открыть точку в Яндекс.Картах
          </a>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full ${heightClass} rounded-3xl overflow-hidden border border-line bg-surface`}
    >
      <div ref={containerRef} className="w-full h-full" />

      {status === 'loading' && (
        <div className="absolute inset-0 bg-canvas/80 flex items-center justify-center text-sm font-semibold text-muted">
          Загрузка Яндекс.Карт...
        </div>
      )}

      <div className="absolute top-4 left-4 z-10 flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={handleRecenter}
          className={`inline-flex items-center gap-2 h-10 px-4 rounded-xl text-sm font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            follow
              ? 'bg-ink text-white border-ink'
              : 'bg-white/95 text-ink border-line hover:bg-white'
          }`}
        >
          {follow ? <Navigation className="w-4 h-4" /> : <Crosshair className="w-4 h-4" />}
          {follow ? 'Слежение включено' : 'Найти маяк'}
        </button>

        <a
          href={yandexExternalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-white/95 text-ink border border-line hover:bg-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <ExternalLink className="w-4 h-4" />
          Яндекс.Карты
        </a>
      </div>
    </div>
  );
}
