# Effet du relief sur le transport de neige

**L’option reste expérimentale et désactivée par défaut.** Sur les journées ventées du premier trimestre 2026, l’erreur absolue moyenne de variation de hauteur est presque inchangée. Les hauteurs mesurées à un point ne permettent pas de vérifier la présence d’une plaque, sa stabilité ou l’endroit d’une rupture.

## Utilisation

Dans les paramètres avancés, activer **Transport par le vent** et **Effet du relief sur le transport de neige**. L’horizon doit être calculé pour le point choisi. Un ancien projet peut récupérer les données manquantes à l’activation. Le masque solaire existant est conservé si la récupération échoue. Le calcul habituel s’applique sans relief exploitable.

Dans **Analyse**, la variation en pourcentage concerne le vent de crête à l’heure sélectionnée. Le chargement latéral est la part des apports du vent provenant du mécanisme de travers sur les dernières 24 heures disponibles. Elle est comprise dans le total. La direction du vent a pu changer depuis le dépôt.

## Résultats

Erreurs absolues moyennes, pondérées par le nombre de mesures. Le premier trimestre 2026 est la période de contrôle. Les règles et coefficients ont été fixés avant les comparaisons. Les effets sont hétérogènes selon la station, voir le [tableau détaillé](validation-relief.csv).

| Grandeur comparée aux mesures | Période | Observations | Sans correction | Avec relief |
|---|---|---:|---:|---:|
| Variation de hauteur en 24 h | janv. à mars 2025 | 164 journées-stations | 4,4627 cm | 4,4646 cm |
| Variation de hauteur en 24 h | janv. à mars 2026 | 159 journées-stations | 7,5726 cm | 7,5760 cm |
| Vent estimé par les stations voisines | janv. à mars 2025 | 33 816 heures-stations | 1,8045 m/s | 1,8119 m/s |
| Vent estimé par les stations voisines | janv. à mars 2026 | 33 247 heures-stations | 1,7145 m/s | 1,7266 m/s |
| Vent de crête issu de 850 et 700 hPa | janv. à mars 2025 | 4 320 heures-stations | 1,4410 m/s | 1,4772 m/s |

En 2026, la variation de hauteur simulée diffère d’au moins 0,01 cm sur seulement 14 journées-stations sur 159. Au Galibier l’erreur passe de 10,15 à 10,21 cm, à Restefond de 4,27 à 4,26 cm. Ce contrôle a peu de sensibilité aux accumulations localisées. Une tempête peut toucher plusieurs stations le même jour. Les 323 couples site-jour ne constituent donc pas 323 tempêtes indépendantes.

## Ce qui est testé

- **Hauteurs**. Pour chaque station et chaque trimestre, on retient le pluviomètre le plus proche à moins de 30 km disposant d’au moins 95 % des heures. À partir du 2 janvier, chaque bloc de sept jours fournit au plus une journée UTC complète, celle où le maximum des vitesses horaires mesurées atteint au moins 7 m/s et est le plus élevé. Le dernier bloc peut être plus court. Il faut 24 valeurs valides de température, humidité, vitesse, direction et précipitations et deux hauteurs à 23 h UTC, la veille et le jour testé. La hauteur initiale doit être positive. La hauteur finale ne sert qu’au contrôle.
- **Initialisation**. Les deux simulations partent de la même épaisseur mesurée, représentée par une couche homogène de grains arrondis à 300 kg/m³, −3 °C et cinq jours d’âge. Les départs spontanés sont désactivés. Le vent mesuré à la station reste inchangé. Cette comparaison isole la redistribution des dépôts. L’orientation retenue est la plus proche de celle du plan local, avec son inclinaison. La surface réelle sous le capteur peut différer. Le profil de départ, la nébulosité par défaut et les précipitations parfois mesurées en vallée limitent l’interprétation.
- **Vent entre stations**. Pour chaque heure, on exclut la station cible. La vitesse de référence est la moyenne des vitesses des trois stations Nivôse les plus proches dans un rayon de 80 km. La direction vient de la somme des vecteurs. On écarte les données absentes et les résultantes nulles. Ce test de sensibilité applique seulement le multiplicateur de relief à cette estimation régionale.
- **Vent d’altitude**. Le contrôle direct utilise le même calcul que l’application, avec les vents à 850 et 700 hPa, le facteur 0,6 et une hauteur de crête de 300 m. Seules les séries des Aiguilles Rouges et du Couvercle en 2025 ont pu être récupérées avant limitation des requêtes. Le vent mesuré à la station et le vent de crête peuvent différer. Il reste à étendre ce contrôle à 2026 et à des mesures spatiales de dépôts.

## Hypothèses de calcul

Les 16 rayons du calcul d’horizon fournissent les altitudes à 150 et 400 m. On retranche le plan local ajusté sur ces deux couronnes à la pente moyenne de chaque rayon. Ces résidus signés sont bornés entre −1 et 1 et interpolés en azimut. Une pente plane est neutre. L’horizon solaire lointain est traité séparément. La prise en compte de la courbure s’inspire des travaux sur la [spatialisation du vent de Liston et Elder](https://journals.ametsoc.org/abstract/journals/hydr/7/2/jhm486_1.xml). Les formules et bornes ci-dessous sont des hypothèses propres à l’outil.

- Pour des résidus amont et aval `u` et `d`, le facteur de vitesse vaut `1 − (u + d)/4 − max(0,u)/2`, limité à 0,75–1,25. Il s’applique uniquement au vent de transport issu du vent libre. Le vent local du bilan thermique reste inchangé.
- La moyenne des résidus à droite et à gauche de chaque orientation, limitée à 0–0,5, renforce le poids de dépôt sous le vent jusqu’à 50 %. Un obstacle amont ajoute un poids latéral `min(0,5, max(0,u)) × max(0, 1 − |e|/0,3)` pour une exposition `e` égale au cosinus de l’écart entre orientation et provenance du vent.
- Les poids sont normalisés séparément pour la chute en cours et la neige arrachée. La chute totale est conservée sur les huit versants. La perte conventionnelle de 20 % reste limitée au stock érodé. Ces versants représentent huit orientations théoriques au même point. La résolution du relief et l’absence de trajectoires spatiales empêchent de situer précisément une accumulation.

## Reproduction

Les [profils dérivés](relief-nivose.json) contiennent les résultats de `horizonProfile` aux coordonnées des 16 stations. Les [archives horaires Météo-France](https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-horaires/) sous Licence Ouverte 2.0 doivent être présentes dans `data/mf` ou dans le dossier `MF_DIR`. Si nécessaire, préparer les données avec `MF_START=2025-01-01` et `npm run build:mf -- 04 05 06 38 73 74`. Les archives peuvent être révisées.

Lancer `npm run validate:relief` depuis la racine. Un chemin CSV facultatif après `--` enregistre le détail des journées. Les colonnes `changed_*` comptent les écarts d’au moins 0,01 dans l’unité de chaque variable. Le calcul fonctionne hors ligne. Pour inclure le contrôle direct du vent, définir `OM_DIR` sur un dossier contenant les réponses JSON de l’[API historique Open-Meteo](https://open-meteo.com/en/docs/historical-forecast-api) au format de `fetchFreeWind` en m/s et UTC, nommées `{latitude}-{longitude}-{année}-01-01-{année}-03-31.json`. Les séries absentes ont un effectif nul et des erreurs vides.

Relief fourni par l’[API d’altitude Open-Meteo](https://open-meteo.com/en/docs/elevation-api), [Copernicus DEM GLO-90](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM).

> produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved
