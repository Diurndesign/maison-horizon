# Maison Horizon

Page de présentation d'une maison d'architecte : un vol de caméra rendu dans Blender,
que le scroll fait avancer image par image, puis la coupe 3D interactive de la maison.

## Lancer le projet

Dans le terminal de VS Code, depuis ce dossier :

```bash
npm install
npm run dev
```

Puis ouvre l'adresse affichée (en général http://localhost:5173).

## Structure

- `src/components/ui/maison-horizon-film.tsx` : le film piloté par le scroll, les textes, le bloc « La maison » et les vues des pièces (adapté du composant Stone House de 21st.dev).
- `src/components/ui/coupe-maison.tsx` : la coupe 3D (Three.js) avec les points des pièces et leur fiche.
- `public/videos/` : le film (MP4 H.264 et WebM VP9, une image clé toutes les 6 images pour un défilement fluide).
- `public/images/` : première et dernière image du film, vues des pièces.
- `public/models/maison.glb` : la maquette exportée de Blender (compression Draco).
- `public/draco/` : le décodeur Draco, servi en local.

## Régler le film

Dans `maison-horizon-film.tsx` :
- `TRAJET` relie la progression du scroll aux secondes du film (les paliers plats sont les moments de lecture) ;
- `TEMPS` dit quand chaque texte apparaît et disparaît ;
- les textes sont placés en fractions de l'image avec `--x`, `--y`, `--xr`, `--yb`.

Les textes, surfaces et travaux sont un contenu d'exemple, marqué [À remplacer] là où il faut les données du client.

## Mise en ligne

Chaque push sur `main` publie la page sur GitHub Pages grâce au workflow `.github/workflows/pages.yml` :
https://diurndesign.github.io/maison-horizon/
