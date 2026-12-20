# Plaques à vent dans les Aravis le 20 décembre 2026

**Résultat partiel.** Les cumuls de neige fraîche correspondent aux ordres de grandeur du BERA. Le modèle simule des déclenchements, mais ne retrouve pas les nombreuses plaques à vent décrites par Météo-France. Le gris dans la rosace « Plaques à vent » ne permet donc pas d'écarter leur présence sur le terrain.

## Référence et portée

Le BERA des Aravis, rédigé par Météo-France le 19 décembre à 16 h pour le 20 décembre 2026, prévoit un risque marqué (3) au-dessus de 1 800 m et limité (2) plus bas. Les huit orientations sont signalées sur la rosace générale. Le texte décrit une formation de plaques dans la neige fraîche sous un fort vent de sud-ouest, avec des plaques plus nombreuses et plus épaisses en altitude. Il mentionne aussi une couche fragile persistante possible en altitude en ubac.

Il s'agit d'une comparaison avec une prévision à l'échelle du massif. Un déclenchement dans une colonne simulée ne donne ni l'indice de danger du massif ni une fréquence de départs réels. La rosace du BERA porte sur l'ensemble des problèmes. Elle n'attribue pas chaque orientation au seul vent.

## Calcul de référence

- Point de calcul choisi pour cet essai à 45,92° N et 6,52° E. Quatre altitudes pour les mêmes coordonnées, huit orientations, pente de 38°. Aucun réglage ajusté sur ce bulletin.
- Saison du 1er novembre au 20 décembre inclus en UTC. Comparaison heure par heure du 20 décembre de 0 h à 23 h, heure de Paris, soit 768 couples heure-orientation-altitude. Les heures futures au moment de la récupération restent prévisionnelles.
- [Open-Meteo](https://open-meteo.com/) pour les séries horaires et le vent en altitude, complété par les [observations horaires Météo-France](https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-horaires/) du Grand-Bornand (74136005, 1 430 m) jusqu'au 19 décembre à 5 h locales. Données récupérées le matin du 20 décembre. Correction multiplicative des précipitations désactivée. Le vent de transport utilise 60 % du vent libre interpolé à 300 m au-dessus du site.
- Neige fraîche calculée à 6 h sur les 24 h précédentes, avant tassement, avec le surplus redistribué pendant la chute. Le dépôt correspond à la neige érodée puis redéposée, comptée séparément. Le maximum du dépôt glissant et celui de la part éolienne de la plaque analysée par le test skieur sont pris sur toutes les orientations et toutes les heures du 20.

| Altitude | Neige fraîche à 6 h | Dépôt maximal sur 24 h | Part éolienne maximale au test skieur | Orientations dépassant 5 kg/m² |
|---|---:|---:|---:|---|
| 1 600 m | 12,9 à 13,4 cm | 0,9 kg/m² | 1,6 % | Aucune |
| 1 800 m | 15,7 à 17,1 cm | 1,5 kg/m² | 5,4 % | Aucune |
| 2 000 m | 23,1 à 25,7 cm | 2,1 kg/m² | 10,3 % | Aucune |
| 2 400 m | 27,6 à 34,3 cm | 6,9 kg/m² | 25,8 % | N, NE |

Le bulletin indique 15 à 20 cm à 1 800 m à 6 h et environ 20 à 30 cm plus haut le matin. En revanche, la hauteur du manteau avant l'épisode est surestimée. Le 19 à 6 h à 2 000 m, la simulation donne 144 cm au nord et 129 cm au sud, contre 90 et 70 cm sur le schéma du bulletin daté du 19.

À 2 000 m le 20 à 6 h, le verdict est « Instable » ou « Avalanche » dans sept orientations sur huit. Au nord-est, le skieur déclenche sur du givre de surface. La part éolienne de la plaque est de 8,46 %. La rosace du vent reste grise. Un accord général sur l'instabilité peut ainsi masquer un désaccord sur la nature des plaques.

## Essai de sensibilité au vent

Pendant la nuit de 18 h à 6 h, le vent libre Open-Meteo interpolé à 2 000 m varie de 11 à 40 km/h. Un second calcul remplace uniquement le vent libre à partir du 19 à 18 h par les valeurs du bulletin. La direction vient du sud-ouest (225°). Les plages horaires locales retenues sont 18–6 h, 6–12 h, 12–18 h et 18–24 h. Les vitesses sont respectivement de 50, 50, 40 et 25 km/h à 2 000 m, et de 60, 60, 50 et 30 km/h à 2 500 m. L'interpolation est bornée à ces deux niveaux. Le facteur de crête reste à 0,6.

Le dépôt maximal passe à 6,8 kg/m² à 2 000 m et 10,8 kg/m² à 2 400 m. La part éolienne maximale des plaques évaluées par le test skieur atteint respectivement 31,0 % et 39,7 %. Le seuil strict de 40 % n'est toujours pas franchi. Cet essai réutilise le bulletin comme entrée et ne constitue pas une validation indépendante.

## Interprétation

La part éolienne est une estimation de provenance de la masse solide. Elle ne mesure pas directement le durcissement dû au vent. La répartition entre versants idéalisés, le vent de crête, le tassement et le manteau initial méritent des confrontations sur plusieurs épisodes et avec des observations de terrain avant de modifier les seuils. Voir aussi les [situations avalancheuses typiques de l'EAWS](https://www.avalanches.org/standards/avalanche-problems/).
