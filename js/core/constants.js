// Constantes physiques et paramètres par défaut du modèle.
// Chaque valeur est accompagnée de sa source (voir docs/PARAMETRES.md).

export const PHYS = {
  g: 9.81,                 // m s-2
  sigmaSB: 5.670374e-8,    // Stefan-Boltzmann, W m-2 K-4
  Tf: 273.15,              // point de fusion, K
  rhoIce: 917,             // kg m-3
  rhoWater: 1000,          // kg m-3
  cpIce: 2100,             // J kg-1 K-1
  cpWater: 4217,           // J kg-1 K-1
  cpAir: 1005,             // J kg-1 K-1
  Lf: 3.34e5,              // chaleur latente de fusion, J kg-1
  Lv: 2.501e6,             // vaporisation, J kg-1
  Ls: 2.835e6,             // sublimation, J kg-1
  Rd: 287.05,              // constante des gaz, air sec
  karman: 0.4,             // constante de von Kármán
  S0: 1361,                // constante solaire, W m-2
  epsSnow: 0.98,           // émissivité de la neige (SNOWPACK, Crocus)
};

// Paramètres réglables (panneau "Paramètres avancés").
export const DEFAULT_PARAMS = {
  // --- Site ---
  altitude: 2000,          // m
  latitude: 45.9,          // ° (Alpes françaises par défaut)
  longitude: 6.9,
  slope: 38,               // ° pente des colonnes orientées
  skyView: 0.9,            // facteur de vue du ciel
  z0: 0.002,               // rugosité, m
  zRef: 2,                 // hauteur de mesure T/RH, m
  zWind: 10,               // hauteur de mesure du vent, m
  groundAlbedo: 0.2,
  geoFlux: 0.06,           // flux géothermique, W m-2
  soilT0: 1.0,             // température initiale du sol, °C
  surroundAlbedo: 0.6,     // albédo du terrain environnant (réflexion vers la pente)

  // --- Précipitations / neige fraîche ---
  phaseLaw: 'air', // air, wetBulb, humidity (expérimental)
  densityFactor: 1, settlingFactor: 1, strengthFactor: 1,
  rainSnowThreshold: 0.8,  // °C, milieu de la zone mixte (calé au Grand-Bornand ; SNOWPACK : 1.2 °C)
  rainSnowWidth: 2.0,      // °C, largeur de la zone mixte : neige sous −0.2 °C, pluie au-dessus de 1.8 °C
  wetSnowBonus: 100,       // kg m-3, supplément de densité de la neige humide (rampe −2 → +1 °C)
  omPrecipCorrection: false, // corrige les précipitations Open-Meteo (sous-estimées en montagne)
  omPrecipFactor: 1.2,       // facteur appliqué aux précipitations Open-Meteo (pas à celles d'une station)
  ridgeWind: true,           // transport par le vent de crête (vent libre en altitude) plutôt que le vent à 10 m
  ridgeWindFactor: 0.6,      // vent de crête = facteur × vent libre (calé sur 10 stations de haute montagne)
  newSnowLaw: 'pahaut',    // 'pahaut' (Crocus, Vionnet 2012) | 'fixed'
  newSnowFixedRho: 100,    // kg m-3 si loi fixe
  lapseRate: -0.0065,      // K m-1, gradient pour la réduction d'altitude

  // --- Énergie ---
  swExtinction: true,      // pénétration du rayonnement solaire
  stabilityCorrection: true,
  windlessExchange: 2.0,   // W m-2 K-1, échange résiduel par vent nul

  // --- Eau liquide ---
  waterScheme: 'bucket',   // 'bucket' (Coléou & Lesaffre 1998)
  // --- Couches ---
  minLayerH: 0.005,        // m
  maxLayers: 60,

  // --- Vent ---
  windTransport: true,
  terrainWind: false,        // redistribution locale expérimentale, nécessite les rayons proches du relief
  windDriftLength: 40,      // m, longueur sur laquelle la neige soufflée se dépose sous le vent
  ridgeHeight: 300,        // m, hauteur des crêtes qui dominent la pente (vent de transport pris à site + ridgeHeight)
  windSlabRho: 260,         // kg m-3, densité de la neige déposée par le vent

  // --- Stabilité / déclenchement ---
  skierLoad: 1500,         // N m-1 (Föhn 1987, charge linéique skieur)
  wetSurfaceRule: true,    // plancher du verdict quand la neige de surface se mouille (20 cm supérieurs)
  newSnowRule: true,       // plancher du verdict selon la quantité critique de neige fraîche (Munter)
  sn38Threshold: 1.0,
  sk38Threshold: 1.0,
  rcThreshold: 0.5,        // m, longueur critique "propagation facile"
  lwcIndexThreshold: 1.0,  // Mitterer et al. 2011
  minSlabThickness: 0.10,  // m (évaluation skieur)
  naturalMinSlab: 0.20,    // m, épaisseur minimale d'une plaque à départ naturel
  minSlabRho: 100,         // kg m-3, cohésion minimale de plaque
  releaseCooldownH: 6,     // h entre deux départs sur la même exposition ; en mode diagnostic, accalmie qui clôt un épisode
  naturalRelease: true,
  // false : un départ simulé est un diagnostic, le manteau reste en place (la pente est un versant type,
  // l'avalanche peut ne pas avoir eu lieu). true : la plaque est retirée de la colonne.
  releaseRemovesSnow: false,

  // --- Écoulement (Voellmy-Salm, valeurs typiques RAMMS) ---
  voellmyMu: 0.2,
  voellmyXi: 2000,         // m s-2
  pathLength: 900,         // m, longueur du profil de pente
  releaseWidth: 100,       // m, largeur de la zone de départ
  releaseLength: 80,       // m, longueur de la zone de départ
  runoutAngle: 10,         // ° pente de la zone d'arrêt
};

// Classes de grains (Fierz et al. 2009) : code, couleur officielle, symbole.
export const GRAIN = {
  PP: { code: 0, color: '#00FF00', sym: '+' },
  DF: { code: 1, color: '#228B22', sym: '⟋' },
  RG: { code: 2, color: '#FFB6C1', sym: '●' },
  FC: { code: 3, color: '#ADD8E6', sym: '□' },
  DH: { code: 4, color: '#0000FF', sym: '∧' },
  SH: { code: 5, color: '#FF00FF', sym: 'V' },
  MF: { code: 6, color: '#FF0000', sym: '○' },
  IF: { code: 7, color: '#00FFFF', sym: '▬' },
  MFcr: { code: 8, color: '#B22222', sym: '⊙' },
  RGwp: { code: 9, color: '#E79AAE', sym: '◐' },
};
export const GRAIN_BY_CODE = Object.entries(GRAIN).reduce((a, [k, v]) => { a[v.code] = k; return a; }, {});
export const grainColor = code => GRAIN[GRAIN_BY_CODE[code]]?.color ?? '#999';

// Types persistants (problème de couche fragile persistante, EAWS).
export const PERSISTENT = new Set(['FC', 'DH', 'SH']);

// Expositions modélisées (8 colonnes).
export const ASPECTS = [
  { id: 'N', az: 0 }, { id: 'NE', az: 45 }, { id: 'E', az: 90 }, { id: 'SE', az: 135 },
  { id: 'S', az: 180 }, { id: 'SW', az: 225 }, { id: 'W', az: 270 }, { id: 'NW', az: 315 },
];

export const HARDNESS_LABELS = ['', 'F', '4F', '1F', 'P', 'K', 'I'];
