# Parc Autochar — Version Tablette (application web)

Application complète (scan caméra, liste, ajout/modification, import CSV,
étiquettes) qui fonctionne dans le navigateur de la tablette, s'installe
comme une icône, et marche **hors ligne**.

## 1. Installer sur la tablette (le plus simple, 2 minutes)

1. Copiez tout le dossier `parc_autochar_tablet` sur la tablette (clé USB,
   Google Drive, câble, etc.) — ou hébergez-le sur un petit serveur local
   du réseau de l'atelier.
2. Sur la tablette, ouvrez le fichier `index.html` avec **Chrome**.
   - Si le dossier est en local sur la tablette : dans Chrome, tapez
     `file:///storage/emulated/0/Download/parc_autochar_tablet/index.html`
     (adaptez le chemin selon où vous avez copié le dossier), ou utilisez
     une appli comme "Local HTML Server" / "KsWEB" pour le servir en
     `http://localhost`.
   - **Recommandé** : hébergez le dossier sur un petit serveur local
     (voir section 3) — la caméra fonctionne plus facilement en `http(s)`
     qu'en `file://` sur Android.
3. Chrome propose "Ajouter à l'écran d'accueil" (ou menu ⋮ → "Installer
   l'application"). Une icône **Parc Autochar** apparaît alors sur le
   bureau de la tablette, comme une vraie application.
4. Ouvrez-la : elle fonctionne en plein écran, sans barre d'adresse.

À partir de là, **plus besoin d'internet** : tout est stocké localement
sur la tablette.

## 1bis. Code-barre EAN-13 généré depuis l'immatriculation

Le code-barre n'est plus saisi à la main : il est **calculé automatiquement**
à partir de l'immatriculation, au format standard **EAN-13** (13 chiffres).

- Seuls les chiffres de l'immatriculation sont gardés (les lettres/tirets
  sont ignorés) : `12345-A-6` → `123456`.
- S'il y a moins de 12 chiffres, on complète avec des zéros à gauche.
- S'il y en a plus de 12, on garde les 12 derniers.
- Le 13ᵉ chiffre (clé de contrôle) est calculé automatiquement selon la
  norme EAN-13.
- Une immatriculation vide ou sans aucun chiffre ne peut pas générer de
  code-barre — l'ajout ou l'import de ce véhicule est bloqué/ignoré.

**Bouton "Recalculer codes-barres"** (en haut de l'écran) : à utiliser si
vous modifiez des immatriculations existantes en masse, ou après avoir
importé un fichier avec l'ancien format de code-barre. Il recalcule le code
EAN-13 de tous les véhicules à partir de leur immatriculation actuelle, et
vous prévient s'il détecte que deux véhicules génèrent le même code
(immatriculations trop proches ou dupliquées).

## 2. Importer les données

- Onglet **Importer CSV** → choisissez votre fichier. Colonnes utiles :
  `immatriculation` (obligatoire, sert à générer le code-barre),
  `designation, type, unite_detentrice, date_entree, num_c7`. Une éventuelle
  colonne `code_barre` dans votre fichier sera ignorée, elle est recalculée.
- Les données sont stockées **localement dans le navigateur de la
  tablette**. Elles ne se synchronisent pas automatiquement avec le PC —
  pour mettre à jour, réimportez le CSV à jour (les codes-barres déjà
  connus sont mis à jour, pas dupliqués).

⚠️ **Important** : les données de la tablette et celles du PC sont deux
bases séparées. Si vous ajoutez un véhicule sur la tablette, exportez-le
ensuite pour le réintégrer au fichier maître si besoin.

## 3. Servir le dossier en local (recommandé pour la caméra)

Sur un PC du même réseau Wi-Fi que la tablette :

```bash
cd parc_autochar_tablet
python3 -m http.server 8000
```

Puis sur la tablette, dans Chrome : `http://<IP_DU_PC>:8000` (remplacez
par l'adresse IP du PC sur le réseau local, ex: `http://192.168.1.10:8000`).
Ensuite "Ajouter à l'écran d'accueil" comme à l'étape 1.

## 4. Obtenir un vrai fichier .apk (optionnel)

Cette application est une **PWA** (Progressive Web App) : une fois
installée via "Ajouter à l'écran d'accueil", elle se comporte déjà comme
une application native (icône, plein écran, hors-ligne). C'est la méthode
recommandée et la plus simple.

Si vous voulez vraiment un fichier `.apk` classique à distribuer :

1. Hébergez le dossier sur une URL accessible (serveur local, GitHub
   Pages, etc. — voir section 3).
2. Allez sur **https://www.pwabuilder.com**, collez l'URL de votre
   application.
3. L'outil génère automatiquement un `.apk` (ou `.aab`) téléchargeable à
   partir du `manifest.json` déjà présent dans ce dossier.

Cette étape ne peut pas être faite depuis cette conversation (elle
nécessite un outil de build Android externe), mais le dossier fourni est
déjà prêt à être utilisé avec PWABuilder tel quel.

## 5. Fonctionnalités

- **Scanner** : caméra de la tablette (bouton 📷) ou douchette USB/Bluetooth
  qui tape le code puis Entrée — les deux fonctionnent avec le même champ.
- **Liste** : recherche, sélection multiple, suppression, étiquettes pour
  la sélection.
- **Ajout / Modification** : formulaire complet.
- **Import CSV** : mapping de colonnes avec suggestion automatique, mise à
  jour si le code-barre existe déjà.
- **Étiquettes** : génère un aperçu d'impression avec codes-barres
  Code128 — utilisez "Enregistrer en PDF" dans la boîte d'impression de
  Chrome pour obtenir un fichier à imprimer depuis un PC si la tablette
  n'est pas reliée à une imprimante.

## 6. Structure du dossier

```
parc_autochar_tablet/
├── index.html         → structure de l'application
├── style.css          → thème sombre, optimisé tactile
├── app.js             → toute la logique (stockage, scan, CRUD, import, étiquettes)
├── manifest.json       → configuration PWA (icône, nom, mode plein écran)
├── sw.js               → service worker (fonctionnement hors-ligne)
├── icon-192.png / icon-512.png → icônes de l'application
└── lib/                → librairies JS embarquées (scanner caméra, codes-barres, CSV)
```

Aucune dépendance externe au moment de l'utilisation : tout est inclus
dans le dossier `lib/`, donc l'application fonctionne même sans connexion
internet une fois installée.
