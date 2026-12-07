import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

interface MapPin {
  id: string;
  type: 'presentation' | 'education' | 'work';
  title: string;
  date: string;
  location: string;
  coordinates: [number, number];
  contentId: string;
  label?: string;
  venue?: string;
  institution?: string;
  company?: string;
}

const TYPE_COLORS: Record<string, string> = {
  work: '#B24A2B',         // Venetian terracotta
  education: '#2A5C6A',    // Deep slate-teal
  presentation: '#8C6A3E', // Warm ochre
  mixed: '#3A3733',        // Editorial ink
};

const TYPE_LABELS: Record<string, string> = {
  work: 'Work',
  education: 'Education',
  presentation: 'Presentations',
};

const LIGHT_STYLE = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
const DARK_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

function getCurrentStyleUrl(): string {
  return document.documentElement.getAttribute('data-theme') === 'dark'
    ? DARK_STYLE
    : LIGHT_STYLE;
}

export function initMap(container: HTMLElement) {
  const pinsData: MapPin[] = JSON.parse(container.dataset.pins || '[]');
  const initialCenter = JSON.parse(container.dataset.center || '[11.5, 45.8]') as [number, number];
  const initialZoom = Number(container.dataset.zoom || '4.2');

  const filters: Record<string, boolean> = {
    work: true,
    education: true,
    presentation: true,
  };

  let activeRegion: 'europe' | 'all' = 'europe';
  let activeMarkers: Array<{ marker: maplibregl.Marker; group: MapPin[]; key: string }> = [];

  function groupVisiblePins(): Map<string, MapPin[]> {
    const groups = new Map<string, MapPin[]>();
    for (const pin of pinsData) {
      if (!filters[pin.type]) continue;
      const key = `${pin.coordinates[0].toFixed(4)},${pin.coordinates[1].toFixed(4)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(pin);
    }
    return groups;
  }

  function createPopupHtml(pins: MapPin[]): string {
    const fmt = (d: string) =>
      new Date(d).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

    if (pins.length === 1) {
      const p = pins[0];
      const detail = p.company || p.venue || p.institution || '';
      return `<div style="max-width:240px">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px">
          <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${TYPE_COLORS[p.type]}"></span>
          <span style="font-size:10px;text-transform:uppercase;letter-spacing:0.06em;opacity:0.65;font-family:var(--font-mono)">${TYPE_LABELS[p.type]}</span>
        </div>
        <div style="font-weight:600;font-size:13px;line-height:1.35">${p.title}</div>
        ${detail ? `<div style="font-size:12px;opacity:0.75;margin-top:2px">${detail}</div>` : ''}
        <div style="font-size:11px;opacity:0.55;margin-top:5px;font-family:var(--font-mono)">${p.location} · ${fmt(p.date)}</div>
      </div>`;
    }

    const items = pins
      .map((p, i) => {
        const detail = p.company || p.venue || p.institution || '';
        return `<div style="padding:6px 0;${i > 0 ? 'border-top:1px solid var(--hairline);' : ''}">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px">
            <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:${TYPE_COLORS[p.type]}"></span>
            <span style="font-size:10px;text-transform:uppercase;letter-spacing:0.05em;opacity:0.6;font-family:var(--font-mono)">${TYPE_LABELS[p.type]}</span>
          </div>
          <div style="font-weight:600;font-size:12px;line-height:1.3">${p.title}</div>
          ${detail ? `<div style="font-size:11px;opacity:0.72">${detail}</div>` : ''}
          <div style="font-size:10px;opacity:0.5;font-family:var(--font-mono)">${fmt(p.date)}</div>
        </div>`;
      })
      .join('');

    return `<div style="max-width:260px;max-height:260px;overflow-y:auto">
      <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.06em;opacity:0.55;margin-bottom:4px;font-family:var(--font-mono)">${pins[0].location} · ${pins.length} entries</div>
      ${items}
    </div>`;
  }

  let currentStyle = getCurrentStyleUrl();

  const map = new maplibregl.Map({
    container: container.id,
    style: currentStyle,
    center: initialCenter,
    zoom: initialZoom,
    scrollZoom: true,
    dragRotate: false,
    pitchWithRotate: false,
    attributionControl: { compact: true },
  });

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

  const popup = new maplibregl.Popup({
    closeButton: true,
    maxWidth: '280px',
    offset: 12,
  });

  function fitRegion(region: 'europe' | 'all', animate = true) {
    activeRegion = region;
    const candidates = pinsData.filter((p) => {
      if (!filters[p.type]) return false;
      if (region === 'europe') return p.coordinates[0] > -15 && p.coordinates[0] < 35;
      return true;
    });

    if (candidates.length === 0) return;

    const bounds = new maplibregl.LngLatBounds();
    candidates.forEach((p) => bounds.extend(p.coordinates));

    map.fitBounds(bounds, {
      padding: { top: 44, bottom: 44, left: 48, right: 48 },
      maxZoom: region === 'europe' ? 5.2 : 4,
      duration: animate ? 650 : 0,
    });
  }

  function renderMarkers() {
    // Remove previous DOM markers
    for (const item of activeMarkers) {
      item.marker.remove();
    }
    activeMarkers = [];
    popup.remove();

    const groups = groupVisiblePins();

    for (const [key, group] of groups.entries()) {
      const uniqueTypes = new Set(group.map((p) => p.type));
      const color =
        uniqueTypes.size === 1 ? TYPE_COLORS[group[0].type] : TYPE_COLORS.mixed;
      const count = group.length;
      const isGhent = group.some((p) => p.id === 'work-timefold');

      // Outer marker container — do NOT set position: relative here, because
      // MapLibre relies on `.maplibregl-marker { position: absolute; top: 0; left: 0; }`.
      const el = document.createElement('div');
      el.style.margin = '0';
      el.style.padding = '0';

      const size = count > 1 ? 22 : isGhent ? 15 : 13;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute(
        'aria-label',
        `${group[0].location}: ${group.map((p) => p.title).join(', ')}`
      );
      btn.title = group[0].location;
      btn.style.cssText = `
        display:flex;
        align-items:center;
        justify-content:center;
        width:${size}px;
        height:${size}px;
        padding:0;
        border-radius:9999px;
        background:${color};
        color:#FAF8F4;
        font-family:var(--font-mono);
        font-size:10px;
        font-weight:600;
        border:2px solid #FAF8F4;
        box-shadow:0 2px 8px rgba(0,0,0,0.28);
        cursor:pointer;
        transition:transform 150ms ease;
      `;
      if (count > 1) {
        btn.textContent = String(count);
      }

      btn.addEventListener('mouseenter', () => {
        btn.style.transform = 'scale(1.18)';
      });
      btn.addEventListener('mouseleave', () => {
        btn.style.transform = 'scale(1)';
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        popup
          .setLngLat(group[0].coordinates)
          .setHTML(createPopupHtml(group))
          .addTo(map);
      });

      el.appendChild(btn);

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(group[0].coordinates)
        .addTo(map);

      activeMarkers.push({ marker, group, key });
    }
  }

  // Render filter buttons
  const filtersContainer = document.getElementById('map-filters');
  if (filtersContainer) {
    filtersContainer.innerHTML = '';
    const filterConfig: Array<{ key: 'work' | 'education' | 'presentation'; label: string }> = [
      { key: 'work', label: 'Work' },
      { key: 'education', label: 'Education' },
      { key: 'presentation', label: 'Talks' },
    ];

    filterConfig.forEach((filter) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const updateStyle = () => {
        const active = filters[filter.key];
        btn.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[0.68rem] border transition-all cursor-pointer ${
          active
            ? 'border-[var(--hairline-strong)] bg-base-200/80 text-base-content'
            : 'border-transparent bg-transparent text-base-content/40 hover:text-base-content/65'
        }`;
      };
      updateStyle();
      btn.innerHTML = `<span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:${TYPE_COLORS[filter.key]}"></span><span>${filter.label}</span>`;
      btn.addEventListener('click', () => {
        filters[filter.key] = !filters[filter.key];
        updateStyle();
        renderMarkers();
      });
      filtersContainer.appendChild(btn);
    });
  }

  // Render region quick-view controls (Europe / World)
  const viewControls = document.getElementById('map-view-controls');
  if (viewControls) {
    viewControls.innerHTML = '';
    const regions: Array<{ key: 'europe' | 'all'; label: string }> = [
      { key: 'europe', label: 'Europe' },
      { key: 'all', label: 'World' },
    ];

    const buttons: Record<string, HTMLButtonElement> = {};
    const syncRegionButtons = () => {
      for (const r of regions) {
        const isActive = activeRegion === r.key;
        buttons[r.key].className = `px-2 py-1 rounded transition-colors cursor-pointer ${
          isActive
            ? 'bg-base-content text-base-100'
            : 'text-base-content/55 hover:text-base-content'
        }`;
      }
    };

    for (const r of regions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = r.label;
      btn.addEventListener('click', () => {
        fitRegion(r.key, true);
        syncRegionButtons();
      });
      buttons[r.key] = btn;
      viewControls.appendChild(btn);
    }
    syncRegionButtons();
  }

  // Render markers immediately and fit Europe cleanly (includes Ghent!)
  renderMarkers();
  fitRegion('europe', false);

  map.on('load', () => {
    map.resize();
    renderMarkers();
    fitRegion('europe', false);
  });

  // Keep canvas sized correctly on layout/viewport changes
  const resizeObserver = new ResizeObserver(() => {
    map.resize();
  });
  resizeObserver.observe(container);

  // Sync map style with theme toggle
  const themeObserver = new MutationObserver(() => {
    const nextStyle = getCurrentStyleUrl();
    if (nextStyle !== currentStyle) {
      currentStyle = nextStyle;
      map.setStyle(nextStyle);
    }
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  window.locationMap = {
    flyTo: (lng: number, lat: number, zoom = 7) => {
      map.flyTo({ center: [lng, lat], zoom, duration: 750 });
    },
    highlightPin: (pinId: string) => {
      const target = pinsData.find((p) => p.id === pinId);
      if (!target) return;
      // Ensure the pin's filter category is enabled
      if (!filters[target.type]) {
        filters[target.type] = true;
        renderMarkers();
      }
      const match = activeMarkers.find((m) => m.group.some((p) => p.id === pinId));
      const group = match ? match.group : [target];
      popup
        .setLngLat(target.coordinates)
        .setHTML(createPopupHtml(group))
        .addTo(map);
    },
  };

  window.mapPins = pinsData;
}
