# Avalaaaanche

Simulateur web interactif (HTML + JavaScript, sans dépendance ni build) de l'évolution du manteau neigeux et du déclenchement des avalanches. Il s'inspire de SNOWPACK (SLF) et de Crocus (Météo-France).

## Lancer
Les modules ES exigent un serveur HTTP ; ouvrir le fichier `index.html` directement ne fonctionne pas.

```
python -m http.server 8080
```
Puis ouvrir http://localhost:8080.

## Archives horaires Météo-France

L’application lit un catalogue par département. Elle calcule la couverture des observations sur les jours demandés, puis télécharge les mois de la station choisie et, si la fusion est activée, de quatre voisines au maximum. Les mesures conservent leurs indicateurs de qualité. Open-Meteo fournit les heures et variables manquantes. La correction des précipitations concerne uniquement la part issue du modèle.

Les données proviennent de [Météo-France, données climatologiques de base horaires](https://www.data.gouv.fr/fr/datasets/donnees-climatologiques-de-base-horaires/), sous Licence Ouverte 2.0. Chaque index contient la date de traitement et les URL des fichiers sources.

Pour préparer les archives locales avec Node.js 22, lancer `npm run build:mf -- 74 73` pour les deux Savoie ou `npm run build:mf` pour les départements 01, 04, 05, 06, 26, 38, 73, 74, 83 et 84. La période commence au 1er janvier de l’année précédente. Les variables d’environnement `MF_START` (AAAA-MM-JJ) et `MF_DIR` permettent de changer la date de début et le dossier de sortie. Le répertoire par défaut `data/mf/` est ignoré par Git.

Le [workflow d’archivage](.github/workflows/meteo-france.yml) publie les données dans la branche `mf-data` à la première intégration sur `main`, puis chaque jour à 09 h 35 UTC. Il accepte aussi un lancement manuel. Le site HTTPS consulte cette branche puis les fichiers locaux. En HTTP local, il lit directement `data/mf/`. Une génération de moins de 26 h reste utilisable pendant le changement de jour. Pour une période absente ou un bloc défectueux, l’application revient à la source départementale et filtre les postes pendant la décompression.

Le navigateur peut conserver jusqu’à 128 blocs mensuels compressés de 128 Kio maximum dans Cache Storage. Les noms intègrent une empreinte du contenu pour tenir compte des corrections. Aucune préparation des archives n’est nécessaire pour lancer l’application.

## Créer un projet

Sélectionne un point sur la carte ou cherche un lieu, puis appuie sur **Analyser le manteau**. Tu peux valider dès la sélection, pendant le chargement. Choisir un autre point annule le lancement précédent.

Le bandeau indique le massif et, si possible, un repère proche. Pour un point sans nom en France métropolitaine, l’application envoie les coordonnées arrondies à quatre décimales au [service de géocodage de l’IGN](https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/geocodage/). Elle privilégie les noms de relief dans un rayon de 500 m. Le point et l’altitude choisis restent inchangés. Sur mobile, touche le nom du lieu pour retrouver les coordonnées et la distance au repère dans **Plus**.

L’altitude est recherchée automatiquement. Open-Meteo et la recherche de stations Météo-France démarrent en parallèle. Le simulateur retient la station recommandée en fonction de la distance, du dénivelé et de la couverture des observations. Si aucune station ne convient ou si la recherche dépasse 15 secondes, l’analyse utilise Open-Meteo seul et l’indique à l’écran.

L’horizon est calculé en parallèle de la météo à partir du relief Copernicus GLO-90 fourni par Open-Meteo. Le calcul échantillonne 16 directions jusqu’à 9 km. Il estime l’ombre des reliefs voisins et la part de ciel visible. Il exclut la pente locale pour éviter de la compter deux fois. Si les données manquent ou si la requête dépasse 8 secondes, l’analyse continue sans cette ombre, avec le facteur de vue du ciel manuel. L’avertissement permet de réessayer depuis **Terrain**.

La stratigraphie s’ouvre sur toute la saison, du 1er novembre à aujourd’hui en UTC, avec le curseur à la dernière heure de la série, qui peut être une prévision. La pente initiale est de 38° pour les huit orientations. Elle reste réglable indépendamment de l’altitude du point.

### Personnaliser l’analyse

Ouvre **Personnaliser l’analyse** avant le calcul ou **Réglages** depuis les résultats (dans **Plus** sur mobile) pour accéder à l’assistant.

1. **Terrain** — Choisis un point sur la carte ou saisis ses coordonnées, ajuste l’altitude et la pente, puis vérifie le massif du BERA. Tu peux consulter les hauteurs de l’horizon par direction ou désactiver l’ombre du relief. Le bouton d’exemple permet de tester un scénario sans télécharger de météo.
2. **Météo** — Choisis un scénario, un fichier ou Open-Meteo. Pour ce dernier, la simulation commence par défaut le 1er novembre et se termine aujourd’hui en UTC. Les dates sont libres. « Chercher les stations proches » charge aussi les données Open-Meteo si nécessaire. Compare les stations sur la carte ou dans la liste. Une suggestion tient compte de la distance, du dénivelé et de la disponibilité des mesures. La fusion réseau reste facultative.
3. **Validation** — Nomme le projet, vérifie les dates et les cumuls, ajuste les paramètres avancés puis lance la simulation.

La période affichée cadre les graphiques météo et stratigraphie, le curseur et la lecture. Elle conserve toute la simulation pour les calculs, le journal et les exports de données. Le PNG reprend la stratigraphie affichée. Sélectionner un événement ou une journée du BERA hors de cette fenêtre réaffiche toute la période.

Dans **Météo et hauteur de neige**, les légendes affichent les valeurs de l’heure survolée ou sélectionnée. Clique sur une légende pour masquer une série et sur **Tout afficher** pour les rétablir. Un clic ou un glissement sur le tracé déplace le curseur de toute l’analyse. Au clavier, utilise les flèches pour avancer ou reculer d’une heure, Maj + flèche pour 24 heures et Début/Fin pour les bornes. Les barres empilent les fractions de neige et de pluie en équivalent eau. Les mesures de la station et les hauteurs du BERA restent ponctuelles.

Les BERA se chargent en arrière-plan dès que les résultats sont disponibles. La carte choisit le massif à partir des [contours de Météo-France](https://www.data.gouv.fr/datasets/archive-des-bulletins-avalanches) du 26 novembre 2026 (Licence Ouverte 2.0). Vérifie ce choix près des limites. En dehors des contours, sélectionne un massif pour lancer le chargement. Tu peux modifier ce choix dans **Bilan** ou **Comparaison BERA** puis actualiser les archives si nécessaire.

Sur mobile, ouvre **Plus → Comparaison BERA**. Les journées les plus récentes apparaissent en premier. Touche une fiche pour sélectionner midi, consulter les pentes sensibles et ouvrir le bulletin complet. Le filtre **Écarts** affiche les jours où le risque du bulletin sort de la fourchette associée au verdict simulé. Les jours sans comparaison possible restent visibles dans **Tous les jours**. Le choix du massif et l’actualisation se trouvent dans **Massif et bulletins**.

Les losanges orange indiquent les hauteurs du matin, positionnées à 06 h UTC. Le calcul tient compte de l’altitude et de l’exposition. Entre deux niveaux, la hauteur est interpolée à l’altitude du site. Au-dessus ou en dessous des niveaux disponibles, le graphique et le tableau reprennent la hauteur du niveau le plus proche sans extrapolation. Par exemple, pour un site à 2 150 m, « 2 000 m (−150 m) » indique que la hauteur affichée correspond à un niveau situé 150 m plus bas. La légende BERA indique l’avancement, puis le nombre de relevés visibles ou la hauteur en centimètres à l’heure du relevé. Les bulletins et les relevés peuvent couvrir des jours différents. Un changement de massif annule la lecture précédente. Ces données servent à la comparaison, sans modifier la météo ni les calculs du manteau.

Depuis les résultats, ouvre directement le terrain, la météo ou les réglages. « Annuler les modifications » ramène à la simulation précédente. « Enregistrer le résultat » ajoute une copie des entrées du projet dans le navigateur (IndexedDB). « Mes projets » permet de rouvrir cette copie et de relancer le calcul avec la météo enregistrée. Exporte la session JSON pour la transférer ou la conserver après suppression des données du navigateur.

## Partager un projet

Depuis les résultats, choisis **Partager** puis **Copier le lien**. Sur mobile, l’icône de partage se trouve en haut à droite. Si le navigateur le permet, **Partager via…** ouvre aussi le menu du téléphone.

Le navigateur inscrit les réglages dans le lien après `#p=`. Aucun serveur de stockage supplémentaire n’est nécessaire. Toute personne qui reçoit le lien peut lire le nom et les coordonnées précises du site. Elle ouvre une copie indépendante, sans modifier tes projets enregistrés.

Le lien restaure la période, l’orientation, l’heure, l’onglet et le zoom de la stratigraphie. Il régénère les scénarios ou recharge la météo pour les dates et les stations d’origine, puis relance le calcul. Une station manquante interrompt l’ouverture à l’étape météo. Des observations révisées ou une évolution du modèle peuvent modifier les résultats.

Utilise **Session (JSON)** pour transmettre les mesures d’origine, y compris les fichiers CSV et SMET importés. Cette option est aussi proposée pour les liens trop longs et les calculs de plus de 366 jours, afin de limiter le travail lancé automatiquement sur le téléphone du destinataire.

## Ce que fait l'outil
- **Modèle 1D multicouche** : neige fraîche, bilan d'énergie, conduction, tassement, métamorphose (Brun / Marbouty), givre de surface, eau liquide, croûtes.
- **Ensemble de 9 colonnes** : une colonne à plat et 8 expositions à la pente choisie. Le rayonnement est projeté sur chaque pente et le vent redistribue la neige des versants au vent vers les versants sous le vent.
- **Stabilité** : Sn38, SK38 (skieur), longueur critique de fissure rc, seuils structurels et RTA, indice LWC, problème avalancheux type.
- **Avalanches** :
  - départs naturels (plaque sèche, neige humide, avalanche sans cohésion) ;
  - test skieur à n'importe quel instant ;
  - animation de la rupture et de l'écoulement (Voellmy-Salm) ;
  - taille, distance d'arrêt et angle α.
- **Choix du site sur une carte** (Leaflet, fond OpenTopoMap ou OpenStreetMap) : clic ou marqueur déplaçable, recherche de lieu par nom. L'altitude du point est récupérée automatiquement (API Elevation d'Open-Meteo, modèle numérique de terrain Copernicus 90 m). Une connexion internet est nécessaire pour la carte.
- **Météo** : scénarios éditables (9 types de séquences, 5 préréglages), import CSV ou SMET, téléchargement depuis Open-Meteo (ERA5 et prévision).
- **Exports** : CSV, PNG, CAAML v6, SMET, session JSON. Interface en français et en anglais.

Tous les paramètres, les équations et leurs sources sont dans [docs/PARAMETRES.md](docs/PARAMETRES.md).

## Lire le verdict

Le bandeau et la rosace donnent la même estimation pour l’heure et le versant choisis. **Peu de signes** laisse ouverte la possibilité d’une instabilité locale. **Départ possible** correspond à un scénario de départ spontané inscrit au journal. Ce scénario ne confirme pas qu’une avalanche a eu lieu. **Instable** reste le niveau minimal tant que les conditions de départ spontané persistent ou qu’une plaque cède au test skieur. Les apports de neige et l’humidification peuvent aussi relever le verdict.

Le cumul de neige comprend les chutes et les dépôts dus au vent. Il porte sur les 72 dernières heures ou sur la durée disponible au début de la série. La hauteur du manteau peut évoluer différemment avec le tassement, la fonte et l’érosion.

Les deux lignes du bandeau distinguent les mécanismes. Lance une simulation directement à l’heure et sur l’exposition choisies. Les deux tests peuvent désigner des couches différentes. Si le retrait de neige est activé, le test skieur porte sur la neige restante.

## Navigation sur téléphone

Après le calcul, **Manteau** s’ouvre sur la stratigraphie. Touche une couche puis passe à **Profil** pour la retrouver à la même heure. La vignette du grain ouvre sa fiche. En haut, la boussole permet de choisir un versant sur la rosace ou dans la liste.

La barre du bas conserve l’heure quand tu changes de vue. **Bilan** présente le verdict, **Météo** donne accès aux courbes et au choix de la période, **Pente** ouvre le simulateur. Dans **Plus**, tu retrouves le BERA, l’analyse, les détails, le guide des grains, les projets, les réglages et les exports.

## Stratigraphie et profil

Sur écran tactile, fais glisser un doigt sur un graphique pour l’explorer. Pour faire défiler la page, commence le geste en dehors du graphique. Le zoom à deux doigts reste disponible.

Dans **Stratigraphie**, les boutons **−** et **+** ajustent séparément le temps et la hauteur autour de la sélection. Pince à deux doigts ou utilise la molette pour zoomer sur les deux axes à l’endroit visé. Pour déplacer la vue, fais glisser deux doigts ou maintiens **Maj** en faisant glisser la souris. Au clavier, place le focus sur le graphe et utilise **+**, **−** ou **0**. Le bouton **↺** rétablit la période et la hauteur complètes. Ce cadrage reste local au graphique et s’applique aussi à son export PNG.

Lorsqu’une couche critique existe, **Pourquoi cette couche est-elle critique ?** explique sa sélection à l’heure et sur le versant affichés. **Voir les critères et les seuils** détaille les signes structurels et les cinq conditions du test skieur. La profondeur est mesurée verticalement depuis la surface. Le test peut ne simuler aucun départ, ou en simuler un sur une autre couche. Le bouton **Couche critique** du profil ramène à la couche retenue et ouvre les détails.

Survole la **Stratigraphie** pour prévisualiser le profil d’une heure. Clique ou fais glisser puis relâche pour valider l’heure et la couche. Les flèches gauche et droite changent l’heure, avec Maj pour avancer ou reculer de 24 heures. Sélectionne un triangle rouge puis **Revoir le départ** pour lancer le simulateur sur cet événement.

Ouvre le **Guide des grains** sous la légende pour voir la forme du grain de la couche sélectionnée, sa formation et son rôle dans le manteau. En mode **Type de grain**, clique sur un code de la légende pour ouvrir directement sa fiche. Les flèches du guide permettent de comparer les dix types sans déplacer le curseur temporel. **Revenir à la couche** ou la sélection d’une autre couche réactive le suivi. Les schémas sont des exemples hors échelle inspirés de la [classification internationale de la neige au sol, IACS, 2009](https://cryosphericsciences.org/publications/snow-classification/).

Choisis **Part éolienne** pour voir quelle proportion de la masse solide de chaque couche le modèle attribue au transport par le vent. Le **Profil** et le simulateur indiquent le pourcentage de la couche sélectionnée. Pour une rupture de plaque, le simulateur donne aussi la proportion sur toute la neige au-dessus de la rupture. Ce calcul inclut le surplus de neige redistribuée pendant la chute et la neige arrachée aux autres versants.

Dans **Bilan**, le mode **Plaques à vent** de la rosace distingue plusieurs signaux. Le gris indique qu’aucun signal net de plaque à vent ou de transport récent ne ressort des données. Une pente grise peut avoir un verdict global « Instable ».

- **Transport récent** apparaît quand les apports du vent dépassent 5 kg/m² en 24 h. Le détail du secteur sépare la neige érodée puis redéposée du surplus reçu pendant la chute. Une partie de cette neige peut déjà avoir été emportée ou avoir fondu.
- **Plaque possible** indique une structure repérée au-dessus d’une interface évaluée. La mention **plaque à vent** correspond à plus de 40 % de masse solide transportée. La mention **plaque chargée par le vent** indique qu’une épaisseur continue de neige récente et assez dense contient encore plus de 5 kg/m² de neige transportée, même si sa part dans la plaque entière est plus faible. Cette seconde lecture est expérimentale.
- **Skieur** ou **Spontané** indique que les critères mécaniques de déclenchement sont réunis sur cette plaque. Une rupture sur couche fragile persistante garde cette qualification au journal. La présence de neige soufflée ne suffit pas à conclure que le vent est la cause de la rupture.

Dans **Stratigraphie**, les hachures activables indiquent les couches dépassant individuellement 40 %. Dans **Profil**, l’accolade violette va de la surface au sommet de la couche sous la plaque. Sélectionne le bouton sous le graphique pour rejoindre cette interface. L’épaisseur verticale peut dépasser l’épaisseur mesurée perpendiculairement à la pente dans le simulateur.

Dans **Analyse → Bilan de neige**, le cadre **Transport par le vent** indique si le versant est face au vent, sous le vent ou traversé par un vent latéral. Il distingue les apports cumulés de la neige encore mobilisable en début d’heure. Le seuil d’érosion concerne cette neige déjà au sol. Une chute peut alimenter des accumulations même au-dessus d’une croûte.

Sur les pentes, le vent de transport intervient aussi dans la densité de la neige fraîche, la fragmentation des grains et le durcissement des couches de surface. Une rafale peut dépasser le seuil sans que le vent moyen le fasse. L’outil le signale lorsque les données le permettent. La durée du pic étant inconnue, il ne lui attribue aucune masse transportée supplémentaire.

Le [cas des Aravis du 20 décembre 2026](docs/VENT-ARAVIS-20261220.md) compare les différentes versions du calcul et précise les limites de cette détection.

Dans **Profil**, la vue **Simplifié** regroupe par défaut les couches voisines du même type de grain dont les propriétés sont proches. Les nombres du sélecteur indiquent combien de groupes et de couches de calcul sont présents à cette heure. Les flèches parcourent les groupes. Touche un point dans le profil puis choisis **Détaillé** pour retrouver la couche exacte. Le bouton **Couche critique** rejoint l’interface retenue pour le skieur lorsqu’elle existe.

Les deux modes utilisent la même hauteur de graphique. En vue simplifiée, les codes des grains s’espacent selon la place disponible, avec priorité aux interfaces critiques et à la sélection. Toutes les barres restent consultables. Le givre de surface, la glace et les croûtes restent séparés. Pour les faces planes et les gobelets, l’affichage regroupe les dépôts similaires sur moins de 24 h, avec moins de 6 h entre deux couches successives. Ces seuils servent uniquement à la présentation.

Le regroupement concerne les barres de dureté, les codes des grains et les valeurs de la fiche. La densité, la dureté et la teneur en eau sont pondérées par l’épaisseur, la température par la capacité thermique et la part éolienne par la masse de glace. Les indices SK, rc et Sn restent ceux de l’interface pointée, à la profondeur verticale indiquée. Le profil simplifié consacre toute la largeur aux barres de dureté. Le mode **Détaillé** affiche aussi les courbes de température et de densité et les points d’eau liquide. La stratigraphie, le test skieur et les exports gardent les couches d’origine.

La vue simplifiée garde séparées la couche critique, la couche de plus faible stabilité naturelle et les couches de départ simulé encore présentes dans la coupe. Le givre de surface, les croûtes de regel et la glace restent individualisés. Les autres couches candidates peuvent rejoindre un groupe de même type de grain. Les tolérances de regroupement sont des choix d’affichage, sans effet sur la simulation.

## Pente et test skieur

Sélectionne une exposition et une heure, puis lance **Test skieur**. Les couleurs des couches et de la colonne latérale reprennent le mode **Type de grain** de la stratigraphie. La coupe conserve l’angle choisi et utilise la même échelle dans les deux directions. Les profondeurs sont mesurées depuis la surface, perpendiculairement à la pente. La flèche représente la charge linéique du skieur en N/m. Son point d’application indique l’enfoncement utilisé pour le calcul de SK. Clique sur la coupe ou utilise **Explorer les couches** pour lire les propriétés de chaque couche.

Le tireté orange situe l’interface étudiée. Le segment rouge indique la base de la neige mobilisée. Lors d’un départ de plaque, la coupe illustre une translation selon le déplacement du centre de masse. Pour la neige humide ou sans cohésion, elle indique uniquement la zone mobilisée. Le modèle étend le même profil le long de la pente. La position de la cassure en amont et la durée de la séquence de rupture sont schématiques. Le modèle ne résout ni la propagation de la fracture ni la fragmentation.

**Départ spontané** s’active quand le moteur réunit les critères à l’heure et sur l’exposition choisies. Le **Journal des départs** permet de rejoindre directement un événement. Si le retrait de neige est activé, la relecture montre la coupe juste avant le départ et le test skieur porte sur la neige restante. La barre de lecture permet de ralentir ou de revoir la rupture.

Les graphiques suivent le centre de masse sur le profil idéalisé du couloir et sa vitesse en fonction du temps d’écoulement. Le profil utilise des échelles distinctes pour la distance horizontale et la hauteur au-dessus du bas du couloir. L’abscisse curviligne **s** est mesurée le long de la pente depuis le haut du couloir. Le calcul commence au milieu de la zone de départ. Si la masse atteint la fin du couloir en mouvement, la dernière vitesse calculée reste affichée.

## Analyse et confrontation aux observations

Lance une simulation puis ouvre **Analyse**. Les tableaux détaillent les apports sur 6 à 72 heures et jusqu’à trois interfaces candidates. Tu peux lancer douze variantes jusqu’au curseur, comparer la colonne à plat à une station ou charger une référence CSV pour le versant affiché.

Les projets enregistrés et les liens partagés conservent le masque d’horizon utilisé ou sa désactivation. Un changement de coordonnées relance le calcul si l’option est active. Un ancien projet sans masque utilisable peut être complété dans **Terrain**. La fusion de stations et les deux autres méthodes pluie/neige restent facultatives. Relance le calcul après une modification. La session JSON conserve la météo utilisée, les positions de stations et les paramètres de la simulation. Une session enregistrée avec sa météo se recharge dans l’onglet fichier.

Consulte [le protocole, les résultats et les limites](docs/VALIDATION.md) et [les mesures d’erreur par hiver au Col de Porte](docs/validation-col-de-porte.csv).

## Tests
```
npm test             # Node.js 22, moteur et tests des archives et du calcul en arrière-plan
```
Pour les tests du moteur seuls, ouvrir `tests/tests.html` dans le navigateur, via le serveur.

## Structure
```
js/core/        constantes, utilitaires
js/physics/     couches, rayonnement, énergie, conduction, tassement, métamorphose, eau, vent, couches
js/mechanics/   résistance, indices de stabilité
js/terrain/     simulation d'ensemble, critères de départ, écoulement
js/forcing/     scénarios, import CSV/SMET/Open-Meteo
js/ui/          i18n, graphiques Canvas
locales/        fr, en
```

## Limites
C'est un outil pédagogique, pas un outil de prévision opérationnelle. Certains coefficients sont des calages ou des simplifications ; ils sont signalés ⚙️ ou ⚠️ dans la documentation. Le score d’instabilité est une heuristique sans calibration probabiliste. Les variantes décrivent une sensibilité aux hypothèses. Aucune de ces sorties ne permet de conclure à la sécurité d’une pente.
