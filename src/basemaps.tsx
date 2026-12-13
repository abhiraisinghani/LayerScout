/**
 * Basemap tile data.
 *
 * Every default XYZ basemap the app offers lives in this one file.
 * Only openly available layers are included: open OpenStreetMap data,
 * served free by community or non-profit tile servers, with no API key.
 * Commercial services (CARTO, Esri, Google, Mapbox, Stadia, MapTiler...)
 * need a key or a licence and are left out; add them in the app's panel.
 * To add, remove or correct a basemap, edit the BASEMAPS array below.
 * Layers that users add in the app's panel are not stored here: they are
 * saved in each user's browser (localStorage).
 */

export interface Basemap {
  /** Unique, stable id (also used to remember the user's last choice). */
  id: string;
  /** Name shown in the layer list. */
  name: string;
  /**
   * Kind of service. "xyz" (the default when left out) is a tile URL template;
   * "wms" is an OGC Web Map Service, which draws each tile on request.
   */
  type?: 'xyz' | 'wms';
  /**
   * XYZ: URL template with {z} {x} {y}, and optionally {s} and {r}.
   * WMS: the service address, e.g. "https://bhuvan-vec2.nrsc.gov.in/bhuvan/wms".
   */
  url: string;
  /** Lowest zoom the server provides. */
  minZoom: number;
  /** Highest zoom the server provides tiles for (native max). */
  maxZoom: number;
  /* For WMS the server draws every zoom; maxZoom is how far you want to allow it. */
  /** Subdomains substituted for {s}, e.g. "abc". */
  subdomains?: string;
  /**
   * Area the layer covers, in degrees: [west, south, east, north].
   * Optional: leave it out for worldwide layers. Used to centre the preview
   * on the layer when it doesn't cover the default preview region (India).
   */
  bounds?: [number, number, number, number];
  /** Website the layer comes from (its documentation or terms page). Optional. */
  sourceUrl?: string;
  /** Attribution HTML shown in the map corner. Required by most providers. */
  attribution: string;
  /** True for TMS servers, whose y axis is flipped. (XYZ only) */
  tms?: boolean;

  /* ----- WMS only ----- */
  /** WMS layer name(s), comma-separated, e.g. "india3" or "lulc:BR_LULC50K_1112". */
  wmsLayers?: string;
  /** Image format. Default "image/png". */
  wmsFormat?: string;
  /** WMS version, "1.1.1" (default) or "1.3.0". */
  wmsVersion?: string;
  /** Projection requested: "EPSG:3857" (default, matches the map) or "EPSG:4326". */
  wmsCrs?: string;
  /** Style name(s), comma-separated. Usually left out. */
  wmsStyles?: string;
  /** Ask for a see-through background. Default true; set false for opaque images. */
  wmsTransparent?: boolean;
  /**
   * Name (or GitHub username) of the person who contributed this layer.
   * Optional, and public once committed. Built-in layers leave it empty.
   */
  addedBy?: string;
  /** Date the layer was added, as YYYY-MM-DD. Filled in automatically by the app. */
  addedOn?: string;
  /** Short note shown under the name in the list. */
  note?: string;
  /** True for layers a user added in the panel. */
  custom?: boolean;
}

const OSM =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export const DEFAULT_BASEMAP_ID = 'osm';

export const BASEMAPS: Basemap[] = [
  // OpenStreetMap family
  {
    id: 'osm',
    name: 'OpenStreetMap Standard',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    minZoom: 0,
    maxZoom: 19,
    attribution: OSM,
    sourceUrl: 'https://www.openstreetmap.org/',
  },
  {
    id: 'osm-hot',
    name: 'OSM Humanitarian (HOT)',
    url: 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',
    subdomains: 'abc',
    minZoom: 0,
    maxZoom: 19,
    attribution: `${OSM}, Humanitarian OpenStreetMap Team`,
    sourceUrl: 'https://www.hotosm.org/',
  },
  {
    id: 'osm-fr',
    name: 'OSM France',
    url: 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png',
    subdomains: 'abc',
    minZoom: 0,
    maxZoom: 20,
    attribution: `${OSM}, OpenStreetMap France`,
    sourceUrl: 'https://www.openstreetmap.fr/',
  },
  {
    id: 'opentopomap',
    name: 'OpenTopoMap',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    subdomains: 'abc',
    minZoom: 0,
    maxZoom: 17,
    attribution: `${OSM}, SRTM | Map style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`,
    sourceUrl: 'https://opentopomap.org/',
  },
  {
    id: 'cyclosm',
    name: 'CyclOSM',
    url: 'https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
    subdomains: 'abc',
    minZoom: 0,
    maxZoom: 20,
    attribution: `${OSM}, <a href="https://www.cyclosm.org">CyclOSM</a>`,
    sourceUrl: 'https://www.cyclosm.org/',
  },


  // Added from the app by Abhishek Raisinghani on 2026-12-11
  {
    id: "esri-world-imagery-satellite",
    name: "Esri World Imagery (Satellite)",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    minZoom: 0,
    maxZoom: 19,
    attribution: "&copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community",
    sourceUrl: "https://mapkmltools.com/blog/free-xyz-tile-map-providers",
    addedBy: "Abhishek Raisinghani",
    addedOn: "2026-12-11",
  },

  // Added from the app by Abhishek Raisinghani on 2026-12-11
  {
    id: "lulc-map-of-india-2024-25",
    name: "LULC Map of India 2024-25",
    type: "wms",
    url: "https://bhuvan-ras2.nrsc.gov.in/cgi-bin/LULC250K.exe",
    wmsLayers: "LULC250K_2425",
    minZoom: 0,
    maxZoom: 11,
    attribution: "&copy; NRC, NRSC/ISRO - India",
    bounds: [68.1, 6.5, 97.4, 37.1],
    sourceUrl: "https://bhuvan-app1.nrsc.gov.in/thematic/thematic/index.php",
    addedBy: "Abhishek Raisinghani",
    addedOn: "2026-12-11",
  },

  // Added from the app by Abhishek Raisinghani on 2026-12-11

    {
    id: "esri-world-topographic-map",
    name: "Esri World Topographic Map",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    minZoom: 0,
    maxZoom: 19,
    attribution: "&copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community",
    sourceUrl: "https://mapkmltools.com/blog/free-xyz-tile-map-providers",
    addedBy: "Abhishek Raisinghani",
    addedOn: "2026-12-11",
  },

  // Added from the app by Abhishek Raisinghani on 2026-12-11
  {
    id: "carte-de-base-avec-3d",
    name: "Carte de base avec 3D",
    url: "https://wmts1.geoportail.lu//opendata/wmts/basemap_3d/GLOBAL_WEBMERCATOR/{zz}/{x}/{y}.png",
    minZoom: 0,
    maxZoom: 19,
    attribution: "&copy; Administration du cadastre et de la topographie, data.europa.eu",
    bounds: [5.7201, 49.438, 6.5462, 50.185],
    sourceUrl: "https://data.europa.eu/data/datasets/cartes-topographiques-services-wms-et-wmts?locale=en",
    addedBy: "Abhishek Raisinghani",
    addedOn: "2026-12-11",
  },

  // Added from the app by Abhishek Raisinghani on 2026-12-11
  {
    id: "mnt-public-issu-de-la-campagne-lidar-2019",
    name: "MNT public issu de la campagne LiDAR 2019",
    url: "https://wmts1.geoportail.lu//opendata/wmts/lidar_2019_mnt_public/GLOBAL_WEBMERCATOR_4_V3/{zz}/{x}/{y}.png",
    minZoom: 0,
    maxZoom: 21,
    attribution: "&copy; Administration du cadastre et de la topographie, data.europa.eu",
    bounds: [5.7201, 49.438, 6.5462, 50.185],
    sourceUrl: "https://data.europa.eu/data/datasets/cartes-topographiques-services-wms-et-wmts?locale=en",
    addedBy: "Abhishek Raisinghani",
    addedOn: "2026-12-11",
  },

  // Added from the app by Abhishek Raisinghani on 2026-12-11

    {
    id: "esri-world-gray-canvas",
    name: "Esri World Gray Canvas",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    minZoom: 0,
    maxZoom: 19,
    attribution: "&copy; Esri — Esri, DeLorme, NAVTEQ",
    sourceUrl: "https://mapkmltools.com/blog/free-xyz-tile-map-providers",
    addedBy: "Abhishek Raisinghani",
    addedOn: "2026-12-11",
  },
  
];

/** Tag for layers that exist only in this browser (added in the panel, not yet in this file). */
export function CustomTag() {
  return (
    <span className="tag" title="Only in your browser: added in the panel and not shared yet. Save, suggest or copy it to share it.">
      Local
    </span>
  );
}
