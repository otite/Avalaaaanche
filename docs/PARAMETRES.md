# Avalaaaanche : paramètres, équations et sources

Ce document liste tous les paramètres du simulateur, la formule effectivement codée et sa source.

**Statut des références**
- ✅ : la référence a été retrouvée en ligne pendant la conception (lien fourni).
- 📚 : référence bibliographique classique, citée de mémoire. Le **coefficient exact reste à confronter au texte original**.
- ⚙️ : valeur calée ou simplification propre à Avalaaaanche. C'est un choix de modélisation, pas une valeur publiée.

Le modèle est **pédagogique et d'aide à la compréhension**. Il n'est pas validé pour la prévision opérationnelle : il ne remplace ni SNOWPACK, ni Crocus, ni un bulletin d'estimation du risque d'avalanche.

---

Les chiffres de calage historiques ci-dessous décrivent leurs versions respectives. Pour la version actuelle, voir [le protocole et les résultats de validation](VALIDATION.md).

## A. Site et topographie (`js/core/constants.js`)

| Paramètre | Défaut | Rôle | Source |
|---|---|---|---|
| `altitude` | 2000 m | réduction de la température (gradient), pression standard. Remplie automatiquement à partir du point choisi sur la carte (API Elevation d'Open-Meteo, MNT Copernicus 90 m), modifiable | ⚙️ |
| `latitude`, `longitude` | 45.9 / 6.9 | position du soleil (NOAA), appel Open-Meteo. Choisis sur la carte (clic, marqueur ou recherche de lieu via l'API Geocoding d'Open-Meteo) | 📚 NOAA Solar Calculator |
| `slope` | 38° | pente des 8 colonnes orientées ; Sn, SK, rc | 📚 Föhn 1987 (38° de référence) |
| `skyView` | 0.9 | diffus et LW ; pour une pente : svf·(1+cos ψ)/2 | 📚 |
| `z0` | 0.002 m | rugosité, flux turbulents | 📚 valeurs typiques de la neige (1–5 mm) |
| `zRef`, `zWind` | 2 m / 10 m | hauteurs de mesure | ⚙️ |
| `groundAlbedo` | 0.2 | sol nu | ⚙️ |
| `surroundAlbedo` | 0.6 | réflexion du terrain vers la pente | ⚙️ |
| `geoFlux` | 0.06 W/m² | flux géothermique à la base du sol | 📚 |
| `soilT0` | 1 °C | température initiale de 6 couches de sol (2.2 m) | ⚙️ |
| `lapseRate` | −0.0065 K/m | réduction de TA de l'altitude des données à celle du site | 📚 atmosphère standard |

## B. Forçage météo (`js/forcing/`)

Pas de temps horaire, comme le recommande la documentation SNOWPACK.

| Variable | Code SMET | Unité interne | Si absente |
|---|---|---|---|
| Température de l'air | TA | °C (K détecté automatiquement) | obligatoire |
| Humidité relative | RH | % | 80 % |
| Vent, direction | VW, DW | m/s, ° | 2 m/s, 270° |
| Rayonnement global | ISWR | W/m² | ciel clair (Haurwitz) × nébulosité (Kasten & Czeplak) |
| Rayonnement long incident | ILWR | W/m² | Konzelmann et al. 1994, à partir de TA, RH et de la nébulosité |
| Nébulosité | CC | 0–1 | déduite de ISWR / ISWR ciel clair, conservée la nuit |
| Précipitations | PSUM | mm/h | 0 |
| Pression | P | Pa | atmosphère standard |

**Sources de forçage**
- **Scénarios synthétiques** : séquences « beau temps, froid, couvert, chute de neige, tempête, vent fort, foehn, redoux, pluie ». Elles ont un cycle diurne, du bruit reproductible (graine) et des transitions lissées sur 6 h.
- **CSV** : colonnes reconnues par alias, séparateur `,` `;` ou tabulation, virgule décimale acceptée, ré-échantillonnage horaire.
- **SMET** (MeteoIO/SNOWPACK) : en-tête `fields`, `nodata`, `altitude`, `tz`. L'export SMET est aussi disponible.
- **Open-Meteo** : archive ERA5 pour le passé, API de prévision pour les 6 derniers jours. Le paramètre `elevation` réduit la température à l'altitude du site. ✅ https://open-meteo.com
- **Station Météo-France** (onglet Open-Meteo, en complément) : « Données climatologiques de base - horaires » (data.gouv.fr, licence Etalab 2.0), un fichier CSV.gz par département dont un fichier « latest » mis à jour chaque jour, téléchargé et décompressé en flux dans le navigateur (`js/forcing/meteofrance.js`). Le département vient de l'API Géo (geo.api.gouv.fr) ; seules les stations du département du site, à moins de 40 km, sont proposées. ✅ https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-horaires/
  - Conversions : T (°C) → TA ; U (%) → RH ; FF (m/s), DD (°) → VW, DW ; RR1 (mm) → PSUM ; GLO (J/cm² sur l'heure) × 10⁴ / 3600 → ISWR (W/m²) ; PSTAT (hPa) × 100 → P ; NEIGETOT (cm) → hauteur de neige observée. Horodatage AAAAMMJJHH en UTC.
  - Fusion (`mergeStation`) : heure par heure, une valeur mesurée remplace celle d'Open-Meteo, une valeur absente garde Open-Meteo. TA est ramenée à l'altitude du forçage avec `lapseRate`. La pression mesurée n'est utilisée que si la station est à moins de 50 m de l'altitude du forçage. La nébulosité reste celle du modèle (nécessaire la nuit pour le rayonnement infrarouge).
  - Limites : précipitations et vent pris tels quels à l'altitude de la station (stations souvent en vallée ou en station de ski, vent plus faible que sur les crêtes) ; la hauteur de neige mesurée est affichée pour comparaison (terrain plat, altitude de la station) mais ne corrige pas la simulation.
  - Premier essai (Aravis, Le Grand-Bornand 1430 m, 01/11–17/12/2026) : la station a mesuré 70 mm du 9 au 14/12 contre 32 mm pour Open-Meteo, pour seulement +18 cm de neige. Avec ces précipitations, le modèle surestime la hauteur de neige (80 cm simulés contre 57 mesurés le 17/12) : la répartition pluie/neige vers 0 °C et la densité de la neige fraîche humide sont à revoir.

## C. Variables d'état d'une couche (`js/physics/layer.js`)

| Variable | Unité | Remarque |
|---|---|---|
| `M`, `W` | kg/m² | masses de glace et d'eau liquide (par m² horizontal) |
| `h` | m | épaisseur verticale |
| `T` | °C | température |
| `d`, `s` | 0–1 | dendricité, sphéricité (📚 Brun et al. 1992 ; ✅ Vionnet et al. 2012) |
| `gs` | mm | taille de grain |
| `dopt`, `ssa` | mm, m²/kg | diamètre optique (Crocus) ; SSA = 6/(ρ_glace·d_opt) |
| `type` | code | classe IACS : PP, DF, RG, RGwp, FC, DH, SH, MF, MFcr, IF (✅ Fierz et al. 2009) |
| `age`, `born` | h, date | âge et date de dépôt |
| `wetHist`, `frozenCrust`, `windSlab`, `sh` | booléens | historique de la couche et protection des interfaces au remaillage |
| `windFraction` | 0 à 1 | fraction de la masse solide attribuée au transport par le vent |
| `lastDrift` | date | heure du dernier dépôt de neige érodée dans la couche |

## D. Processus physiques

### D1. Phase des précipitations et neige fraîche (`newsnow.js`)
- Fraction solide linéaire autour de `rainSnowThreshold` = **0.8 °C**, sur une largeur `rainSnowWidth` = **2 °C** (tout en neige sous −0.2 °C, tout en pluie au-dessus de 1.8 °C). ⚙️ Calé ; SNOWPACK utilise 1.2 °C par défaut. 📚
- Densité de la neige fraîche (Pahaut 1976, utilisée par Crocus) : **ρ = 109 + 6·TA + 26·√U**, bornée entre 50 et 350 kg/m³. 📚 / ✅ Vionnet 2012. Option : densité fixe.
- Supplément de neige humide `wetSnowBonus` = **100 kg/m³**, en rampe : 0 à −2 °C, plein à +1 °C (à 0 °C et vent faible, ρ ≈ 200 kg/m³). ⚙️ Calage empirique, pas une loi publiée.
- **Calage (17/12/2026)** : colonne à plat rejouée avec les mesures horaires Météo-France (T, U, FF, DD, RR1, GLO) du 01/10 au 17/12/2026, comparée à la hauteur de neige mesurée (NEIGETOT). Calage au Grand-Bornand (74136005, 1430 m), contrôle à Flaine (74014004, 1611 m, avec l'humidité, le vent et le rayonnement du Grand-Bornand). Écart quadratique moyen : 12.5 → 1.5 cm au Grand-Bornand, 12.1 → 3.5 cm à Flaine. Constat : pendant l'épisode du 9 au 11/12, 49 mm tombés sous 1 °C ont donné +20 cm mesurés, contre 40 cm de neige fraîche avec la loi de Pahaut seule (≈ 120 kg/m³). Limites : une saison, deux stations de moyenne altitude, trois épisodes neigeux ; les pluviomètres sous-captent la neige, ce qui biaise la densité vers le haut.
- Correction des précipitations Open-Meteo (option, décochée par défaut) : `omPrecipCorrection`, facteur `omPrecipFactor` = **1.2**. Ne s'applique qu'aux forçages Open-Meteo, et jamais aux heures où une station Météo-France fournit la précipitation. ⚙️ Calé du 01/10 au 16/12/2026 : Open-Meteo donne 572 mm contre 672 mesurés au Grand-Bornand. Écart quadratique moyen sur la hauteur de neige, Open-Meteo seul → ×1.2 : 9.4 → 4.9 cm au Grand-Bornand (meilleur vers ×1.3), 6.4 → 1.9 cm à Flaine (meilleur vers ×1.2–1.25).
- Variables initiales (Crocus) : d = clamp(1.29 − 0.17 U, 0.2, 1) ; s = clamp(0.08 U + 0.38, 0.5, 0.9). 📚

### D2. Rayonnement (`radiation.js`)
- Position du soleil : équations NOAA (équation du temps, déclinaison). 📚
- Partage direct/diffus : Erbs et al. 1982. 📚
- Projection sur la pente : direct·cos i / cos Z + diffus·(1+cos ψ)/2·svf + réfléchi·albédo·(1−cos ψ)/2. 📚
- **Albédo spectral de Crocus**, 3 bandes pondérées 0.71 / 0.21 / 0.08 (✅ Vionnet et al. 2012) :
  α₁ = max(0.6, 0.96 − 1.58√d − 0.15·min(1, âge/60 j)) ; α₂ = max(0.3, 0.9 − 15.4√d) ; α₃ = 346.3 d′ − 32.31√d′ + 0.88 (d en m).
  ⚙️ Le terme de vieillissement (0.15) est une simplification de l'effet des impuretés.
- **Pénétration du rayonnement solaire** : β₁ = max(40, 0.00192 ρ/√d), β₂ = max(100, 0.01098 ρ/√d) ; la bande 3 est absorbée en surface (Crocus). 📚
- **LW incident** (Konzelmann et al. 1994) : ε = ε_cs(1 − N⁴) + 0.952 N⁴, avec ε_cs = 0.23 + 0.484 (e/T)^(1/8). 📚
- Émissivité de la neige : 0.98.

### D3. Bilan d'énergie de surface (`energybalance.js`)
F(Ts) = SW_surf + ε·LW↓ − εσTs⁴ + H + LE + Q_pluie.
- Coefficient d'échange : C_H = κ² / [ln(z_U/z₀)·ln(z_T/(z₀/10))].
- Correction de stabilité par le Richardson global : stable 1/(1+10 Ri)², instable √(1−16 Ri). 📚 Louis 1979 (forme simplifiée). Option `stabilityCorrection`.
- Échange résiduel par vent nul : 2 W/m²/K. ⚙️
- LE : pression de vapeur saturante de Magnus sur glace ; Ls pour la sublimation et le dépôt.
- Chaleur de la pluie : R·c_w·(max(TA, 0) − Ts).

### D4. Conduction (`heat.js`)
- Conductivité effective (📚 Sturm et al. 1997, ρ en g/cm³) : k = 0.138 − 1.01ρ + 3.233ρ² si ρ ≥ 0.156, sinon k = 0.023 + 0.234ρ.
- Schéma d'Euler implicite (algorithme de Thomas). Le bilan de surface est linéarisé puis couplé implicitement à la couche supérieure. Si Ts dépasserait 0 °C, on bascule en condition de Dirichlet Ts = 0 et l'excédent fait fondre la surface.
- 4 sous-pas par heure ; 6 couches de sol (k = 1.5 W/m/K, C = 2 MJ/m³/K) et flux géothermique à la base.
- Changement de phase par couche : fonte si T > 0, regel si T < 0 avec de l'eau présente. Un regel important marque une croûte (MFcr).
- La fonte de surface commence par la couche du haut ; si celle-ci est trop mince (givre résiduel), le reste de l'énergie fond les couches du dessous.
- **Géométrie sur pente.** Les couches stockent leur masse par m² horizontal et leur épaisseur à la verticale (comme HS). Les flux (rayonnement, flux turbulents, pluie, flux géothermique) sont par m² de pente. La conduction se calcule donc par m² de pente, en géométrie normale à la pente : épaisseur h·cos ψ, capacité calorifique C·cos ψ. Les masses issues des flux (fonte de surface, sublimation, dépôt) sont ramenées par m² horizontal (÷ cos ψ). Le sol est traité directement en géométrie normale à la pente.
- **Bilan de vapeur.** La sublimation est retirée de la couche de surface. Le dépôt forme du givre de surface quand les conditions sont réunies (voir D6) ; sinon, il s'ajoute à la couche de surface. Le bilan de masse est fermé : précipitations + dépôt − sublimation − givre emporté par le vent = SWE + ruissellement (vérifié par les tests à 0,1 % près).

### D5. Tassement (`compaction.js`)
- Viscosité (✅ Vionnet et al. 2012) : η = f₁ f₂ η₀ (ρ/c_η) exp(a_η(T_f − T) + b_η ρ), avec η₀ = 7.62237·10⁶ Pa·s, a_η = 0.1 K⁻¹, b_η = 0.023 m³/kg, c_η = 250 kg/m³ ; f₁ = 1/(1+60·θw) (eau) ; f₂ = taille de grain.
- Vitesse de déformation : σ/η, avec σ = g × (masse au-dessus + moitié de la couche).
- Métamorphose destructive de la neige récente (📚 Anderson 1976, SNTHERM/Jordan 1991) : 2.778·10⁻⁶ s⁻¹ · e^(−0.04 ΔT) · e^(−0.046 (ρ−150)) si ρ > 150 ; ×2 si la neige est humide.
- **Travail du vent en surface**. Après le tassement mécanique, la densité et les grains évoluent ensemble selon une adaptation de [Crocus 3.0.2, équations 59 à 64 et annexe E](https://gmd.copernicus.org/articles/19/6273/2026/). Les variables de microstructure sont celles de [Vionnet et al., 2012, section 3.5](https://gmd.copernicus.org/articles/5/773/2012/), avec les signes corrigés de l’annexe E. L’ancien terme de tassement éolien a été retiré pour éviter un double compte.
  - Le vent équivalent à 10 m est ramené à 5 m par un profil logarithmique utilisant la rugosité `z0`. L’indice de mobilité VI12 combine la forme des grains et la densité sèche. Un passage antérieur par l’état humide limite cette mobilité. L’indice d’entraînement combine ensuite la mobilité et le vent à 5 m.
  - L’effet décroît exponentiellement avec la profondeur pondérée par la résistance des couches, évaluée au milieu de chaque couche. Une couche non mobilisable interrompt la propagation. Par convention locale, le givre, une croûte, la glace ou une couche contenant plus de 0,01 kg/m² d’eau liquide font aussi écran.
  - Sur une échelle de temps de 48 h modulée par cet effet, la neige se densifie vers 350 kg/m³, la sphéricité augmente et la dendricité diminue. Pour les grains non dendritiques, la taille diminue jusqu’au plancher de 0,1 mm. Le facteur de tassement règle la densification. Le changement de volume conserve la masse et sa provenance. La densité initiale du redépôt reste réglée par `windSlabRho`.

### D6. Métamorphose (`metamorphism.js`)
Taux par jour, T en K, G = gradient de température (K/m), c = e^(−6000/T). Neige sèche : ✅ code source de SNOWPACK (`Metamorphism::ddRate` et `spRateDEFAULT`, vérifié le 17/12/2026), formes de Brun et al. 1992 recalées par M. Lehning et S. Bellaire. Croissance des faces : 📚 Marbouty 1980. Neige humide : 📚 Brun 1989.

| Régime | Évolution |
|---|---|
| Sec, dendritique, G < 5 | dd/dt = −3·10⁸ c |
| Sec, dendritique, G ≥ 5 | dd/dt = −1.5·10⁸ c √G |
| Sec, G < 5 | ds/dt = (5 − G)·0.5·10⁸ c, ou (5 − G)·0.2·10⁸ c·s si s < 0.49 (arrondissement) ; mûrissement lent de gs ⚙️ |
| Sec, G ≥ 5 | ds/dt = −(G − 5)·0.5·10⁸ c / 17 : un gradient modéré ne fait presque plus de faces en quelques jours (avant, loi de Crocus en G^0.4, environ 50 fois plus rapide à 8 K/m) |
| Sec, G > 15 | en plus, croissance des faces (Marbouty) : dgs/dt = f(T)·h(ρ)·g(G) × 0.09 mm/j |
| Humide | dd/dt = −θ³/16, ds/dt = +θ³/16 (θ en % massique) ; croissance dv/dt = 1.28·10⁻⁸ + 4.22·10⁻¹⁰ θ³ mm³/s (Brun 1989) |

**Classification** (⚙️, cohérente avec Fierz 2009) :
- IF si ρ > 700 ; SH (givre) ; MF / MFcr si la couche a été humide ;
- PP si d > 0.75 et âge < 48 h ; DF si d > 0 ;
- Les grains non dendritiques sont classés DH si s < 0.1 et gs > 1.5 mm, puis FC si s < 0.4. Parmi les grains arrondis, le modèle distingue RGwp quand la part éolienne dépasse 40 % et RG dans les autres cas.

**Givre de surface** (📚 Föhn 2001 ; Hachikubo & Akitaya 1997) : il se forme par dépôt de vapeur (LE > 0) quand le vent est inférieur à 4 m/s, que Ts < −0.5 °C, que le ciel est dégagé (CC < 0.5) et qu'il ne précipite pas.
- Densité 100 kg/m³ ; gs = 1 + 25·M mm.
- Il est détruit par un vent supérieur à 7 m/s.
- Un givre de moins de 0,03 kg/m² peut être incorporé à la neige voisine lors de l’enfouissement. Les autres contacts avec du givre sont protégés. Sous faible gradient, un plancher de sphéricité de 0,01 dans le taux évite un blocage à zéro.

### D7. Eau liquide (`water.js`)
- Rétention capillaire (📚 Coléou & Lesaffre 1998) : W_max = 0.057·Φ/(1−Φ) + 0.017 (fraction massique), plafonnée à 15 %. ⚙️
- Le schéma « bucket » descendant fonctionne quatre fois par heure. Le regel consomme le froid de chaque couche avant transfert. La fraction transférée est v·dt/(h+v·dt) sur l’excédent, avec v = 0,3 m/h, divisé par dix dans la croûte ou la glace. Une barrière capillaire réduit encore le passage de 70 % au-dessus de grains deux fois plus gros et secs. Ces paramètres sont expérimentaux.
- Le seuil de croûte utilise la masse regelée cumulée (5 % de la glace et densité sèche supérieure à 250 kg/m³). Un cycle est compté lors du retour par regel à une masse liquide inférieure à 10⁻⁶ kg/m².
- Volume d'eau ≤ volume poreux ; ce qui sort par la base devient du ruissellement.
- Option prévue mais non implémentée : équation de Richards (✅ Wever et al. 2014).
- **Indice LWC** (📚 Mitterer et al. 2011) : teneur moyenne en eau des 50 cm supérieurs / 3 %.

### D8. Transport par le vent (`wind.js`, `simulation.js`)
- **Relief proche** (`terrainWind`, désactivé par défaut). Utilise les altitudes à 150 et 400 m du calcul d’horizon pour moduler le vent de crête et répartir les dépôts en combe ou par vent de travers. L’export donne le multiplicateur `terrain_factor` si le vent d’altitude est corrigé et la part latérale `wind_cross24_mm` déjà incluse dans `wind24_mm`. Voir le [protocole et les limites](VENT-RELIEF.md).
- Seuil (📚 Li & Pomeroy 1997) : U₁₀t = 9.43 + 0.18 T + 0.0033 T². Il est abaissé à 5 m/s pour la neige fraîche dendritique, et infini pour la neige humide ou croûtée.
- Flux de saltation (✅ Pomeroy & Gray 1990 sous la forme de Liston & Sturm 1998, éq. 2, 5 et 6, lues dans l'article) : u* = U κ / ln(10 / z0), avec z0 = 0.12 u*² / (2g) pendant la saltation (au moins `z0`) ; Q = (0.68 / u*)(ρa / g) u*t (u*² − u*t²) kg/m/s ; u*t tiré du seuil à 10 m. Masse déplacée : Q × 3600 / `windDriftLength` (kg/m²/h), avec `windDriftLength` = **40 m**, longueur de pente sous la crête où la neige se dépose ⚙️. Le transport en suspension n'est pas modélisé. L'ancienne loi cubique (0.003·(U − U_t)³) était presque nulle juste au-dessus du seuil : 47 h de transport à 2500 m du 9 au 14/12/2026 n'avaient déposé que 0.1 kg/m² ; la saltation en dépose 9 à 10 kg/m² en SE et S (≈ 4 cm de plaque).
- Vent de transport pris à l'altitude des crêtes qui dominent la pente : site + `ridgeHeight` = **300 m** ⚙️ (la neige qui charge une pente vient des crêtes au-dessus).
- Seuil calculé par versant sur la première couche sous le givre de surface et sous les pellicules de moins de 5 mm (le givre est emporté avec la neige meuble qu'il recouvre). ⚙️ Avant, une pellicule de givre de 0 cm sur 40 kg/m² de neige fraîche portait le seuil à 8,5 m/s.
- **Vent de crête**. Sur les pentes avec transport activé, la redistribution, la densité initiale de la chute, la fragmentation et le tassement éolien utilisent le même vent. Par défaut, il vaut 0,6 fois le vent libre interpolé à la hauteur des crêtes entre 850 et 700 hPa. Si les données d’altitude sont incomplètes ou si l’option est désactivée, le vent local à 10 m prend le relais. Ce dernier pilote aussi le bilan d’énergie, le givre et le témoin à plat. Le facteur 0,6 provient d’un calage du 01/11 au 16/12/2026 sur dix stations de haute montagne (biais +0,05 m/s, écart quadratique 2,29 m/s, 630 h au-dessus de 7 m/s pour 933 mesurées). Son usage pour la microstructure sur les pentes reste expérimental.
- **Stock avant la chute**. Le calcul additionne les masses solides jusqu’à la première couche de densité sèche supérieure à 300 kg/m³, croûte, glace ou couche contenant plus de 0,01 kg/m² d’eau liquide. Il n’interrompt plus le comptage après 60 kg/m². Pour chaque couche épuisée, le temps consommé est soustrait de l’heure et le seuil d’érosion est recalculé sur la nouvelle surface.
- **Rafales**. Le [maximum à 10 m d’Open-Meteo](https://open-meteo.com/en/docs) porte sur l’heure écoulée. Les imports infrahoraires retiennent le maximum disponible. Le diagnostic exige une vitesse, une direction et une rafale de même provenance. Il suppose que la rafale suit la direction du vent local. Il apparaît sur une pente exposée avec un stock mobilisable, sans érosion calculée, si le vent local ne franchit pas le seuil et que la rafale le franchit. Les scénarios synthétiques génèrent une rafale indicative égale à 1,5 fois le vent. Cette information n’affecte ni la masse ni le verdict. Le CSV fournit `VWt_ms`, `DWt_deg`, `VWmax_ms`, `wind_stock_mm`, `wind_threshold_ms` et `gust_only` (vide si indisponible).
- Redistribution : érosion sur les expositions au vent (cos(aspect − DW) > 0.3), dépôt proportionnel sous le vent ; 20 % perdus par sublimation. ⚙️ inspiré de ✅ SnowTran-3D (Liston et al. 2007).
- La neige en cours de chute est redistribuée au-dessus de 5 m/s, indépendamment de la disponibilité de neige ancienne. Le dépôt forme une plaque à vent : ρ = `windSlabRho` = 260 kg/m³, grains fragmentés.
- Le modèle regroupe jusqu'à six heures consécutives de dépôt de neige érodée. La neige qui tombe rejoint le dépôt de la même heure. Dès la première heure sans dépôt, la neige fraîche forme une couche distincte au-dessus de la plaque. Les propriétés des grains et l'âge sont pondérés par la masse, la température par la capacité calorifique. Les règles de remaillage de D9 s'appliquent ensuite, notamment pour les pellicules enfouies de moins de 1 mm.
- ⚙️ La **part éolienne** estime la proportion de neige transportée dans la masse solide. À chaque heure, le modèle compte le dépôt de neige érodée (`windIn`) et le surplus local de neige en cours de chute (`windSnow`). Ce dernier est déjà inclus dans la chute locale. La charge totale vaut donc `snowfall + windIn`. La rosace affiche les apports bruts des 24 dernières heures, `wind24 = windIn24 + windSnow24`. En début de simulation, seules les heures disponibles sont cumulées. Le CSV expose le surplus horaire et les trois cumuls en millimètres d'équivalent eau.
- Le mélange conserve la masse solide transportée. Le tassement et la subdivision conservent sa proportion. La fonte, la sublimation et l'érosion enlèvent une fraction homogène de la couche. Le modèle ne suit plus l'origine de l'eau liquide. Le regel et les dépôts de vapeur ajoutent de la glace sans origine éolienne. Dans l'analyse de sensibilité, la hauteur équivalente est la somme des épaisseurs multipliées par la part éolienne de chaque couche.
- Pour la comparaison à ESNEIGE, le modèle retient une surface soufflée si la part éolienne de la couche supérieure dépasse 40 %. Ce seuil est une convention de classement du modèle.

### D9. Gestion des couches (`layering.js`)
- Épaisseur maximale selon la profondeur : 3 cm (< 30 cm), 8 cm (< 1 m), 20 cm (< 2 m), 40 cm au-delà.
- Pellicules : une couche enfouie de moins de 1 mm (`PELLICLE`), hors givre de surface, est absorbée par la couche du dessous. Si elle manque ou si c'est du givre, c'est la couche du dessus. L'hôte reçoit la masse, l'eau et la chaleur. Il garde son identité, ses marqueurs (croûte, plaque) et son historique de regel. La couche de surface n'est jamais absorbée : elle peut encore s'épaissir. ⚙️ Ces résidus, comme une lentille de glace de 0.05 mm après une fonte presque complète ou une facette de 0.4 mm entre croûte et givre, portaient des marqueurs qui les protégeaient de toute fusion. Ils dominaient aussi l'approche relative (RTA), normalisée sur tout le profil. Sur une saison synthétique, les départs de plaque sur croûte (32) ou sur grains de fonte (8) disparaissent, et les heures où un départ naturel est possible baissent de 11 %. Le journal comptait en revanche plus de départs humides (480 → 874). Ce défaut de comptage est corrigé depuis (voir l'effet d'un départ sur le manteau, plus bas).
- Fusion des couches minces et semblables (même type, Δρ < 25, Δgs < 0.25 mm, dépôt à moins de 3 jours d'écart).
- Cible de 60 couches réglable de 10 à 250. Une limite entre types persistants, plaques, croûtes, ou un contraste marqué peut imposer davantage de couches. Le calcul de fissure regroupe les épaisseurs des cellules contiguës du même dépôt, de même type et sans rupture de dureté.

## E. Mécanique et stabilité (`js/mechanics/`)

| Grandeur | Formule codée | Source |
|---|---|---|
| Résistance au cisaillement τ_p | τ = c + φ·σ_n (kPa), σ_n = contrainte normale ; r = ρ/ρ_glace. PP : c = 2.85 r^1.13, φ = 0.08c + 0.056 + 0.022σ_n ; DF : 8.75 r^1.54 ; RG/RGwp : 7.39 r^1.20 ; MF : 21 r^1.24 ; ces trois-là avec φ = 0.08c + 0.224 ; FC/DH : 18.5 r^2.11 sans gain de charge (φ = 0) ; croûte de regel MFcr : c = 4 kPa ; glace IF : 50 kPa | ✅ code source de SNOWPACK (`StabilityAlgorithms::setShearStrengthDEFAULT`, vérifié le 17/12/2026), d'après Jamieson & Johnston 1998 et 2001. IF : ⚙️ |
| Givre de surface enfoui SH | c = 0.429 + 0.0138·âge (j) + 1.12·W·g/1000 − 0.596·profondeur (m) + 0.0785·HS (m) − 27.1·épaisseur (m) + 0.0202·T (°C), au moins 0.1 kPa ; φ = 0 | ✅ régression de B. Jamieson (14/02/2003), modèle `sh_mod = 2` de SNOWPACK |
| Conséquence sur les scénarios | « Givre enfoui » : tempête portée à 60 cm pour que la couche de givre cède seule. « Plaque à vent » : plus de départ spontané avec ces lois ; le scénario illustre un déclenchement par un skieur (SK ≈ 0.1 sous la plaque) | ⚙️ |
| Interface | la cohésion d'une couche est plafonnée par celle de la couche du dessus ; Sn38 et SK38 utilisent σ_n à 38°, Sn et SK σ_n à la pente réelle | ✅ SNOWPACK (`strength_upper`) |
| Eau liquide | τ × (1 − min(0.8, 10·θ_w)) | ⚙️ propre à Avalaaaanche (SNOWPACK n'affaiblit pas explicitement) |
| Effet de l'eau | × (1 − min(0.8, 10·θw)) | ⚙️ |
| Module d'Young | E = 1.873·10⁵ · e^(0.0149 ρ) Pa | 📚 Scapozza 2004, utilisé par Gaume et al. 2017 |
| Résistance à la traction | σ_t = 2.4·10⁵ (ρ/ρ_i)^2.44 Pa | 📚 Sigrist 2006 |
| Dureté main | densité → F/4F/1F/P/K/I selon le type | ⚙️ d'après les relations de Geldsetzer & Jamieson 2000 |
| **Sn38** (naturel) | τ_p / (W g sin ψ cos ψ) | 📚 Föhn 1987 ; ✅ doc. SNOWPACK |
| **SK38** (skieur) | τ_p / (τ_g + Δτ), avec Δτ = 2R cos α sin²α sin(α+ψ)/(π D′), maximisé en α ; R = 1500 N/m ; D′ = D − P_k et P_k = min(0.8 HS, 34.6/ρ₃₀). Couches au-dessus de P_k + 10 cm exclues | ✅ Jamieson & Johnston 1998 ; ✅ Monti et al. 2016 ; ✅ Schweizer 1997 (rapport SLF) |
| **Longueur critique rc** | rc = Λ[−τ_g + √(τ_g² + 2σ_n(τ_p − τ_g))]/σ_n, avec Λ = √(E′ D D_wl / G_wl), E′ = E/(1−ν²), ν = 0.2 | ✅ Gaume et al. 2017 ; ✅ Richter et al. 2019. ⚠️ Écriture reconstituée, à confronter à l'éq. de l'article |
| **Seuils structurels (« lemons »)** | gs ≥ 1.25 mm ; Δgs ≥ 0.75 mm ; dureté ≤ 1.3 ; Δdureté ≥ 1.7 ; type persistant ; profondeur 0.18–0.94 m | 📚 Schweizer & Jamieson 2007 |
| **RTA** | moyenne des 6 variables normalisées dans le profil ; seuil 0.75 | ✅ Monti & Schweizer 2013 ; ✅ Monti et al. 2014 |
| **Alerte complémentaire de surcharge** | Sn < 1.2 sur une couche, et au moins 5 kg/m² apportés en 72 h (chute et dépôt du vent) | ⚙️ Sans surcharge récente, le manteau s'adapte : sur le banc BERA, un givre enfoui à 1.5–1.8 m restait à Sn ≈ 1 pendant trois semaines (19 jours d'alarme). Ancien seuil de 5 cm : 750 → 761 jours cohérents (10 cm : 760, 20 cm : 759) |
| **Règle d'humidité de surface** (`wetSurfaceRule`) | Pentes ≥ 30° : « fragile » si les 20 cm supérieurs contiennent en moyenne au moins 2 % d'eau ; « instable » si, en plus, une couche des 30 cm supérieurs contient au moins 6 % d'eau et le double de la couche du dessous (eau qui s'accumule sur une barrière capillaire). Plancher seulement | ⚙️ L'indice de Mitterer (moyenne sur 50 cm) dilue une neige récente mouillée posée sur une neige sèche : Aravis 2500 m S, 16/12/2026 15 h, 17 cm à 3.6 %, 8.9 % à leur base, indice 0.47. Seuil de 2 % calé sur le banc BERA des Aravis (758 → 761 jours cohérents sur 984, aucune alarme en plus ; 3 % : sans effet) |
| **Règle de neige fraîche** (`newSnowRule`) | Neige fraîche des 72 dernières heures sur l'orientation (chute et dépôt du vent, nette du tassement) comparée à une quantité critique : 15 cm si vent de crête moyen ≥ 7 m/s ou T ≤ −8 °C pendant la chute, 40 cm si vent < 4 m/s et T > −3 °C, 25 cm sinon. Au-delà, le verdict passe au moins à « fragile » ; au double, à « instable ». Plancher seulement : ne rend jamais le verdict plus rassurant | 📚 W. Munter, méthode 3×3 (1997), fourchettes 10–20 / 20–30 / 30–50 cm, milieux retenus ⚙️. Ajoutée parce que l'indice skieur ne voit pas une neige fraîche plus mince que la pénétration du ski (comme SNOWPACK) |
| **Couche critique** | SK minimal parmi les couches dont RTA ≥ 0.75, qui franchissent au moins 4 seuils structurels, ou qui sont l'interface sous une plaque récente (âge moyen < 72 h, couche plus vieille d'au moins 24 h). **Sans candidate, pas de couche critique** : pas de repli sur le SK minimal du profil (il désignait une couche homogène juste sous la pénétration du ski, où la charge est concentrée). Les départs naturels restent évalués couche par couche (Sn) | ✅ Monti et al. 2014 (approche RTA + SK38) ; ⚙️ critère « plaque récente » pour les problèmes neige fraîche / neige ventée (EAWS). Corrigé après comparaison au BERA Aravis du 17/12/2026 : sans couche structurellement faible, l'ancien repli donnait « Instable » partout (SK38 0,3–0,5) pour un risque 2 |
| **P. d'instabilité (indicative)** | combinaison logistique de SK, rc, des seuils structurels et de la persistance du type | ⚙️ **Ce n'est pas** le modèle de forêt aléatoire de ✅ Mayer et al. 2022 (P_unstable), qui nécessite les arbres entraînés. Intégration possible depuis leur dépôt de code |
| **Problème avalancheux** | neige fraîche (HN72 > 30 cm), neige soufflée (redépôt et surplus pendant la chute > 5 kg/m² en 24 h), couche persistante (SK < 1.3 sur FC/DH/SH), neige mouillée (LWC ≥ 0.8) | ⚙️ d'après la typologie EAWS |

## E bis. Déclenchement et écoulement (`js/terrain/release.js`, `flow.js`)

### Critères de départ naturel
Évalués chaque heure sur chaque exposition, pour une pente ≥ 28°.

**Effet d'un départ sur le manteau** (`releaseRemovesSnow`). Par défaut (`false`), un départ simulé est un diagnostic : il est journalisé et animé, mais la neige reste sur la pente. La colonne représente un versant type, pas un couloir précis, et l'avalanche prédite peut ne pas avoir eu lieu ; la retirer faussait toute la suite de la saison (cas Aravis 2026 : versant sud à 2000 m vidé à 0 cm contre 80 cm observés). Un épisode n'est journalisé qu'une fois. Il se termine quand les conditions manquent pendant au moins `releaseCooldownH` heures (6 h) : la nuit qui sépare deux après-midi de fonte, pas une heure de répit. Une plaque est identifiée par sa couche fragile : une autre couche qui cède est un autre départ. Un départ humide ou sans cohésion n'est identifié que par son type, car le front d'humidité change de couche d'heure en heure au sein du même épisode. ⚙️ Avant, chacun de ces changements et chaque répit d'une heure ajoutaient un départ : 874 départs humides pour 240 épisodes continus sur une saison synthétique, 170 désormais ; 114 → 57 sur le scénario « fonte de printemps ». Le verdict « Avalanche » apparaît à l’heure journalisée. À chaque heure où le moteur détecte les conditions d’un départ, le verdict reste au moins « Instable », même en l’absence de nouvelle entrée au journal et de couche critique pour le skieur. Une accalmie pendant un épisode rétablit l’évaluation horaire habituelle. Avec `true`, la plaque est retirée de la colonne et un délai de `releaseCooldownH` sépare deux départs.

1. **Plaque sèche**
   - Sn < seuil × (1 + 0.3·min(1, charge brute sur 24 h / (30 kg/m²))). Le seuil est relevé pendant un chargement rapide ⚙️ ; l'effet de la vitesse de chargement est décrit qualitativement dans 📚 Schweizer et al. 2003.
   - Plaque ≥ `naturalMinSlab` (20 cm) avec ρ ≥ 100 kg/m³ (cohésion requise pour propager, 📚 Reuter & Schweizer 2018).
   - rc < 2 × `rcThreshold`.
   - Les départs spontanés de plaque et les tests skieur privilégient le problème « persistant » si la couche fragile est de type FC, DH ou SH. Sinon, le classement est « neige soufflée » si l'un des deux critères ci-dessous est rempli, et « neige fraîche » dans les autres cas. Cette attribution ne modifie aucun critère de rupture.
   - **Composition** (`drift`). Plus de 40 % de la masse solide au-dessus de l'interface provient du transport. Les hachures de la stratigraphie utilisent ce même seuil par couche individuelle.
   - **Plaque mixte chargée par le vent** (`mixed`, convention expérimentale). Au-dessus de l'interface, on recherche un ensemble continu de couches de moins de 72 h, de teneur en eau liquide volumique ≤ 3 % et de densité sèche ≥ `minSlabRho` (100 kg/m³ par défaut). Cet ensemble doit atteindre `minSlabThickness` (10 cm verticaux par défaut) et contenir encore strictement plus de 5 kg/m² de masse solide transportée. L'âge est celui des couches après remaillage. Ce critère réutilise des seuils de l'outil, sans calibration indépendante sur des observations de plaques. Il estime une contribution à la charge, sans mesurer le durcissement dû au vent.
   - En l'absence de rupture, la plaque entière doit atteindre les minima d'épaisseur et de densité. Pour une plaque mixte, seules les interfaces candidates du test skieur sont retenues. Le seul minimum de Sn ne suffit pas. Le transport des dernières 24 h reste un signal indépendant.
2. **Neige humide** : indice LWC ≥ seuil et pente ≥ 30°. Le plan de rupture est la plus basse interface où l'eau arrive sur une couche plus sèche, à plus gros grains, sur une croûte ou sur un type persistant. Si l'indice dépasse 1.5 × le seuil, la rupture se fait dans les 30 cm supérieurs. 📚 Mitterer et al. 2011 ; Wever et al. 2016.
3. **Avalanche de neige sèche sans cohésion** : pente ≥ 40°, HN24 ≥ 25 cm, neige fraîche de densité < 110 kg/m³. ⚙️
4. En mode de retrait uniquement, après un départ, les couches au-dessus du plan de rupture sont retirées de l'exposition. Le givre restant est divisé par deux. On respecte un délai de 6 h avant un nouveau départ.

### Test skieur
Le test parcourt les candidates par SK croissant et retient la première qui vérifie toutes les conditions. Il se fait sur l’instant choisi et ne modifie pas la simulation. La pente doit atteindre 28°, SK doit être inférieur à `sk38Threshold` et rc inférieur à 1,6 × `rcThreshold`. La profondeur verticale est au plus de 1,5 m et la densité de la plaque atteint au moins 0,8 × `minSlabRho`. L’épaisseur de rupture affichée est mesurée perpendiculairement à la pente.

Un test positif impose au minimum « Instable » dans le bandeau et la rosace. Le verdict utilise le même test que le simulateur, y compris les paramètres personnalisés. L’ancien raccourci SK < 1 et rc < 0,6 m pouvait annoncer un déclenchement sur des pentes en dessous du seuil de 28°. Si le test échoue, une couche candidate avec SK < 1,3 donne au moins « Fragile ». Les autres alertes restent indépendantes.

### Taille
Masse = largeur × longueur de la zone de départ × épaisseur × densité. Taille = log₁₀(masse en t), arrondie à la demi-classe : 1 ≈ 10 t … 5 ≈ 10⁵ t. 📚 classes canadiennes et EAWS (McClung & Schaerer).

### Écoulement : Voellmy-Salm
Modèle du centre de masse (📚 Voellmy 1955 ; Salm 1993 ; Christen et al. 2010, RAMMS) :

dv/dt = g sin θ − μ g cos θ − g v²/(ξ h)

- μ = 0.2 + 0.06·max(0, 3 − taille) : RAMMS recommande des frottements plus forts pour les petits volumes ⚙️.
- ξ = 2000 m/s² ; hauteur d'écoulement h = clamp(2D, 0.5, 4) m. ⚙️
- Couloir : départ à la pente choisie, couloir, puis zone d'arrêt à `runoutAngle`. On calcule la vitesse maximale, la distance d'arrêt, l'angle α (📚 analogue de l'angle de portée de Lied & Bakkehøi) et la pression ρv²/1000 kPa avec ρ = 300 kg/m³.

## E ter. Confrontation au BERA (`js/forcing/bra.js`)

Les bulletins d'estimation du risque d'avalanche de Météo-France sont archivés au format XML sur data.gouv.fr, un fichier par massif et par jour de rédaction (`AAAA/MM/JJ/xml/Massif_AAAAMMJJhhmmss.xml`, accès direct depuis le navigateur). Le bulletin rédigé le jour J vaut pour J+1 ; l'archive est mise en ligne avec environ un jour de retard. ✅ https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/

- **Lus** : risque par tranche d'altitude (RISQUE1 sous ALTITUDE, RISQUE2 au-dessus), risque maximal, pentes sensibles (PENTE), titre, départs spontanés et provoqués, hauteurs de neige nord/sud par niveau d'altitude (ENNEIGEMENT du jour et historique BSH sur 7 jours), neige fraîche sur 24 h.
- **Hauteur de neige** : interpolée linéairement à l'altitude du site entre les niveaux publiés (pas d'extrapolation au-dessus du plus haut). Versant nord pour N, NE, NW ; sud pour S, SE, SW ; moyenne des deux pour E, W et le terrain plat. Elle s'affiche en losanges sur le graphique Météo.
- **Écart de niveau** : le verdict simulé à midi (heure de Paris) est comparé à l'indice du BERA à l'altitude du site. Fourchettes admises : Stable 1–2, Fragile 2–3, Instable ou départ 3–5. Les cas non évaluables sont exclus du décompte. Hors fourchette : « l'outil est plus alarmiste » (BERA plus bas) ou « plus rassurant » (BERA plus haut). ⚙️ Choix pédagogique, pas une mesure de performance : le BERA couvre un massif entier, la simulation une pente idéale.
- **Archive depuis 2016** : les noms de fichiers ont changé en décembre 2023 (`ARAVIS_…` → `Aravis_…`, `ASPE-OSSAU_…` → `Aspe Ossau_…`, `ANDORRE_…` → `Andorre (massif)_…`). Le massif est retrouvé par une clé commune : majuscules sans accents, séparateurs unifiés, sans « (massif) ». Cette clé a été vérifiée par l'attribut ID sur les 36 massifs, de 2017 à 2026. Le massif 20 a un alias, car il est aussi publié sous « Embrunnais Parpaillon ». ⚙️ Avant cette correction, aucun bulletin antérieur à décembre 2023 n'était trouvé. Les anciens bulletins n'ont pas d'élément TITRE. Dès 2020 environ, leur texte de stabilité commence par un titre en majuscules, repris comme titre ; avant, le titre reste vide. Ils embarquent aussi des images (environ 190 Ko par bulletin), téléchargées sans être lues. L'archive a des trous : par exemple, aucun bulletin Haut-Var Haut-Verdon du 30/01 au 01/02/2018.
- **Téléchargement** : 8 requêtes en parallèle au plus, délai maximal de 15 s par requête avec une nouvelle tentative (le serveur laisse parfois des requêtes sans réponse) ; les jours en échec sont signalés et repris au chargement suivant.
- Premier essai (Aravis, 2000 m, versant N, Open-Meteo du 01/11 au 17/12/2026) : 41 bulletins, 28 jours cohérents, 10 où l'outil est plus alarmiste, 3 où il est plus rassurant (épisodes de risque 3 des 11–12/12 et 16/12, liés à la neige humide en adret et aux plaques à vent, que la simulation ne voit pas en versant nord).

## F. Sorties
- Stratigraphie temps × hauteur, colorée par type de grain (couleurs IACS), densité, température, eau, SK, rc ou date de dépôt.
- Profil : pyramide de dureté, T(z), ρ(z), eau liquide, couche critique.
- La rose des huit expositions affiche par défaut le verdict complet de chaque pente à l’heure du curseur. Le centre indique la hauteur à plat. Le violet marque un départ simulé à cet instant. Le symbole « ! » rappelle un départ survenu au cours des 24 dernières heures.
- Le sélecteur isole aussi SK, Sn sur la pente, la longueur critique de fissure de la couche retenue pour le skieur (cm), la teneur volumique moyenne en eau sur les 20 cm superficiels disponibles (%), la neige récente avec dépôts avant tassement sur 72 h (cm) ou les apports bruts du vent sur 24 h, redépôt et surplus pendant la chute compris (kg/m²). Les bornes des dégradés servent à la lecture. Le gris en mode SK ou rc indique une absence de couche critique identifiée et peut coexister avec un verdict global instable.
- Survoler ou toucher un secteur affiche son diagnostic. Lorsque la rose a le focus, les flèches changent de versant et la touche Début sélectionne le plat.
- Versant animé : propagation de la fissure, couronne, écoulement, nuage de poudre, angle α.
- Journal des avalanches.
- Exports : CSV, PNG, CAAML v6 (profil, schéma simplifié), SMET, session JSON.

---

## Sources

### Modèles de référence
- SNOWPACK, documentation SLF ✅ https://snowpack.slf.ch/doc-dev/html/general.html · références ✅ https://snowpack.slf.ch/doc-dev/html/references.html · CSDMS ✅ https://csdms.colorado.edu/wiki/Model:SNOWPACK
- Bartelt P., Lehning M. (2002). A physical SNOWPACK model for the Swiss avalanche warning, Part I. *CRST* 35. Lehning et al. (2002a, b), Parties II et III ; Lehning et al. (1999). 📚
- Vionnet V. et al. (2012). The detailed snowpack scheme Crocus and its implementation in SURFEX v7.2. *GMD* 5, 773–791 ✅ https://gmd.copernicus.org/articles/5/773/2012/
- Lafaysse M. et al. (2026). Crocus 3.0.2 / ESCROC. *GMD* 19, 6273 ✅ https://gmd.copernicus.org/articles/19/6273/2026/
- Wever N. et al. (2014). Solving Richards equation for snow improves snowpack meltwater runoff estimations. *TC* 8, 257 ✅ https://tc.copernicus.org/articles/8/257/2014/
- Brun E. et al. (1992). A numerical model to simulate snow-cover stratigraphy for operational avalanche forecasting. *J. Glaciol.* 38. Brun E. (1989), métamorphose humide. Marbouty D. (1980), croissance des faces. Anderson E. (1976) ; Jordan R. (1991), SNTHERM. 📚

### Classification
- Fierz C. et al. (2009). *The International Classification for Seasonal Snow on the Ground*. UNESCO-IHP ✅ https://unesdoc.unesco.org/ark:/48223/pf0000186462 · PDF ✅ https://data.eol.ucar.edu/file/download/5570CC6F1F474/IntClassificationSnowOnGround.pdf

### Stabilité et mécanique
- Föhn P. (1987). The stability index and various triggering mechanisms. IAHS 162. 📚
- Jamieson B., Johnston C. (1998). Refinements to the stability index for skier-triggered dry-slab avalanches. *Ann. Glaciol.* 26 ✅ https://www.cambridge.org/core/services/aop-cambridge-core/content/view/C98D8165A70489B09F92826921133346/S0260305500014993a.pdf
- SNOWPACK, code source (WSL/SLF), `snowpack/StabilityAlgorithms.cc` et `snowpack/Stability.cc`, consulté le 17/12/2026 sur git.wsl.ch (copie publique du dépôt). ✅
- Jamieson B., Johnston C. (2001). Evaluation of the shear frame test for weak snowpack layers. *Ann. Glaciol.* 32 ✅ https://www.cambridge.org/core/journals/annals-of-glaciology/article/evaluation-of-the-shear-frame-test-for-weak-snowpack-layers/4791931D28175E01ED68D28281308453
- Schweizer J. (1997). Rapport SLF sur l'indice de stabilité ✅ https://www.slf.ch/fileadmin/user_upload/WSL/Mitarbeitende/schweizj/Schweizer_Stability_Index_IB712_1997.pdf
- Monti F. et al. (2016). Snow instability evaluation: calculating the skier-induced stress in a multi-layered snowpack. *NHESS* 16, 775 ✅ https://nhess.copernicus.org/articles/16/775/2016/nhess-16-775-2016.pdf
- Monti F., Schweizer J. (2013), RTA. Monti F. et al. (2014), stabilité simulée ✅ https://www.wsl.ch/fileadmin/user_upload/WSL/Mitarbeitende/schweizj/Monti_etal_Simulated_snow_stability_ISSW2014.pdf. Détection des couches fragiles (2012) ✅ https://www.wsl.ch/fileadmin/user_upload/WSL/Mitarbeitende/schweizj/Monti_etal_Weak_layer_detection_ISSW_2012.pdf
- Schweizer J., Jamieson B. (2007). A threshold sum approach to stability evaluation of manual snow profiles. *CRST* 47. 📚
- Gaume J. et al. (2017). Modeling of crack propagation in weak snowpack layers using the discrete element method. *TC* 11, 217 ✅ https://tc.copernicus.org/articles/11/217/2017/
- Richter B. et al. (2019). Validation of snowpack-simulated critical crack length. *TC* 13, 3353 ✅ https://tc.copernicus.org/articles/13/3353/2019/
- Mayer S. et al. (2022). A random forest model to assess snow instability from simulated snow stratigraphy. *TC* 16, 4593 ✅ https://tc.copernicus.org/articles/16/4593/2022/
- Mitterer C. et al. (2011) ; Wever N. et al. (2016), indice LWC et activité avalancheuse humide. 📚
- Scapozza C. (2004), module d'Young ; Sigrist C. (2006), résistance à la traction ; Geldsetzer T., Jamieson B. (2000), densité et dureté ; Jamieson B., Schweizer J. (2000), givre enfoui. 📚

### Départ et dynamique
- Reuter B., Schweizer J. (2018). Describing snow instability by failure initiation, crack propagation, and slab tensile support. *GRL*. 📚
- Gaume J. et al. (2018). Dynamic anticrack propagation in snow. *Nature Communications*. 📚
- Schweizer J., Jamieson B., Schneebeli M. (2003). Snow avalanche formation. *Rev. Geophys.* 41. 📚
- Voellmy A. (1955) ; Salm B. (1993) ; Christen M., Kowalski J., Bartelt P. (2010). RAMMS. *CRST* 63. 📚
- Perla R., Cheng T., McClung D. (1980). A two-parameter model of snow-avalanche motion. *J. Glaciol.* 26. 📚
- McClung D., Schaerer P. *The Avalanche Handbook* (4ᵉ éd. 2022). EAWS ✅ https://www.avalanches.org

### Vent
- Pomeroy J. (1989). A process-based model of snow drifting ✅ https://research-groups.usask.ca/hydrology/documents/pubs/papers/pomeroy_1989.pdf · Pomeroy J., Gray D. (1990). 📚
- Li L., Pomeroy J. (1997). Estimates of threshold wind speeds for snow transport. *J. Appl. Meteor.* 📚
- Clifton A. et al. (2006). Snow saltation threshold measurements in a drifting-snow wind tunnel ✅ https://cambridge.org/core/services/aop-cambridge-core/content/view/41DC91459A55A5DA3F895F7DF7EA1BE5/S0022143000209337a.pdf
- Liston G. et al. (2007). Simulating complex snow distributions in windy environments using SnowTran-3D ✅ https://www.cambridge.org/core/product/9D28335437B0D4732991D0137A96EDFD

### Propriétés physiques
- Sturm M. et al. (1997), conductivité ; Calonne N. et al. (2011) ; Coléou C., Lesaffre B. (1998), rétention d'eau ; Konzelmann T. et al. (1994), LW ; Erbs D. et al. (1982), diffus ; Haurwitz B. (1945) ; Kasten F., Czeplak G. (1980) ; Louis J.-F. (1979). 📚

### Données
- Open-Meteo ✅ https://open-meteo.com ; format SMET (MeteoIO, SLF) ; CAAML v6 http://caaml.org
