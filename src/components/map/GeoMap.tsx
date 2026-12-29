import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapOfficeItem {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  isActive?: boolean;
}

export interface MapEmployeePin {
  id: string;
  label: string;
  sublabel?: string;
  latitude: number;
  longitude: number;
  tone?: 'inside' | 'outside' | 'late' | 'checkout';
  accuracyMeters?: number;
}

interface GeoMapProps {
  offices: MapOfficeItem[];
  pins?: MapEmployeePin[];
  heightClass?: string;
  onSelectCoordinate?: (lat: number, lon: number) => void;
}

function createPinIcon(colorHex: string) {
  return L.divIcon({
    className: 'custom-geo-pin',
    html: `<div style="width:16px;height:16px;border-radius:9999px;background:${colorHex};border:2.5px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.4);"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

function createOfficeIcon() {
  return L.divIcon({
    className: 'custom-office-pin',
    html: `<div style="width:22px;height:22px;border-radius:6px;background:#0f172a;color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.45);">K</div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

export function GeoMap({
  offices,
  pins = [],
  heightClass = 'h-72',
  onSelectCoordinate,
}: GeoMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const defaultCenter: [number, number] =
      offices.length > 0
        ? [offices[0].latitude, offices[0].longitude]
        : [-6.2249, 106.8096];

    const map = L.map(containerRef.current, {
      center: defaultCenter,
      zoom: 16,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const clickHandler = (e: L.LeafletMouseEvent) => {
      if (onSelectCoordinate) {
        onSelectCoordinate(
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6))
        );
      }
    };

    map.on('click', clickHandler);
    return () => {
      map.off('click', clickHandler);
    };
  }, [onSelectCoordinate]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints: Array<[number, number]> = [];

    for (const office of offices) {
      if (!Number.isFinite(office.latitude) || !Number.isFinite(office.longitude)) continue;

      const marker = L.marker([office.latitude, office.longitude], {
        icon: createOfficeIcon(),
      }).bindPopup(
        `<div style="font-size:12px;line-height:1.4"><strong>${office.name}</strong><br/>Radius Absensi: ${office.radiusMeters}m<br/><span style="font-family:monospace">${office.latitude.toFixed(5)}, ${office.longitude.toFixed(5)}</span></div>`
      );
      marker.addTo(group);

      const circle = L.circle([office.latitude, office.longitude], {
        radius: office.radiusMeters,
        color: office.isActive === false ? '#64748b' : '#1d4ed8',
        weight: 1.8,
        fillColor: office.isActive === false ? '#94a3b8' : '#3b82f6',
        fillOpacity: 0.14,
      });
      circle.addTo(group);

      boundsPoints.push([office.latitude, office.longitude]);
    }

    for (const pin of pins) {
      if (!Number.isFinite(pin.latitude) || !Number.isFinite(pin.longitude)) continue;

      const colorMap: Record<string, string> = {
        inside: '#16a34a',
        outside: '#dc2626',
        late: '#d97706',
        checkout: '#2563eb',
      };
      const color = colorMap[pin.tone || 'inside'] || '#16a34a';

      const marker = L.marker([pin.latitude, pin.longitude], {
        icon: createPinIcon(color),
      }).bindPopup(
        `<div style="font-size:12px;line-height:1.4"><strong>${pin.label}</strong>${pin.sublabel ? `<br/>${pin.sublabel}` : ''}<br/><span style="font-family:monospace">${pin.latitude.toFixed(5)}, ${pin.longitude.toFixed(5)}</span></div>`
      );
      marker.addTo(group);

      if (pin.accuracyMeters && pin.accuracyMeters > 10 && pin.accuracyMeters < 800) {
        L.circle([pin.latitude, pin.longitude], {
          radius: pin.accuracyMeters,
          color,
          weight: 1,
          dashArray: '4 4',
          fillOpacity: 0.06,
        }).addTo(group);
      }

      boundsPoints.push([pin.latitude, pin.longitude]);
    }

    if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 16);
    } else if (boundsPoints.length > 1) {
      const bounds = L.latLngBounds(boundsPoints);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 17 });
    }
  }, [offices, pins]);

  return (
    <div
      ref={containerRef}
      className={`w-full rounded-xl border border-slate-200 overflow-hidden bg-slate-100 ${heightClass}`}
    />
  );
}
