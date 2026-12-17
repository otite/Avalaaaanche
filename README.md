# Avalaaaanche

Simulateur web interactif (HTML + JavaScript, sans dépendance ni build) de l'évolution du manteau neigeux et du déclenchement des avalanches. Il s'inspire de SNOWPACK (SLF) et de Crocus (Météo-France).

## Lancer
Les modules ES exigent un serveur HTTP ; ouvrir le fichier `index.html` directement ne fonctionne pas.

```
python -m http.server 8080
```
Puis ouvrir http://localhost:8080.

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

## Analyse et confrontation aux observations

Lance une simulation puis ouvre **Analyse**. Les tableaux détaillent les apports sur 6 à 72 heures et jusqu’à trois interfaces candidates. Tu peux lancer douze variantes jusqu’au curseur, comparer la colonne à plat à une station ou charger une référence CSV pour le versant affiché.

Dans les réglages, le masque d’horizon Copernicus, la fusion de stations et les deux autres méthodes pluie/neige sont facultatifs. Relance le calcul après une modification. La session JSON conserve la météo utilisée, les positions de stations et les paramètres de la simulation. Une session enregistrée avec sa météo se recharge dans l’onglet fichier.

Consulte [le protocole, les résultats et les limites](docs/VALIDATION.md) et [les mesures d’erreur par hiver au Col de Porte](docs/validation-col-de-porte.csv).

## Tests
```
npm test             # Node
```
Ou ouvrir `tests/tests.html` dans le navigateur, via le serveur.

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
