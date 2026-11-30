# Déployer Darts Master

Le dossier à publier est `src/web/static`. Il contient le site complet, avec son HTML, son CSS, le moteur de jeu JavaScript et les images. La version publique se lance directement sur un hébergement statique. Elle ne demande aucune commande de build, dépendance serveur, variable d’environnement ni base de données.

## Aperçu local

Depuis la racine du projet, servez le dossier par HTTP avec Python ou un autre serveur de fichiers statiques.

```powershell
python -m http.server 8000 --bind 127.0.0.1 --directory src/web/static
```

Ouvrez [Darts Master](http://127.0.0.1:8000/). Le serveur Python de cette commande sert uniquement des fichiers pour l’aperçu.

## Publication

1. Choisissez un hébergement statique avec HTTPS.
2. Publiez **le contenu** de `src/web/static`, avec `index.html` à la racine publiée. Si l’hébergeur demande un dossier de sortie, indiquez `src/web/static` et laissez la commande de build vide.
3. Ouvrez l’URL HTTPS et créez une partie. Saisissez un lancer, rechargez et vérifiez que le score est restauré.
4. Lors d’une mise à jour, publiez les fichiers ensemble. Si l’hébergeur permet de configurer le cache, faites revalider le HTML et les fichiers JavaScript qui conservent le même nom.

Le site fonctionne à la racine ou dans un sous-dossier grâce aux chemins d’assets relatifs et à la navigation par fragments. Si le site est dans un sous-dossier, ouvrez l’URL avec une barre oblique finale. L’hébergement doit servir les fichiers `.js` avec un type MIME JavaScript.

## Données locales

L’application enregistre la dernière partie, l’historique et le choix de la saisie dans `localStorage` sous la clé `darts-master:v1`. Les sauvegardes existantes sont compatibles. L’application n’applique ni date d’expiration ni limite au nombre de résultats. Le stockage reste lié au profil du navigateur et à l’origine du site, dans la limite de l’espace autorisé par le navigateur.

Dans l’historique, **Protéger le stockage local** demande la persistance au navigateur lorsque cette option est disponible. **Exporter l’historique** télécharge un fichier JSON des parties terminées. **Importer une sauvegarde** ajoute les résultats manquants au même endroit et conserve les résultats déjà présents. Gardez le fichier hors du navigateur pour récupérer l’historique après un effacement ou le transférer vers un autre appareil. Si le stockage est bloqué ou plein, le site avertit et reste jouable pendant la session.

## Vérifications

```powershell
node --test tests/web_game.test.mjs
python -B -m pytest tests -q
```

Les tests JavaScript utilisent Node.js 22 ou supérieur. Les tests Python concernent l’outil caméra et utilisent les dépendances de `requirements.txt`.

## Outil caméra sur le PC

Le prototype OpenCV utilise une caméra branchée au PC. Après installation des dépendances Python, lancez `python src/web/server.py` et ouvrez [l’interface caméra](http://127.0.0.1:8000/camera/). Elle est destinée à un usage local ou sur un réseau privé. Utilisez `WEB_AUTH_TOKEN` en cas d’accès depuis le réseau. La [notice caméra](notice_utilisation.md) détaille le matériel et la calibration.
