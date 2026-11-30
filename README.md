# Darts Master

Le tableau de score web permet de jouer de 1 à 6 personnes sur le même appareil. Il propose le 501, le 301, le Cricket, le Tour de l’horloge et le Score libre. Les lancers se saisissent au clavier de score ou sur la cible tactile. La partie en cours et les résultats sont enregistrés dans le navigateur.

Chaque joueur peut saisir son nom et, en 301 ou 501, choisir son score de départ. Le Cricket propose trois variantes, l’horloge peut imposer les doubles ou les triples, et le Score libre accepte de 1 à 30 tours. Le bilan par joueur apparaît en fin de partie et dans l’historique. L’historique propose un export et un import JSON.

Pour lancer un aperçu depuis la racine du projet, exécutez `python -m http.server 8000 --bind 127.0.0.1 --directory src/web/static`, puis ouvrez [Darts Master](http://127.0.0.1:8000/).

Pour publier le site, déposez le contenu de `src/web/static` sur un hébergement statique. Aucun build, compte, serveur applicatif ni base de données n’est nécessaire. Consultez la [procédure de déploiement](docs/procedure_hosting.md).

L’outil de détection OpenCV reste disponible sur le PC équipé de la caméra. Lancez `python src/web/server.py` et ouvrez [l’interface caméra](http://127.0.0.1:8000/camera/). Consultez la [notice caméra](docs/notice_utilisation.md) pour l’installation et la calibration.

## Objectif du prototype caméra

Créer une application capable d'analyser automatiquement une partie de fléchettes à partir d'une caméra orientée vers la cible. Le système doit détecter les impacts de fléchettes, déterminer leur position sur la cible, calculer le score correspondant, suivre l'état de la partie et fournir une interface simple pour visualiser les résultats.

Ce README sert de guide de contexte pour Codex afin de générer, structurer et maintenir le projet.

---

## Résultat attendu

L'application doit permettre de :

* Brancher ou sélectionner une caméra.
* Afficher le flux vidéo en direct.
* Calibrer la cible de fléchettes.
* Détecter l'arrivée d'une nouvelle fléchette.
* Localiser précisément le point d'impact ou la pointe visible.
* Convertir la position détectée en score.
* Afficher le score du lancer courant.
* Additionner les scores selon les règles d'une partie.
* Permettre une correction manuelle si la détection est incorrecte.
* Sauvegarder éventuellement les images, vidéos ou événements utiles au debug.

---

## Cas d'usage principal

1. L'utilisateur lance l'application.
2. Il sélectionne une caméra.
3. Il effectue une phase de calibration de la cible.
4. L'application affiche le flux vidéo corrigé et centré sur la cible.
5. Le joueur lance une fléchette.
6. Le système détecte un changement visuel sur la cible.
7. Il estime la position de la fléchette.
8. Il calcule le segment, la zone et le score.
9. Il met à jour l'interface et le total de la manche.
10. L'utilisateur peut valider ou corriger le résultat.

---

## Hypothèses de départ

* Une seule caméra est utilisée dans un premier temps.
* La caméra est fixe pendant toute la partie.
* La cible est visible en entier.
* La cible est une cible classique de fléchettes anglaises, avec les zones : simple, double, triple, bull et bullseye.
* Le système vise d'abord une bonne robustesse dans un environnement contrôlé : éclairage stable, caméra stable, cible bien visible.
* La détection peut être semi-automatique au début : l'utilisateur peut corriger un score ou cliquer sur l'impact.

---

## Technologies recommandées

### Langage principal

Python est recommandé pour le prototype de vision par ordinateur.

### Bibliothèques possibles

* OpenCV : capture vidéo, traitement d'image, calibration, détection de contours.
* NumPy : calculs géométriques.
* FastAPI : API backend optionnelle.
* PyQt, Tkinter ou Streamlit : interface simple de prototype.
* scikit-image : traitements d'image avancés si nécessaire.
* ultralytics / YOLO : optionnel pour une approche par détection IA.
* Navigateur : stockage local des parties du tableau de score web.

### Alternative architecture web

Pour une version plus complète :

* Backend : Python FastAPI.
* Vision : module Python indépendant.
* Frontend : Angular ou React.
* Communication vidéo : MJPEG, WebSocket ou WebRTC selon le niveau de complexité.

---

## Architecture recommandée

```text
project-root/
├── README.md
├── requirements.txt
├── .env.example
├── src/
│   ├── main.py
│   ├── config.py
│   ├── camera/
│   │   ├── camera_service.py
│   │   └── frame_grabber.py
│   ├── calibration/
│   │   ├── board_calibrator.py
│   │   ├── homography.py
│   │   └── calibration_store.py
│   ├── vision/
│   │   ├── dart_detector.py
│   │   ├── motion_detector.py
│   │   ├── impact_detector.py
│   │   ├── image_preprocessor.py
│   │   └── debug_draw.py
│   ├── scoring/
│   │   ├── dartboard_model.py
│   │   ├── score_calculator.py
│   │   └── game_rules.py
│   ├── game/
│   │   ├── game_state.py
│   │   ├── player.py
│   │   └── turn_manager.py
│   ├── ui/
│   │   └── app.py
│   └── utils/
│       ├── geometry.py
│       ├── logging.py
│       └── file_utils.py
├── tests/
│   ├── test_geometry.py
│   ├── test_score_calculator.py
│   ├── test_dartboard_model.py
│   └── test_game_rules.py
├── data/
│   ├── calibration/
│   ├── samples/
│   ├── debug_frames/
│   └── recordings/
└── docs/
    ├── calibration.md
    ├── scoring.md
    └── vision_pipeline.md
```

---

## Description des modules

### `camera/`

Responsable de l'accès caméra.

Fonctions attendues :

* Lister les caméras disponibles.
* Ouvrir une caméra par index ou identifiant.
* Lire les frames en continu.
* Gérer la résolution et les FPS.
* Fournir la dernière image disponible.
* Détecter une perte de flux.

### `calibration/`

Responsable de la calibration de la cible.

Objectifs :

* Identifier le centre de la cible.
* Identifier les anneaux : bull, triple, double.
* Identifier l'orientation de la cible, notamment le segment 20 en haut.
* Calculer une transformation perspective si la caméra n'est pas parfaitement de face.
* Stocker les paramètres de calibration.

La calibration peut être manuelle dans un premier temps :

* L'utilisateur clique sur le centre.
* L'utilisateur clique sur le haut du segment 20.
* L'utilisateur indique le rayon extérieur de la double.
* L'utilisateur peut ajuster les cercles de scoring.

Ensuite, une calibration semi-automatique ou automatique pourra être ajoutée.

### `vision/`

Responsable du traitement d'image.

Pipeline initial recommandé :

1. Capturer une frame de référence avant le lancer.
2. Capturer les frames en continu.
3. Détecter les différences avec la frame de référence.
4. Identifier les zones nouvellement modifiées.
5. Filtrer les petits bruits.
6. Chercher une forme allongée correspondant à une fléchette.
7. Estimer la pointe de la fléchette.
8. Convertir le point détecté dans le repère normalisé de la cible.

Approches possibles :

* Soustraction d'arrière-plan.
* Différence absolue entre frames.
* Détection de contours.
* Détection de lignes avec Hough Transform.
* Segmentation par couleur si les fléchettes ont une couleur connue.
* Modèle IA entraîné sur images annotées.

### `scoring/`

Responsable du modèle géométrique de la cible et du calcul de score.

Fonctions attendues :

* Convertir un point image en coordonnées polaires par rapport au centre de la cible.
* Déterminer l'angle du point.
* Déterminer le segment correspondant.
* Déterminer la zone : hors cible, simple, double, triple, bull, bullseye.
* Calculer le score final.

Ordre classique des segments, dans le sens horaire à partir du 20 :

```text
20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5
```

Zones à modéliser :

* Bullseye : 50 points.
* Bull : 25 points.
* Simple intérieur.
* Triple.
* Simple extérieur.
* Double.
* Hors cible.

### `game/`

Responsable de l'état de la partie.

Fonctions attendues :

* Gérer plusieurs joueurs.
* Gérer les tours.
* Gérer 3 fléchettes par tour.
* Suivre le score total.
* Supporter au minimum un mode libre.
* Optionnel : supporter le 301 / 501 avec règles de finish.

### `ui/`

Interface utilisateur.

Fonctions minimales :

* Afficher le flux caméra.
* Afficher la cible calibrée avec overlay.
* Afficher les impacts détectés.
* Afficher le score du lancer.
* Afficher le score total du joueur courant.
* Boutons : démarrer, calibrer, reset, valider, corriger.

---

## Modèle géométrique de la cible

Après calibration, la cible doit être représentée dans un repère normalisé :

* Centre : `(0, 0)`.
* Rayon extérieur de la double : `1.0`.
* Axe vertical supérieur : direction du segment 20.

Chaque point d'impact est converti en :

```text
r = distance au centre / rayon extérieur
theta = angle par rapport à l'axe du 20
```

Le rayon `r` permet d'identifier la zone.
L'angle `theta` permet d'identifier le segment.

Valeurs approximatives à adapter selon calibration :

```text
bullseye_radius ≈ 0.035
bull_radius ≈ 0.085
triple_inner_radius ≈ 0.53
triple_outer_radius ≈ 0.59
double_inner_radius ≈ 0.93
double_outer_radius = 1.00
```

Ces valeurs sont indicatives. Le projet doit permettre de les configurer.

---

## Calcul du score

Exemple de logique :

```text
si r > double_outer_radius:
    score = 0
sinon si r <= bullseye_radius:
    score = 50
sinon si r <= bull_radius:
    score = 25
sinon:
    segment = segment_from_angle(theta)
    si triple_inner_radius <= r <= triple_outer_radius:
        score = segment * 3
    sinon si double_inner_radius <= r <= double_outer_radius:
        score = segment * 2
    sinon:
        score = segment
```

Attention : la précision au niveau des fils métalliques est difficile. Prévoir une marge d'incertitude et une correction manuelle.

---

## Détection d'une fléchette

### Version 1 : approche simple par différence d'image

Cette version est recommandée pour commencer.

Principe :

* Avant chaque lancer, conserver une image de référence stable.
* Après lancer, attendre que l'image se stabilise.
* Calculer la différence entre la frame actuelle et la référence.
* Seuiller la différence.
* Nettoyer avec morphologie.
* Trouver les contours significatifs.
* Identifier la zone correspondant à la nouvelle fléchette.
* Estimer la pointe.

Limites :

* Sensible aux ombres.
* Sensible aux variations de lumière.
* Sensible aux mouvements de caméra.
* Peut confondre la main du joueur avec une fléchette si elle reste dans le champ.

### Version 2 : détection par forme

Utiliser les contours ou lignes pour identifier une forme longue et fine.

Critères possibles :

* Ratio largeur / hauteur élevé ou faible.
* Contour allongé.
* Présence d'une ligne principale.
* Orientation cohérente avec une fléchette plantée.

### Version 3 : IA supervisée

Entraîner un modèle de détection d'objet pour localiser :

* La fléchette entière.
* La pointe de la fléchette.
* La zone d'impact.

Cette version nécessite :

* Un dataset d'images.
* Des annotations.
* Une phase d'entraînement.
* Des tests sur différentes conditions de lumière et caméras.

---

## Gestion de la calibration

Créer un fichier de calibration JSON, par exemple :

```json
{
  "camera_id": 0,
  "image_width": 1280,
  "image_height": 720,
  "center": [640, 360],
  "top_direction_point": [640, 80],
  "double_outer_radius_px": 300,
  "bullseye_radius_ratio": 0.035,
  "bull_radius_ratio": 0.085,
  "triple_inner_radius_ratio": 0.53,
  "triple_outer_radius_ratio": 0.59,
  "double_inner_radius_ratio": 0.93,
  "double_outer_radius_ratio": 1.0,
  "homography": null
}
```

Le fichier doit être sauvegardé dans :

```text
data/calibration/default_calibration.json
```

---

## Configuration

Créer un fichier `.env.example` :

```env
CAMERA_INDEX=0
CAMERA_WIDTH=1280
CAMERA_HEIGHT=720
CAMERA_FPS=30
DEBUG_SAVE_FRAMES=true
DEBUG_OUTPUT_DIR=data/debug_frames
CALIBRATION_FILE=data/calibration/default_calibration.json
```

---

## API interne recommandée

### `DartDetector`

```python
class DartDetector:
    def set_reference_frame(self, frame):
        pass

    def detect(self, frame):
        """Retourne une détection ou None."""
        pass
```

Résultat attendu :

```python
@dataclass
class DartDetection:
    impact_point: tuple[int, int]
    confidence: float
    contour_area: float | None = None
    debug_info: dict | None = None
```

### `ScoreCalculator`

```python
class ScoreCalculator:
    def calculate_score(self, point: tuple[int, int]) -> ScoreResult:
        pass
```

Résultat attendu :

```python
@dataclass
class ScoreResult:
    score: int
    segment: int | None
    multiplier: int
    zone: str
    radius_ratio: float
    angle_degrees: float
```

Zones possibles :

```text
MISS
SINGLE
DOUBLE
TRIPLE
BULL
BULLSEYE
UNKNOWN
```

---

## Stratégie de développement par étapes

### Étape 1 : squelette du projet

* Créer la structure de dossiers.
* Ajouter `requirements.txt`.
* Ajouter un script `main.py` lançant la caméra.
* Afficher le flux vidéo.

### Étape 2 : calibration manuelle

* Afficher une frame figée.
* Permettre à l'utilisateur de cliquer sur le centre.
* Permettre de définir le rayon extérieur.
* Permettre de définir l'orientation du segment 20.
* Sauvegarder la calibration.

### Étape 3 : modèle de scoring

* Implémenter le modèle polaire.
* Écrire les tests unitaires.
* Tester des points connus : bullseye, bull, triple 20, double 20, miss.

### Étape 4 : détection simple de fléchette

* Capturer une frame de référence.
* Détecter une différence après lancer.
* Trouver les contours.
* Estimer un point d'impact.
* Afficher un overlay de debug.

### Étape 5 : intégration scoring + détection

* Convertir le point détecté en score.
* Afficher le résultat sur l'interface.
* Ajouter une validation manuelle.

### Étape 6 : gestion de partie

* Ajouter joueurs.
* Ajouter tours.
* Ajouter 3 fléchettes par tour.
* Ajouter score cumulé.

### Étape 7 : robustesse

* Ajouter logs.
* Ajouter sauvegarde des frames problématiques.
* Ajouter un mode replay depuis une vidéo.
* Ajouter tests sur images fixes.

### Étape 8 : amélioration IA optionnelle

* Collecter dataset.
* Annoter les fléchettes.
* Entraîner un modèle.
* Comparer IA vs détection classique.

---

## Commandes attendues

### Installation

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Sous Windows :

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

### Lancement

```bash
python src/main.py
```

### Tests

```bash
pytest
```

---

## Exemple de `requirements.txt`

```text
opencv-python
numpy
python-dotenv
pydantic
pytest
```

Optionnel :

```text
fastapi
uvicorn
streamlit
scikit-image
ultralytics
```

---

## Fonctionnalités de debug importantes

Prévoir dès le départ :

* Sauvegarde de la frame avant lancer.
* Sauvegarde de la frame après lancer.
* Sauvegarde du masque de différence.
* Sauvegarde de l'image avec contours détectés.
* Sauvegarde de l'image avec impact estimé.
* Logs des scores calculés.
* Mode replay depuis un fichier vidéo.

Cela facilitera énormément l'amélioration de l'algorithme.

---

## Contraintes et difficultés connues

### Occlusion

La fléchette peut masquer une partie de la cible. La pointe réelle peut être difficile à voir.

### Ombres

Une fléchette crée souvent une ombre qui peut être confondue avec la fléchette elle-même.

### Caméra inclinée

Si la caméra n'est pas en face de la cible, il faut corriger la perspective.

### Éclairage

Un éclairage instable peut déclencher de fausses détections.

### Plusieurs fléchettes

Après plusieurs lancers, il faut détecter seulement la nouvelle fléchette, pas toutes les fléchettes déjà présentes.

### Zone proche des fils

Le score peut être ambigu si la pointe est proche d'une séparation entre deux zones.

---

## Règles de qualité pour Codex

Quand Codex génère du code pour ce projet, il doit :

* Favoriser des modules petits et testables.
* Ne pas mettre toute la logique dans `main.py`.
* Ajouter des dataclasses pour les structures de données.
* Ajouter des tests unitaires pour la géométrie et le scoring.
* Éviter les valeurs magiques dispersées dans le code.
* Centraliser la configuration.
* Documenter les fonctions importantes.
* Prévoir des logs utiles.
* Prévoir un mode debug visuel.
* Séparer clairement : caméra, vision, scoring, état de partie, interface.

---

## Critères d'acceptation MVP

Le MVP est considéré comme fonctionnel si :

* Une caméra peut être ouverte.
* Le flux vidéo est affiché.
* Une cible peut être calibrée manuellement.
* Un point cliqué manuellement sur la cible retourne le bon score.
* Une différence d'image permet de détecter une nouvelle fléchette dans des conditions simples.
* Le score détecté est affiché.
* L'utilisateur peut corriger le score.
* Les tests du module scoring passent.

---

## Idées d'amélioration futures

* Utiliser deux caméras pour améliorer la précision.
* Ajouter un modèle IA pour détecter la pointe.
* Ajouter reconnaissance vocale pour annoncer les scores.
* Ajouter synthèse vocale pour lire les scores.
* Ajouter mode compétition 301 / 501.
* Ajouter statistiques joueur.
* Ajouter historique des parties.
* Ajouter interface web responsive.
* Ajouter détection automatique de la cible.
* Ajouter correction automatique de perspective.
* Ajouter export CSV des parties.

---

## Prompt recommandé pour Codex

Utiliser ce prompt avec Codex :

```text
Tu travailles sur un projet Python de reconnaissance vidéo de fléchettes avec caméra.
Lis le README complet avant de modifier le code.
Respecte l'architecture proposée.
Commence par implémenter un MVP simple et testable : caméra, calibration manuelle, modèle de scoring, puis détection par différence d'image.
Privilégie un code clair, modulaire, testé et facile à améliorer.
Ne crée pas de dépendance IA tant que le pipeline classique OpenCV n'est pas fonctionnel.
Quand tu ajoutes une fonctionnalité, ajoute ou mets à jour les tests associés.
```

---

## Priorité absolue

La priorité du projet n'est pas d'obtenir immédiatement une détection parfaite, mais de construire une base propre :

1. Calibration fiable.
2. Modèle de scoring correct.
3. Debug visuel complet.
4. Détection simple mais améliorable.
5. Correction manuelle possible.

Une fois ces fondations solides, les algorithmes de détection pourront être améliorés progressivement.
