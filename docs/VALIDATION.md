# Mesures et validation d’Avalaaaanche

Le [contrôle de l’effet du relief sur le transport de neige](VENT-RELIEF.md) compare les simulations avec et sans correction sur 16 stations Nivôse au premier trimestre 2025 et au premier trimestre 2026.

## Lire les résultats

L’onglet **Analyse** sert à examiner ce qui a changé pendant une heure et à comparer le modèle à des observations. La neige initiale est nulle. Pour étudier un épisode hivernal, charger autant que possible la météo depuis la fin de l’été précédent. La profondeur totale seule ne permet pas de reconstituer un profil ancien.

- **Bilan de neige** distingue la chute locale après redistribution, le dépôt de neige arrachée, l’érosion et le tassement. Les apports bruts en kg/m² sont la neige solide reçue et le dépôt, sans la pluie. La colonne suivante retire l’érosion. La variation de hauteur intègre aussi les autres processus, y compris les départs avec retrait. HN additionne les épaisseurs initiales de chute et de dépôt. Pour comparer une planche à neige, le banc utilise la chute seule avant tassement, sur le même intervalle. Cet indicateur peut différer d’un relevé de neige déjà tassée.
- **Interfaces** affiche les trois premières candidates classées par SK puis par longueur de fissure. Le test skieur parcourt toutes les candidates. Un identifiant associe origine et horodatage UTC en millisecondes. Les cellules issues d’une subdivision partagent cet identifiant. Une fusion conserve celui de la couche réceptrice. Une interface protégée peut maintenir le nombre de couches au-dessus de la cible. La reconstruction d’épaisseur reste une approximation du comportement en rupture.
- **Sensibilité** rejoue douze trajectoires par paires opposées avec la graine 42. Chaque perturbation est constante sur la série. Les amplitudes sont des hypothèses exploratoires. Les minima et maxima sont calculés uniquement sur les membres renseignés. Le nombre de membres peut donc varier selon la ligne. Le premier mouillage correspond au premier franchissement de 2 % d’eau volumique sur les 20 cm superficiels disponibles. La profondeur du givre désigne le premier givre enfoui. La ligne des plaques cumule les épaisseurs encore identifiées comme dépôts éoliens. Aucune fréquence ne représente une probabilité d’avalanche.
- **Écarts** affiche le biais signé simulation moins mesure, l’erreur absolue moyenne (MAE), la racine de l’erreur quadratique moyenne (RMSE) et le nombre de paires disponibles. Avec une station sélectionnée, le calcul télécharge un nouveau forçage à ses coordonnées et à son altitude. Deux colonnes planes indépendantes utilisent ensuite la météo brute puis la météo complétée par cette station. La hauteur observée ne corrige jamais le manteau.

### Météo et topographie

La température de l’air reste la loi de phase par défaut. L’option humide utilise TW ou l’approximation de Stull si l’humidité est disponible. L’option température et humidité est une logistique expérimentale centrée à 90 % HR avec une pente de 0,06 °C par point et une coupure des traces sous environ 1 %. Ses coefficients sont propres à ce projet. Voir [Froidurot et al.](https://journals.ametsoc.org/view/journals/hydr/15/2/jhm-d-13-073_1.xml) pour l’intérêt de l’humidité.

Le rayonnement [Open-Meteo](https://open-meteo.com/en/docs/historical-weather-api) est projeté au centre de l’heure écoulée. La même convention est supposée pour GLO des stations fusionnées. Pour les fichiers et scénarios, les flux sont supposés commencer à l’horodatage. L’inclinaison intervient une fois dans la projection du diffus. Le masque facultatif interroge [Open-Meteo, données Copernicus GLO-90](https://open-meteo.com/en/docs/elevation-api), sur 16 rayons et 6 distances de 150 m à 9 km. Il remplace la vue du ciel manuelle et masque le rayonnement direct. Les colonnes sont des versants types : la pente sur laquelle se trouve le point en est retirée. Un plan est ajusté aux altitudes à 150 et 400 m. Seul le relief qui dépasse ce plan côté amont, ou l'horizontale côté aval, est conservé. Sans ce retrait, un point sur un versant nord de 35° privait toutes les colonnes du soleil direct de l'hiver (colonne sud : −83 %), et la part de ciel visible comptait deux fois la pente. Pour la colonne orientée comme le versant, l'ombrage du versant lui-même passe par l'angle d'incidence. Les masques enregistrés avant ce changement sont écartés au chargement d'une session, car leurs altitudes n'étaient pas conservées. Il ne restitue ni la microtopographie ni les effets du relief sur le vent. Un capteur de rayonnement déjà ombragé peut donner lieu à une double atténuation locale.

La fusion optionnelle prend la station choisie et jusqu’à quatre autres avec température. Les poids dépendent de la distance et du dénivelé. La régression horaire de température est limitée entre −12 et +10 °C/km, avec repli au gradient standard si l’écart-type altitudinal pondéré est inférieur à 100 m. Au-delà de 500 m de dénivelé, les vents des stations sont écartés en mode réseau. Le vent de crête reste indépendant. Les précipitations mesurées remplacent localement le modèle sans multiplication. Les écarts orographiques restent possibles, en particulier de part et d’autre d’une crête. Les poids ne tiennent pas compte des frontières de massif.

Les mesures Météo-France de qualité 2 et les codes inconnus sont écartés. Les codes 0 et 1, les valeurs sans indicateur et le code 9 sont conservés. Le code 9 reçoit un demi-poids en réseau. Les sources et codes disponibles sont conservés dans le JSON. Les champs TD, WW, DIR, CHARGENEIGE et les températures souterraines sont archivés pour contrôle, sans assimilation directe. Les cumuls 1, 3 et 6 h sont comparés séparément. La disponibilité dépend de la station.

Les fichiers sont contrôlés sur toute la chronologie. Doublons, absence de température sur une ligne ou trou supérieur à six heures entraînent un refus. Un trou isolé est interpolé pour les variables continues, avec une direction circulaire. Faute de cumul, la précipitation y vaut zéro par hypothèse. Pour une cadence régulière pluri-horaire, le cumul est réparti sur l’intervalle suivant. Les données de la dernière ligne ne sont pas extrapolées.

### Autres séries

Dans **Analyse**, charger un CSV de référence déjà limité au site, à l’altitude, à la pente et à l’exposition affichés. L’heure UTC est obligatoire. Une seule ligne par heure, champs vides pour les absences. Aucune interpolation. Exemple de format avec valeurs fictives.

```csv
time,HS_m,SWE_mm,TSS_C,HN6_cm,runoff24_mm
2025-02-01T06:00:00Z,1.25,315,-5.2,6,
```

Le lecteur accepte également les colonnes facultatives HN1_cm, HN3_cm, HN24_cm, HN72_cm, runoff_mm (horaire), albedo, ESNEIGE, FC_cm (−1 pour une absence constatée), wind_ms et BSO (0 ou 1). Les deux variantes BSO correspondent au transport sur au moins un versant et à la réception maximale d’au moins 0,1 kg/m² en une heure.

Les [archives nivo-météorologiques](https://www.data.gouv.fr/datasets/archive-reseau-nivo-meteorologique) sont une source d’observations possible. Pour les [simulations nivologiques Météo-France](https://www.data.gouv.fr/datasets/donnees-de-modele-de-simulation-nivologique), sélectionner la configuration comparable et convertir les unités et dates de validité dans le format ci-dessus. Il s’agit alors d’un écart entre modèles. Le lecteur ne décompresse pas directement les archives annuelles. Le BERA reste une comparaison à l’échelle du massif, distincte de ces métriques.

## Col de Porte · 18 hivers de 1993–94 à 2010–11

Source [Morin et al., PANGAEA, CC BY 3.0](https://doi.pangaea.de/10.1594/PANGAEA.774246) et [description des observations](https://essd.copernicus.org/articles/4/13/2012/essd-4-13-2012.html). Calcul à 1 325 m sur terrain plat sans transport, du 1er août au 31 juillet de chaque saison. Conversion de l’humidité spécifique avec la pression fournie. Appariement aux heures enregistrées. Les étés comprennent du forçage SAFRAN. Chaque heure disponible pèse le même poids, y compris les hauteurs nulles.

| Version ou phase | MAE hauteur (cm) | RMSE hauteur (cm) | MAE équivalent en eau (mm) | MAE surface (°C) | MAE densité (kg/m³) |
|---|---:|---:|---:|---:|---:|
| Ancienne version e619cc5, air | 6,50 | 10,60 | 26,84 | 1,24 | 54,44 |
| Actuelle, air | 6,60 | 10,77 | 26,87 | 1,24 | 56,16 |
| Température humide | 6,74 | 11,14 | 23,20 | 1,24 | 55,06 |
| Air et humidité | 8,89 | 14,20 | 38,67 | 1,28 | 60,01 |
| Phase imposée par les observations | 7,83 | 12,56 | 33,83 | 1,25 | 54,27 |

La comparaison historique exécute la colonne plane du moteur précédent avec les mêmes entrées. L’ensemble des changements ne donne pas de gain global de hauteur. L’erreur sur l’équivalent en eau diminue avec la température humide. L’écart malgré la phase observée suggère des compensations entre précipitation, densité et évolution du manteau. Les variantes sont conservées pour comparer ces effets.

La loi par défaut donne 103 632 paires de hauteur, 2 310 d’équivalent en eau, 52 877 de température superficielle sur neige et 303 profils. Le biais de hauteur est de −2,18 cm. L’erreur absolue moyenne de température interne est de 1,41 °C sur 2 114 points. Les densités sont comparées à mi-épaisseur de chaque couche observée là où le modèle a de la neige. Les nombres de paires diffèrent selon le modèle.

| Grain primaire présent dans le profil | Détecté | Manqué | Fausse présence |
|---|---:|---:|---:|
| Givre SH | 57 | 25 | 74 |
| Faces planes FC | 36 | 36 | 24 |
| Gobelets DH | 1 | 21 | 7 |

La présence quelque part dans le profil est un critère permissif. L’erreur de profondeur de la première occurrence est de 4,94 cm pour le givre et 10,29 cm pour les faces planes sur les seuls profils où ils sont présents des deux côtés. Le givre superficiel est inclus. Les croûtes ne sont pas harmonisées entre les nomenclatures CAAML et le simulateur. La détection des gobelets est insuffisante. Ces comparaisons ne valident ni la propagation ni le déclenchement.

Les cibles de 30, 60 et 120 couches donnent des MAE de hauteur de 6,58, 6,60 et 6,60 cm. La cible 30 a permis jusqu’à 36 couches protégées. La cible 120 n’a pas dépassé 60 couches. Cette expérience vérifie la sensibilité de la colonne plane, sans démontrer la convergence mécanique d’un versant.

Le [détail par saison](validation-col-de-porte.csv) inclut aussi les suppléments de densité 0, 50, 75 et 100 kg/m³. La meilleure variante change selon la période et l’indicateur. Les derniers hivers ont aussi été examinés pendant le développement. Il faudra des stations et saisons indépendantes pour une validation prospective.

### Reproduire les calculs

Node 22 et bsdtar (tar.exe sous Windows) suffisent. Télécharger les deux archives [CDP_ascii](https://hdl.handle.net/10013/epic.38613.d011) et [CDP_profiles](https://hdl.handle.net/10013/epic.38613.d010). Utiliser les chemins réels des fichiers. Les scripts écrivent une ligne JSON par combinaison et par saison. Le lecteur CAAML est limité à la structure de cette archive.

```sh
npm run validate:cdp -- CDP_ascii.zip CDP_profiles.zip 1993 2010 observed,air,humidity,wetBulb
npm run validate:cdp -- CDP_ascii.zip CDP_profiles.zip 1993 2010 air 30,120
npm run validate:cdp -- CDP_ascii.zip CDP_profiles.zip 1993 2010 air,wetBulb 60 0,50,75
```

## Col du Lac Blanc · 16 hivers de 2000–01 à 2015–16

Les archives de [l’OSUG](https://doi.osug.fr/public/CRYOBSCLIM_CLB/index.html) fournissent les [occurrences BSO](https://doi.org/10.17178/CRYOBSCLIM.CLB.BSO), le [forçage SAFRAN](https://doi.org/10.17178/CRYOBSCLIM.CLB.SAFRAN) et les [mesures COL](https://doi.org/10.17178/CRYOBSCLIM.CLB.COL). Voir [Guyomarc’h et al.](https://essd.copernicus.org/articles/11/57/2019/) pour les différences entre occurrence empirique et détection instrumentale.

Dans l’archive SAFRAN utilisée, les deux colonnes de précipitations sont nulles sur toute la période. Sans fichier complémentaire, le script ne produit que les métriques météo pour les saisons sans apport. Les simulations ci-dessous utilisent les [cumuls ERA5 via Open-Meteo](https://archive-api.open-meteo.com/v1/archive?latitude=45.13&longitude=6.12&elevation=2720&start_date=2000-08-01&end_date=2016-03-31&hourly=precipitation&models=era5&timezone=GMT). Le cumul de l’heure suivante est affecté au début de l’intervalle. La dernière heure du 31 mars 2016 est exclue faute de cumul. Les dates horaires sont rapprochées en UTC. Les codes BSO 1 et 2 sont regroupés.

Huit pentes idéalisées à 38°, transport piloté par le vent SAFRAN, réinitialisation en août, comparaison sur les heures BSO de décembre à mars. Les anémomètres du col et le vent modélisé ne sont pas à hauteur identique. Pour 13 383 heures avec au moins quatre échantillons, le biais de vitesse est de −0,87 m/s et la MAE de 2,24 m/s. La MAE angulaire atteint 42° pour les vents observés supérieurs à 2 m/s.

Le transport simulé sur au moins un versant retrouve 4 468 heures sur 5 264, avec 9 312 heures sans confirmation face au catalogue. La révision précédente (`ac111f3`) en retrouvait 4 460 avec 9 298 heures sans confirmation. Le changement de physique ne réduit donc pas les écarts dans les deux sens. Une série de seuils appliqués au dépôt maximal horaire, redistribution des chutes comprise, est évaluée dans le [tableau annuel](validation-lac-blanc.csv). Le score F1 est égal à 2 × détections / (2 × détections + omissions + fausses alertes). Le seuil de 0,1 kg/m²/h maximise ce score sur les dix premiers hivers parmi les sept seuils testés.

| Comparaison 2010–11 à 2015–16 | Détections | Omissions | Fausses alertes | F1 |
|---|---:|---:|---:|---:|
| Tout transport | 1 945 | 333 | 3 393 | 0,511 |
| Dépôt maximal ≥ 0,1 kg/m²/h | 1 608 | 670 | 1 926 | 0,553 |

Ce seuil sert uniquement à l’évaluation. La hausse des omissions interdit de présenter cette réduction de fausses alertes comme un gain général de sécurité. Ni l’épaisseur locale des plaques ni les masses transportées n’ont été validées par cette comparaison.

### Sensibilité aux variations du vent dans l’heure

Sur 10 100 heures sans chute de neige simulée et avec six mesures COL complètes, le script conserve la direction moyenne de l’heure et le stock simulé au début de l’heure. Il compare le franchissement du seuil d’érosion sur au moins un versant exposé avec deux résolutions temporelles, sans modifier l’état du manteau.

| Vent mesuré au col | Heures BSO retrouvées | Omissions | Heures sans confirmation |
|---|---:|---:|---:|
| Vitesse moyenne horaire (`COL_hourly_dry`) | 731 | 32 | 2 040 |
| Au moins une moyenne de dix minutes au-dessus du seuil (`COL_any10min_dry`) | 748 | 15 | 2 671 |

Ce test de sensibilité porte sur des moyennes de dix minutes. Une rafale instantanée peut être beaucoup plus courte. Le catalogue BSO privilégie les épisodes de plus de quatre heures et sa construction fait aussi intervenir le vent observé. Ces données ne permettent pas de déduire une durée de transport à partir du maximum horaire. Le maximum reste donc une indication dans le panneau Analyse.

```sh
npm run validate:clb -- BSO.zip SAFRAN.zip COL.zip 2000 2015 precipitation-era5.json
```
