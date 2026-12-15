import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { Theme } from '../../lib/theme'

// Our own basemap: "Desert", day and night.
// Data: OpenFreeMap vector tiles (OpenMapTiles schema), free, no key. Relief: AWS Terrain Tiles
// (Mapzen terrarium encoding, open data, no key) for hillshade and 3D terrain. In Liwa there are
// few roads and buildings; the dunes themselves are what makes the map, so relief carries the look.
// Labels are localised afterwards by localizeMapLabels (it rewrites every `name` text field).

interface Palette {
  background: string
  sand: string
  oasis: string
  urban: string
  water: string
  building: string
  shadow: string
  highlight: string
  accent: string
  motorway: string
  primary: string
  secondary: string
  minor: string
  casing: string
  track: string
  boundary: string
  label: string
  labelMuted: string
  halo: string
  sky: string
  horizon: string
}

const palettes: Record<Theme, Palette> = {
  light: {
    background: '#efe3c8',
    sand: '#ecdcba',
    oasis: '#b3c28a',
    urban: '#e5d6b8',
    water: '#7fbfd2',
    building: '#d6c29c',
    shadow: '#8a6a3d',
    highlight: '#fff7e6',
    accent: '#b08a55',
    motorway: '#f08a3c',
    primary: '#f5b95a',
    secondary: '#fbe0a3',
    minor: '#fffaf0',
    casing: '#c2a679',
    track: '#9a7a4a',
    boundary: '#9b8bb0',
    label: '#3b362c',
    labelMuted: '#6e6452',
    halo: '#f7efdc',
    sky: '#cfe3ec',
    horizon: '#f3e6cc',
  },
  dark: {
    background: '#15130e',
    sand: '#1c1912',
    oasis: '#2b3b22',
    urban: '#211d16',
    water: '#173f50',
    building: '#2b261d',
    shadow: '#000000',
    highlight: '#4a4030',
    accent: '#2a2318',
    motorway: '#e07b2c',
    primary: '#b98a3e',
    secondary: '#6b5a3c',
    minor: '#3a3428',
    casing: '#0b0a07',
    track: '#7d6642',
    boundary: '#6d6280',
    label: '#e9ddc5',
    labelMuted: '#a89a7f',
    halo: '#15130e',
    sky: '#0b1018',
    horizon: '#2a2216',
  },
}

const zoomWidth = (stops: [number, number][]): ExpressionSpecification =>
  ['interpolate', ['exponential', 1.5], ['zoom'], ...stops.flat()] as ExpressionSpecification

const notTunnel: ExpressionSpecification = ['!=', ['get', 'brunnel'], 'tunnel']
const roadClass = (...classes: string[]): ExpressionSpecification =>
  ['all', notTunnel, ['match', ['get', 'class'], classes, true, false]]

function road(id: string, filter: ExpressionSpecification, color: string, width: [number, number][], extra: Partial<LayerSpecification> = {}): LayerSpecification {
  return {
    id,
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    filter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': zoomWidth(width) },
    ...extra,
  } as LayerSpecification
}

const name: ExpressionSpecification = ['get', 'name']

export function buildDesertStyle(theme: Theme): StyleSpecification {
  const p = palettes[theme]
  const terrainTiles = ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png']
  const terrainAttribution = '<a href="https://registry.opendata.aws/terrain-tiles/" target="_blank">Terrain Tiles (AWS Open Data)</a>'

  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      // Two DEM sources: MapLibre wants separate ones for hillshade and 3D terrain.
      hillshade: { type: 'raster-dem', tiles: terrainTiles, encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: terrainAttribution },
      terrain: { type: 'raster-dem', tiles: terrainTiles, encoding: 'terrarium', tileSize: 256, maxzoom: 14 },
    },
    terrain: { source: 'terrain', exaggeration: 1.6 },
    sky: {
      'sky-color': p.sky,
      'horizon-color': p.horizon,
      'fog-color': p.horizon,
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.7,
      'fog-ground-blend': 0.85,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 10, 1, 12, 0],
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': p.background } },
      { id: 'landcover-sand', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'sand'], paint: { 'fill-color': p.sand } },
      {
        id: 'hillshade',
        type: 'hillshade',
        source: 'hillshade',
        paint: {
          'hillshade-shadow-color': p.shadow,
          'hillshade-highlight-color': p.highlight,
          'hillshade-accent-color': p.accent,
          'hillshade-exaggeration': theme === 'light' ? 0.55 : 0.7,
          'hillshade-illumination-direction': 315,
        },
      },
      {
        id: 'oasis',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        filter: ['match', ['get', 'class'], ['farmland', 'wood', 'grass', 'wetland'], true, false],
        paint: { 'fill-color': p.oasis, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0.35, 13, 0.75] },
      },
      { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': p.oasis, 'fill-opacity': 0.6 } },
      { id: 'urban', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse', filter: ['match', ['get', 'class'], ['residential', 'commercial', 'industrial', 'retail'], true, false], paint: { 'fill-color': p.urban, 'fill-opacity': 0.8 } },
      { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', filter: notTunnel, paint: { 'fill-color': p.water } },
      { id: 'waterway', type: 'line', source: 'openmaptiles', 'source-layer': 'waterway', paint: { 'line-color': p.water, 'line-width': zoomWidth([[8, 0.5], [16, 3]]) } },

      // Desert tracks: dashed, the roads most of our users actually drive.
      road('road-track', roadClass('track', 'path'), p.track, [[11, 0.6], [16, 2.2]], { paint: { 'line-color': p.track, 'line-width': zoomWidth([[11, 0.6], [16, 2.2]]), 'line-dasharray': [2, 2] } } as Partial<LayerSpecification>),
      road('road-minor-casing', roadClass('minor', 'service'), p.casing, [[12, 0.8], [17, 10]], { minzoom: 12 }),
      road('road-secondary-casing', roadClass('secondary', 'tertiary'), p.casing, [[8, 1], [17, 16]]),
      road('road-primary-casing', roadClass('primary', 'trunk'), p.casing, [[6, 1.2], [17, 20]]),
      road('road-motorway-casing', roadClass('motorway'), p.casing, [[5, 1.4], [17, 22]]),
      road('road-minor', roadClass('minor', 'service'), p.minor, [[12, 0.4], [17, 8]], { minzoom: 12 }),
      road('road-secondary', roadClass('secondary', 'tertiary'), p.secondary, [[8, 0.6], [17, 13]]),
      road('road-primary', roadClass('primary', 'trunk'), p.primary, [[6, 0.8], [17, 17]]),
      road('road-motorway', roadClass('motorway'), p.motorway, [[5, 1], [17, 19]]),

      { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building', minzoom: 13, maxzoom: 15, paint: { 'fill-color': p.building } },
      {
        id: 'building-3d',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 15,
        paint: {
          'fill-extrusion-color': p.building,
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 4],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.9,
        },
      },
      {
        id: 'boundary-country',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': p.boundary, 'line-width': zoomWidth([[3, 0.8], [12, 2.5]]), 'line-dasharray': [3, 2] },
      },

      // Labels
      {
        id: 'road-label',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 12,
        filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], true, false],
        layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
        paint: { 'text-color': p.labelMuted, 'text-halo-color': p.halo, 'text-halo-width': 1.5 },
      },
      {
        id: 'water-label',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'water_name',
        layout: { 'text-field': name, 'text-font': ['Noto Sans Italic'], 'text-size': 12 },
        paint: { 'text-color': theme === 'light' ? '#2f6f86' : '#7fb6c8', 'text-halo-color': p.halo, 'text-halo-width': 1.2 },
      },
      {
        id: 'place-village',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        minzoom: 9,
        filter: ['match', ['get', 'class'], ['village', 'hamlet', 'suburb', 'neighbourhood'], true, false],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': zoomWidth([[9, 10], [14, 13]]), 'text-max-width': 8 },
        paint: { 'text-color': p.labelMuted, 'text-halo-color': p.halo, 'text-halo-width': 1.5 },
      },
      {
        id: 'place-town',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        filter: ['match', ['get', 'class'], ['town', 'city'], true, false],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': zoomWidth([[5, 11], [12, 16]]), 'text-max-width': 8 },
        paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.8 },
      },
      {
        id: 'place-country',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        maxzoom: 8,
        filter: ['==', ['get', 'class'], 'country'],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-transform': 'none', 'text-letter-spacing': 0.05 },
        paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 2 },
      },
    ],
  }
}
