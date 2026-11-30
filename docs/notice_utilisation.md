# Notice de l’outil caméra

Cette notice concerne le prototype Python de reconnaissance vidéo. Le tableau de score sans caméra se lance directement depuis le site statique. Consultez sa [procédure d'hébergement](procedure_hosting.md).

## État actuel de l'application

Le MVP actuel propose deux interfaces :

- une application Python avec une fenêtre OpenCV locale ;
- une interface web légère, pensée pour être ouverte depuis un téléphone sur le même réseau.

Il permet de :

- ouvrir une caméra branchée à l'ordinateur ;
- afficher le flux vidéo ;
- calibrer manuellement la cible ;
- calculer le score d'un point cliqué ;
- détecter une fléchette par différence d'image dans des conditions simples ;
- corriger manuellement le score ;
- sauvegarder des images de debug.

Le MVP web utilise pour l'instant la caméra branchée au PC. Le téléphone sert d'écran et de panneau de contrôle. L'utilisation directe de la caméra du téléphone viendra dans une étape suivante.

## Préparation

Place-toi dans le dossier du projet :

```powershell
cd C:\Data\Developpement\darts-master
```

Active l'environnement virtuel :

```powershell
.\.venv\Scripts\Activate.ps1
```

Si PowerShell bloque l'activation, autorise temporairement les scripts pour cette session :

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

Installe ou mets à jour les dépendances :

```powershell
python -m pip install -r requirements.txt
```

## Vérifier que tout fonctionne

Lance les tests :

```powershell
python -B -m pytest
```

Alternative sans pytest :

```powershell
python -B -m unittest discover -s tests -v
```

Les tests valident surtout le modèle de scoring, la calibration, les règles simples de score et la détection sur image synthétique.

## Lancer l'application

Lance l'interface locale OpenCV :

```powershell
python src/main.py
```

Une fenêtre nommée `Darts MVP` doit s'ouvrir avec le flux de la caméra.

Si la caméra ne s'ouvre pas, vérifie dans `.env.example` les valeurs suivantes, puis crée un fichier `.env` si tu veux les personnaliser :

```env
CAMERA_INDEX=0
CAMERA_WIDTH=1280
CAMERA_HEIGHT=720
CAMERA_FPS=30
```

Si tu as plusieurs caméras, essaie `CAMERA_INDEX=1`, puis `2`, etc.

## Lancer l'interface web pour téléphone

Lance le serveur web en écoutant sur le réseau local :

```powershell
python src/web/server.py --host 0.0.0.0 --port 8000
```

Sur le PC, ouvre :

```text
http://127.0.0.1:8000/camera/
```

Pour ouvrir depuis un téléphone :

1. connecte le PC et le téléphone au même réseau Wi-Fi ;
2. récupère l'adresse IPv4 du PC avec :

```powershell
ipconfig
```

3. cherche la ligne `Adresse IPv4`, par exemple `192.168.1.42` ;
4. ouvre sur le téléphone :

```text
    http://192.168.1.42:8000/camera/
```

Remplace `192.168.1.42` par l'adresse réelle du PC.

Si le téléphone n'arrive pas à se connecter, vérifie le pare-feu Windows et autorise Python à recevoir des connexions privées sur le réseau local.

Dans cette version web, le téléphone ne demande pas l'accès à sa propre caméra. Le flux vidéo vient de la caméra du PC et est affiché dans le navigateur du téléphone.

## Utiliser l'interface web

Dans la page web :

1. appuie sur `Nouvelle partie` ;
2. choisis le type : `301`, `501` ou `Cricket` ;
3. choisis le nombre de joueurs ;
4. saisis les noms ;
5. appuie sur `Créer` ;
6. appuie sur `Calibrer` ;
7. touche l'image vidéo sur le centre de la cible ;
8. touche le haut du segment 20 ;
9. touche le bord extérieur de l'anneau double ;
10. appuie sur `Référence` avant le lancer ;
11. lance une fléchette ;
12. appuie sur `Détecter` ;
13. appuie sur `Corriger`, puis touche le bon point d'impact si le score est faux.

Les boutons disponibles sont :

```text
Nouvelle partie  affiche le formulaire de création
Créer            démarre une partie 301, 501 ou Cricket avec les joueurs saisis
Calibrer    démarre la calibration en 3 touches
Référence   capture l'image avant lancer
Détecter    détecte une différence avec l'image de référence
Corriger    permet de toucher le bon impact manuellement
Debug       sauvegarde les images de diagnostic
Reset       remet le score à zéro
```

En `301` et `501`, le score affiché correspond au reste à atteindre. Le MVP applique une règle simple : un lancer qui dépasse le score restant ne soustrait rien. Les règles avancées comme double-out pourront être ajoutées plus tard.

En `Cricket`, les cibles suivies sont `20`, `19`, `18`, `17`, `16`, `15` et `BULL`. Une simple compte une marque, une double deux marques, une triple trois marques. Le bull vaut une marque et le bullseye deux marques.

## Installer la caméra

Pour obtenir un test fiable :

- fixe la caméra pour qu'elle ne bouge pas pendant la partie ;
- cadre la cible en entier ;
- évite les reflets forts sur les anneaux ;
- garde un éclairage stable ;
- évite que la main reste devant la cible après le lancer ;
- fais les premiers tests avec une seule fléchette.

Le MVP détecte une différence entre deux images. Tout mouvement parasite peut donc être détecté à la place de la fléchette.

## Calibrer la cible

Dans la fenêtre vidéo, appuie sur `c`.

Clique ensuite dans cet ordre :

1. centre exact de la cible ;
2. haut du segment 20 ;
3. bord extérieur de l'anneau double.

Appuie sur `Espace` ou `Entrée` pour enregistrer.

La calibration est sauvegardée ici :

```text
data/calibration/default_calibration.json
```

Au prochain lancement, elle sera rechargée automatiquement si le fichier existe.

## Tester le scoring manuel

Après calibration, clique directement sur la cible dans la fenêtre vidéo.

L'application :

- calcule le score du point cliqué ;
- affiche le score du lancer ;
- met à jour le total ;
- considère ce clic comme une correction manuelle.

C'est le test le plus important au début : si le scoring manuel est faux, il faut corriger la calibration avant d'améliorer la détection automatique.

## Détecter une fléchette

Le cycle de détection actuel est volontairement simple :

1. retire les fléchettes de la cible ou place-toi dans l'état de référence voulu ;
2. appuie sur `r` pour capturer l'image de référence ;
3. lance une fléchette ;
4. attends que l'image soit stable ;
5. appuie sur `d` ou `Espace` pour lancer la détection ;
6. vérifie le score affiché ;
7. si le score est incorrect, clique sur le bon point d'impact pour corriger.

Important : appuie de nouveau sur `r` quand tu veux définir une nouvelle image de référence. Pour plusieurs fléchettes, la référence doit représenter l'état avant la prochaine fléchette à détecter.

## Commandes clavier

```text
c        calibrer la cible
r        capturer l'image de référence
d        détecter une fléchette
Espace   détecter une fléchette, ou valider la calibration pendant la calibration
clic     corriger manuellement le point d'impact
s        sauvegarder les images de debug
x        remettre le score à zéro
q        quitter
Esc      quitter ou annuler la calibration
```

## Images de debug

Appuie sur `s` pour sauvegarder les images utiles au diagnostic.

Les fichiers sont créés dans :

```text
data/debug_frames
```

Selon l'état courant, l'application peut sauvegarder :

- l'image de référence ;
- l'image courante ;
- le masque de différence ;
- l'image avec l'overlay de calibration et de détection.

Ces fichiers sont indispensables pour améliorer la détection progressivement.

## Limites connues du MVP

La détection automatique est volontairement basique. Elle peut échouer si :

- l'éclairage change ;
- la caméra bouge ;
- une ombre apparaît ;
- la main reste dans l'image ;
- plusieurs fléchettes sont déjà présentes ;
- la fléchette est proche d'un fil de séparation ;
- la pointe exacte n'est pas visible.

Ce comportement est normal pour ce stade. La priorité est d'avoir une calibration fiable, un scoring correct et des images de debug exploitables.

## Objectif application web et téléphone

Le premier MVP web est maintenant disponible. La trajectoire recommandée pour aller plus loin est :

1. conserver les modules Python existants pour le scoring, la calibration, la détection et le debug ;
2. ajouter un backend web Python, par exemple FastAPI ;
3. ajouter une interface responsive utilisable sur ordinateur et téléphone ;
4. exposer les actions principales : calibrer, capturer référence, détecter, corriger, sauvegarder debug ;
5. ajouter ensuite un vrai flux vidéo web.

Deux usages mobiles sont possibles :

- téléphone comme interface de contrôle : le PC garde la caméra branchée, le téléphone affiche l'interface web et pilote l'application ;
- téléphone comme caméra : le navigateur du téléphone capture la vidéo et envoie des images au backend ou fait une partie du traitement dans le navigateur.

Le deuxième usage est le plus intéressant, mais il impose une contrainte importante : l'accès à la caméra du téléphone depuis un navigateur exige généralement une page servie en HTTPS, sauf cas particuliers comme `localhost`. Pour un test sur le réseau local, il faudra donc prévoir un certificat local ou une solution de tunnel de développement.

## Proposition de prochaine étape web

La prochaine évolution propre serait un MVP web très simple :

- `src/web/app.py` : serveur FastAPI ;
- `src/web/static/index.html` : interface mobile ;
- API `GET /api/calibration` et `POST /api/calibration` ;
- API `POST /api/score` pour scorer un point cliqué ;
- API `POST /api/detect` pour envoyer deux images et récupérer la détection ;
- page mobile avec vidéo, canvas, boutons et correction manuelle.

Cette approche garde le pipeline classique OpenCV côté Python et évite d'introduire une dépendance IA trop tôt.
