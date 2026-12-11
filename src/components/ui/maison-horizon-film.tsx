import { useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
  type Variants,
} from "framer-motion";
import { ArrowDownRight, ArrowRight, BrickWall, MapPin, Ruler, Sunset, type LucideIcon } from "lucide-react";

/* Maison Horizon : un vol de caméra rendu dans Blender (Cycles), que le scroll
   fait avancer image par image. Adapté du composant « Stone House » de
   21st.dev : même principe, textes et temps réécrits pour notre maison.

   Le film ne se lit pas tout seul : la position du scroll est sa tête de
   lecture. Là où un texte doit être lu, un écran de scroll n'avance le film
   que d'une fraction de seconde ; là où la caméra voyage, il l'avance de
   plusieurs secondes. Une courbe sans angle relie ces vitesses.

   Fichiers (dossier public/) :
     videos/maison-horizon.mp4, .webm   le film, 1920 x 1080, 20 s, 24 i/s,
                                        une image clé toutes les 6 images
     images/film-premiere.webp          la première image, en attendant le film
     images/film-derniere.webp          la dernière image (mouvement réduit)
     images/piece-*.webp                quatre vues tirées du film */

/** Préfixe des fichiers publics (« / » en local, « /maison-horizon/ » sur GitHub Pages). */
const BASE = import.meta.env.BASE_URL;
const FILM_MP4 = `${BASE}videos/maison-horizon.mp4`;
const FILM_WEBM = `${BASE}videos/maison-horizon.webm`;
const PREMIERE_IMAGE = `${BASE}images/film-premiere.webp`;
const AFFICHE = `${BASE}images/film-derniere.webp`;

const ANCRE_DETAILS = "maison-details";
const ANCRE_PIECES = "maison-pieces";

/** Images par seconde du fichier ; on ne demande que des images entières. */
const CADENCE = 24;
/** Seconde du film où la caméra s'arrête (le film dure 20 s). */
const ARRET = 19.85;

/* Progression du scroll → secondes du film. Les paliers plats sont les zones
   où l'on lit ; les pentes raides, celles où la caméra voyage sans texte. */
const TRAJET: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.04, 0.3],
  [0.15, 2.2], // au-dessus du jardin, sous la phrase d'ouverture
  [0.24, 5.0], // descente vers les marches, film seul
  [0.33, 6.6], // sur la terrasse, sous « Matière »
  [0.4, 8.0],
  [0.52, 8.9], // devant la baie, les trois mots
  [0.58, 10.2], // à travers le verre
  [0.66, 11.8], // dans le séjour, une seule étiquette
  [0.74, 14.6], // la cuisine, puis la sortie
  [0.8, 16.6],
  [0.86, 17.6], // au bord de la piscine, sous « Dehors »
  [0.93, 19.4], // la caméra se retourne vers la maison
  [0.96, ARRET],
  [1, ARRET],
];

/* Tangentes d'une cubique monotone passant par TRAJET : la vitesse reste
   continue et le film ne recule jamais. */
const TANGENTES = (() => {
  const n = TRAJET.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i += 1) d.push((TRAJET[i + 1][1] - TRAJET[i][1]) / (TRAJET[i + 1][0] - TRAJET[i][0]));
  const m = new Array<number>(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i += 1) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i += 1) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return m;
})();

const tempsFilm = (p: number) => {
  let i = 0;
  while (i < TRAJET.length - 2 && p > TRAJET[i + 1][0]) i += 1;
  const [x0, y0] = TRAJET[i];
  const [x1, y1] = TRAJET[i + 1];
  const h = x1 - x0;
  const t = Math.min(1, Math.max(0, (p - x0) / h));
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * y0 +
    (t3 - 2 * t2 + t) * h * TANGENTES[i] +
    (-2 * t3 + 3 * t2) * y1 +
    (t3 - t2) * h * TANGENTES[i + 1]
  );
};

const borner = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const doux = (t: number) => t * t * (3 - 2 * t);

/** Ligne brisée adoucie entre des paires [progression, valeur]. */
const courbe = (points: readonly (readonly [number, number])[], p: number) => {
  if (p <= points[0][0]) return points[0][1];
  for (let i = 0; i < points.length - 1; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    if (p <= x1) return y0 + (y1 - y0) * doux((p - x0) / (x1 - x0));
  }
  return points[points.length - 1][1];
};

/* Assombrissement de toute l'image, jamais d'une zone : seulement là où un
   texte doit tenir sur l'image, et toujours sur de longues rampes. */
const EXPOSITION = [
  [0, 0.12],
  [0.2, 0.12],
  [0.24, 0],
  [0.25, 0],
  [0.29, 0.18],
  [0.36, 0.18],
  [0.4, 0.05],
  [0.48, 0.16],
  [0.56, 0.16],
  [0.6, 0],
  [0.8, 0],
  [0.84, 0.2],
  [0.9, 0.2],
  [0.95, 0.14],
  [1, 0.16],
] as const;
/* Sur téléphone, l'image est recadrée au centre : tout texte passe en clair
   sur une image plus sombre. */
const EXPOSITION_ETROITE = [
  [0, 0.3],
  [0.2, 0.3],
  [0.24, 0.05],
  [0.27, 0.34],
  [0.36, 0.34],
  [0.4, 0.1],
  [0.48, 0.36],
  [0.58, 0.36],
  [0.62, 0.1],
  [0.64, 0.3],
  [0.7, 0.3],
  [0.74, 0.05],
  [0.82, 0.36],
  [0.9, 0.36],
  [1, 0.34],
] as const;

type Fenetre = { entree: readonly [number, number]; sortie?: readonly [number, number] };

/* Quand chaque texte est à l'écran, en progression du scroll. Chaque sortie
   dure une fois et demie l'entrée. Le dernier état n'a pas de sortie. */
const TEMPS = {
  marque: [{ entree: [0.004, 0.03], sortie: [0.155, 0.2] }, { entree: [0.935, 0.955] }],
  prive: [{ entree: [0.028, 0.052], sortie: [0.155, 0.2] }, { entree: [0.94, 0.96] }],
  lieu: [{ entree: [0.012, 0.04], sortie: [0.155, 0.2] }],
  ouverture: [{ entree: [0.03, 0.06], sortie: [0.125, 0.17] }],
  matiereNumero: [{ entree: [0.255, 0.275], sortie: [0.33, 0.36] }],
  matierePhrase: [{ entree: [0.26, 0.28], sortie: [0.33, 0.36] }],
  matiereNote: [{ entree: [0.272, 0.292], sortie: [0.328, 0.358] }],
  motTete: [{ entree: [0.42, 0.44], sortie: [0.535, 0.565] }],
  motLumiere: [{ entree: [0.42, 0.44], sortie: [0.535, 0.565] }],
  motBois: [{ entree: [0.455, 0.475], sortie: [0.535, 0.565] }],
  motVolume: [{ entree: [0.49, 0.51], sortie: [0.535, 0.565] }],
  sejour: [{ entree: [0.6, 0.62], sortie: [0.665, 0.695] }],
  dehors: [{ entree: [0.815, 0.835], sortie: [0.87, 0.9] }],
  finLieu: [{ entree: [0.93, 0.95] }],
  finTitre: [{ entree: [0.935, 0.955] }],
  finTexte: [{ entree: [0.94, 0.96] }],
  cta: [{ entree: [0.945, 0.965] }],
} satisfies Record<string, readonly Fenetre[]>;

type Nom = keyof typeof TEMPS;

/* Les trois mots devant la baie forment une seule composition : chacun
   reste quand le suivant arrive, recule au tiers, puis les trois reviennent
   ensemble un instant avant de partir. */
const ATTENUATION: Partial<Record<Nom, readonly (readonly [number, number])[]>> = {
  motLumiere: [
    [0.455, 1],
    [0.475, 0.3],
    [0.515, 0.3],
    [0.53, 1],
  ],
  motBois: [
    [0.49, 1],
    [0.51, 0.3],
    [0.515, 0.3],
    [0.53, 1],
  ],
};

const INTERACTIFS: ReadonlySet<Nom> = new Set(["cta"]);
/** Décalage d'une ligne sur la précédente, en progression (~3 % d'écran). */
const DECALAGE = 0.006;

const LIEU = "Alpes-Maritimes · Côte d'Azur";
const LIEU_COURT = "Côte d'Azur";

/* Contenu d'exemple, à remplacer par les vraies données du projet. */
const DONNEES: readonly { titre: string; valeur: string; Icone: LucideIcon }[] = [
  { titre: "Lieu", valeur: "Sur les hauteurs, entre mer et collines", Icone: MapPin },
  { titre: "Matières", valeur: "Béton ciré, chêne, enduit à la chaux, verre", Icone: BrickWall },
  { titre: "Surface", valeur: "Environ 150 m² sur deux niveaux", Icone: Ruler },
  { titre: "Orientation", valeur: "Baies plein sud, ouvertes sur le jardin", Icone: Sunset },
];

const PIECES: readonly { nom: string; texte: string; image: string; alt: string }[] = [
  {
    nom: "Terrasse",
    texte: "Une grande dalle claire, de plain-pied avec le séjour, ouverte sur le jardin.",
    image: `${BASE}images/piece-terrasse.webp`,
    alt: "Façade vitrée de la maison au crépuscule, vue depuis la terrasse, intérieur éclairé",
  },
  {
    nom: "Séjour",
    texte: "Un volume vitré sur toute la façade, autour d'un canapé, d'une bibliothèque et du jardin.",
    image: `${BASE}images/piece-sejour.webp`,
    alt: "Séjour chaleureux avec canapé en cuir, fauteuil, bibliothèque et suspension allumée",
  },
  {
    nom: "Cuisine",
    texte: "Un îlot en chêne et pierre, des suspensions basses et la table ronde du soir.",
    image: `${BASE}images/piece-cuisine.webp`,
    alt: "Cuisine ouverte avec îlot central, tabourets et table ronde en bois",
  },
  {
    nom: "Jardin",
    texte: "La piscine au pied des oliviers, et la maison qui s'allume à la tombée du jour.",
    image: `${BASE}images/piece-jardin.webp`,
    alt: "La maison éclairée au crépuscule, vue depuis le jardin, avec la piscine au premier plan",
  },
];

const SOUPLE = [0.22, 1, 0.36, 1] as const;
const SEQUENCE: Variants = { sortie: {}, montre: { transition: { staggerChildren: 0.09, delayChildren: 0.1 } } };
const MORCEAU: Variants = {
  sortie: { opacity: 0, y: 18 },
  montre: { opacity: 1, y: 0, transition: { duration: 0.9, ease: SOUPLE } },
};
const LIGNE: Variants = { sortie: { y: "108%" }, montre: { y: "0%", transition: { duration: 1, ease: SOUPLE } } };

/** Chaque ligne dans son propre masque, rembourré pour ne couper aucun glyphe. */
const Lignes = ({ lignes }: { lignes: readonly string[] }) => (
  <>
    {lignes.map((l) => (
      <span className="mh-z" key={l}>
        <span className="mh-zi">{l}</span>
      </span>
    ))}
  </>
);

/** Combien la pièce i est montée dans le cadre, de 0 à 1. */
const montee = (s: number, i: number) => (i <= 0 ? 1 : doux(borner((s - (i - 1) - 0.22) / 0.6)));

function Feuille({ etape, i, image, alt }: { etape: MotionValue<number>; i: number; image: string; alt: string }) {
  const derniere = i === PIECES.length - 1;
  const y = useTransform(etape, (s) => {
    const monte = (1 - montee(s, i)) * 100;
    const suivante = derniere ? 0 : montee(s, i + 1) * 14;
    return `${(monte - suivante).toFixed(3)}%`;
  });
  const interieur = useTransform(etape, (s) => `${(-(1 - montee(s, i)) * 68).toFixed(3)}%`);
  const proximite = useTransform(etape, (s) => 1.1 - 0.1 * montee(s, i));
  const ombre = useTransform(etape, (s) => (derniere ? 0 : montee(s, i + 1) * 0.55));
  return (
    <motion.div className="mh-feuille" style={{ y, zIndex: i }}>
      <motion.img
        src={image}
        alt={alt}
        loading={i === 0 ? "eager" : "lazy"}
        decoding="async"
        style={{ y: interieur, scale: proximite }}
      />
      <motion.span className="mh-ombre" style={{ opacity: ombre }} aria-hidden />
    </motion.div>
  );
}

/* Les pièces : une scène qui tient trois écrans pendant que les quatre vues
   montent l'une après l'autre. */
function Pieces() {
  const segment = useRef<HTMLDivElement>(null);
  const { scrollYProgress: course } = useScroll({ target: segment, offset: ["start start", "end end"] });
  const { scrollYProgress: arrivee } = useScroll({ target: segment, offset: ["start end", "start start"] });
  const souple = useSpring(course, { stiffness: 170, damping: 32, mass: 0.4, restDelta: 0.0004 });
  const etape = useTransform(souple, (v) => v * (PIECES.length - 1));
  const taille = useTransform(arrivee, [0, 1], [0.9, 1]);
  const [active, setActive] = useState(0);
  useMotionValueEvent(etape, "change", (s) => {
    const n = Math.min(PIECES.length - 1, Math.max(0, Math.floor(s + 0.48)));
    setActive((a) => (a === n ? a : n));
  });

  return (
    <div className="mh-pieces" id={ANCRE_PIECES} tabIndex={-1} ref={segment}>
      <div className="mh-scene">
        <motion.div className="mh-cadre" style={{ scale: taille }}>
          {PIECES.map((p, i) => (
            <Feuille key={p.nom} etape={etape} i={i} image={p.image} alt={p.alt} />
          ))}
        </motion.div>
        <motion.div
          className="mh-index"
          variants={SEQUENCE}
          initial="sortie"
          whileInView="montre"
          viewport={{ once: true, margin: "0px 0px -20% 0px" }}
        >
          <motion.span className="mh-petit" variants={MORCEAU}>
            La maison
          </motion.span>
          <motion.ol className="mh-noms" variants={SEQUENCE}>
            {PIECES.map((p, i) => (
              <motion.li
                className="mh-nom"
                key={p.nom}
                data-on={active === i}
                aria-current={active === i ? "step" : undefined}
                variants={MORCEAU}
              >
                <small>0{i + 1}</small>
                {p.nom}
              </motion.li>
            ))}
          </motion.ol>
          <motion.div className="mh-description" variants={MORCEAU} aria-live="polite">
            {PIECES.map((p, i) => (
              <p key={p.nom} data-on={active === i} aria-hidden={active !== i}>
                {p.texte}
              </p>
            ))}
          </motion.div>
          <motion.a className="mh-demande" href="#contact" variants={MORCEAU}>
            <span className="mh-demande-mot">
              <span>Demander une visite</span>
              <span aria-hidden>Demander une visite</span>
            </span>
            <ArrowRight size={16} strokeWidth={1.6} aria-hidden />
          </motion.a>
        </motion.div>
      </div>
    </div>
  );
}

/** Les mêmes quatre vues en simple suite, pour le mouvement réduit. */
const VuesFixes = () => (
  <div className="mh-fixes" id={ANCRE_PIECES} tabIndex={-1}>
    {PIECES.map((p) => (
      <figure key={p.nom}>
        <img src={p.image} alt={p.alt} loading="lazy" decoding="async" />
        <figcaption>
          <b>{p.nom}</b>
          <p>{p.texte}</p>
        </figcaption>
      </figure>
    ))}
  </div>
);

const STYLE = `
.maison-horizon {
  --mh-encre: #1d1a16;
  --mh-clair: #f5efe6;
  --mh-fond: #11100d;
  /* La boîte du film quand il couvre le cadre : les textes sont placés en
     fractions de cette boîte, donc au même endroit de l'image à tout format. */
  --mh-l: max(100vw, 177.78svh);
  --mh-h: max(100svh, 56.25vw);
  --mh-bord: clamp(20px, 3.4vw, 64px);
  position: relative;
  background: var(--mh-fond);
  color: var(--mh-clair);
  font-family: "Albert Sans", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.maison-horizon *, .maison-horizon *::before, .maison-horizon *::after { box-sizing: border-box; }
.maison-horizon .mh-segment { position: relative; height: 760svh; }
.maison-horizon .mh-image {
  position: sticky; top: 0; height: 100svh; overflow: hidden; background: var(--mh-fond);
}
.maison-horizon .mh-film {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transform-origin: 50% 46%;
}
.maison-horizon .mh-expo, .maison-horizon .mh-relais, .maison-horizon .mh-grain, .maison-horizon .mh-voile {
  position: absolute; inset: 0; pointer-events: none;
}
.maison-horizon .mh-expo { background: #0c0b09; opacity: 0; }
/* un voile permanent à gauche et en bas, là où les textes se posent */
.maison-horizon .mh-voile {
  background:
    linear-gradient(to right, rgba(12, 11, 9, 0.55), rgba(12, 11, 9, 0) 46%),
    linear-gradient(to top, rgba(12, 11, 9, 0.5), rgba(12, 11, 9, 0) 38%);
}
.maison-horizon .mh-grain { opacity: 0.55; background-repeat: repeat; image-rendering: pixelated; }
.maison-horizon .mh-relais {
  top: auto; height: 42%; opacity: 0;
  background: linear-gradient(to bottom, rgba(17,16,13,0) 0%, rgba(17,16,13,0.08) 24%, rgba(17,16,13,0.33) 48%,
    rgba(17,16,13,0.72) 72%, rgba(17,16,13,0.97) 93%, rgb(17,16,13) 100%);
}
.maison-horizon .mh-part { position: absolute; z-index: 2; pointer-events: none; }
.maison-horizon .mh-part a, .maison-horizon .mh-part button { pointer-events: auto; }
.maison-horizon .mh-z { display: block; overflow: hidden; overflow: clip; padding: 0.12em 0.14em 0.22em; margin: -0.12em -0.14em -0.22em; }
.maison-horizon .mh-zi { display: block; }
.maison-horizon .mh-gauche { left: clamp(var(--mh-bord), calc((100vw - var(--mh-l)) / 2 + var(--x) * var(--mh-l)), 70vw); }
.maison-horizon .mh-droite { right: max(var(--mh-bord), calc((100vw - var(--mh-l)) / 2 + var(--xr) * var(--mh-l))); }
.maison-horizon .mh-haut { top: max(28px, calc((100svh - var(--mh-h)) / 2 + var(--y) * var(--mh-h))); }
.maison-horizon .mh-bas { bottom: max(32px, calc((100svh - var(--mh-h)) / 2 + var(--yb) * var(--mh-h))); }
.maison-horizon .mh-gauche.mh-libre { left: calc((100vw - var(--mh-l)) / 2 + var(--x) * var(--mh-l)); }
.maison-horizon .mh-petit {
  display: block; font-size: 11px; font-weight: 550; letter-spacing: 0.18em; line-height: 1.4; text-transform: uppercase;
}
.maison-horizon .mh-petit b { font-weight: 600; }
.maison-horizon .mh-marque, .maison-horizon .mh-lieu { top: clamp(20px, 3.4svh, 38px); }
.maison-horizon .mh-marque { left: var(--mh-bord); }
.maison-horizon .mh-marque .mh-nom-marque { display: block; font-size: 12px; font-weight: 600; letter-spacing: 0.22em; text-transform: uppercase; }
.maison-horizon .mh-prive { left: var(--mh-bord); top: calc(clamp(20px, 3.4svh, 38px) + 22px); opacity: 0.72; }
.maison-horizon .mh-lieu { left: 50%; translate: -50% 0; white-space: nowrap; opacity: 0.8; }
.maison-horizon .mh-ouverture p {
  margin: 0; font-size: clamp(38px, 4.1vw, 80px); font-weight: 400; line-height: 1.06; letter-spacing: -0.028em;
}
.maison-horizon .mh-phrase { margin: 14px 0 0; font-size: clamp(24px, 2.2vw, 42px); font-weight: 430; line-height: 1.22; letter-spacing: -0.016em; }
.maison-horizon .mh-note { opacity: 0.8; }
.maison-horizon .mh-mot { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; }
.maison-horizon .mh-mot strong {
  font-size: clamp(34px, calc(var(--mh-l) * 0.034), 92px); font-weight: 360; line-height: 1; letter-spacing: 0.05em; text-transform: uppercase;
}
.maison-horizon .mh-mot .mh-petit { opacity: 0.9; }
.maison-horizon .mh-axe { translate: -50% 0; text-align: center; }
.maison-horizon .mh-serif { margin: 14px 0 0; font-family: "Instrument Serif", Georgia, serif; font-weight: 400; letter-spacing: -0.012em; }
.maison-horizon .mh-grande { font-size: clamp(52px, 5.4vw, 104px); line-height: 1.02; }
.maison-horizon .mh-fin { display: flex; align-items: flex-end; gap: clamp(28px, 3.4vw, 64px); }
.maison-horizon .mh-fin-titre { font-size: clamp(60px, 6.6vw, 128px); line-height: 1; }
.maison-horizon .mh-fin-texte { margin: 20px 0 0; font-size: 16px; line-height: 1.5; color: rgba(245,239,230,0.76); }
.maison-horizon .mh-cta { position: relative; flex: none; }
.maison-horizon .mh-cta a {
  position: relative; display: grid; place-items: center; width: clamp(108px, 7vw, 136px); aspect-ratio: 1;
  border-radius: 50%; color: var(--mh-clair); transition: transform 0.6s cubic-bezier(0.22,1,0.36,1);
}
.maison-horizon .mh-cta a::before { content: ""; position: absolute; inset: 0; border-radius: 50%; border: 1px solid rgba(245,239,230,0.5); transition: border-color 0.4s ease; }
.maison-horizon .mh-anneau { position: absolute; inset: 0; width: 100%; height: 100%; animation: mh-tourner 60s linear infinite; }
.maison-horizon .mh-anneau text { fill: currentColor; font-size: 7.4px; font-weight: 500; letter-spacing: 0.2em; text-transform: uppercase; }
.maison-horizon .mh-cta svg.mh-fleche { transition: transform 0.5s cubic-bezier(0.22,1,0.36,1); }
.maison-horizon .mh-cta a:hover { transform: scale(1.03); }
.maison-horizon .mh-cta a:hover::before { border-color: rgba(245,239,230,0.9); }
.maison-horizon .mh-cta a:hover svg.mh-fleche { transform: translate(2px, 2px); }
.maison-horizon a:focus-visible { outline: 1px solid currentColor; outline-offset: 6px; }
.maison-horizon [tabindex="-1"]:focus { outline: none; }
@keyframes mh-tourner { to { transform: rotate(360deg); } }

.maison-horizon .mh-apres { position: relative; }
.maison-horizon .mh-apres > .mh-grain { z-index: 3; }
.maison-horizon .mh-apres::before {
  content: ""; position: absolute; z-index: 2; left: 0; right: 0; top: -3px; height: 4px; background: var(--mh-fond); pointer-events: none;
}
.maison-horizon .mh-suite { position: relative; padding: clamp(150px, 28svh, 320px) var(--mh-bord) clamp(130px, 22svh, 260px); }
.maison-horizon .mh-suite-tete {
  display: grid; grid-template-columns: minmax(0, 6fr) minmax(0, 4fr); gap: 0 clamp(32px, 6vw, 120px); align-items: end; max-width: 1320px;
}
.maison-horizon .mh-suite-tete > .mh-petit { grid-column: 1 / -1; margin-bottom: 26px; color: rgba(245,239,230,0.42); }
.maison-horizon .mh-suite-phrase { margin: 0; font-size: clamp(34px, 3.7vw, 68px); font-weight: 380; line-height: 1.1; letter-spacing: -0.028em; }
.maison-horizon .mh-suite-texte { margin: 0 0 0.5em; max-width: 36ch; font-size: 16px; line-height: 1.65; color: rgba(245,239,230,0.56); }
.maison-horizon .mh-donnees {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 56px clamp(28px, 4vw, 80px); max-width: 1320px; margin: clamp(110px, 18svh, 220px) 0 0;
}
.maison-horizon .mh-donnee { display: grid; align-content: start; gap: 10px; }
.maison-horizon .mh-donnee svg { display: block; margin-bottom: 14px; color: rgba(245,239,230,0.4); transition: color 0.4s ease, transform 0.6s cubic-bezier(0.22,1,0.36,1); }
.maison-horizon .mh-donnee dt { color: rgba(245,239,230,0.4); transition: color 0.4s ease; }
.maison-horizon .mh-donnee dd {
  margin: 0; max-width: 24ch; font-size: clamp(16px, 1.15vw, 19px); font-weight: 400; line-height: 1.45; color: rgba(245,239,230,0.76);
  transition: font-weight 0.45s ease, color 0.4s ease;
}
.maison-horizon .mh-donnee:hover svg { color: var(--mh-clair); transform: translateY(-3px); }
.maison-horizon .mh-donnee:hover dt { color: rgba(245,239,230,0.72); }
.maison-horizon .mh-donnee:hover dd { font-weight: 520; color: var(--mh-clair); }

.maison-horizon .mh-pieces { position: relative; height: calc(100svh + 3 * 85svh); }
.maison-horizon .mh-scene {
  position: sticky; top: 0; height: 100svh; display: grid; grid-template-columns: minmax(0, 7fr) minmax(0, 4fr);
  gap: clamp(32px, 5vw, 104px); align-items: center; padding: clamp(28px, 7svh, 88px) var(--mh-bord);
}
.maison-horizon .mh-cadre { position: relative; height: min(74svh, 50vw); overflow: hidden; border-radius: 12px; background: #0c0b09; transform-origin: 50% 60%; }
.maison-horizon .mh-feuille { position: absolute; inset: 0; overflow: hidden; will-change: transform; }
.maison-horizon .mh-feuille img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; will-change: transform; }
.maison-horizon .mh-ombre { position: absolute; inset: 0; background: #0c0b09; opacity: 0; }
.maison-horizon .mh-index > .mh-petit { color: rgba(245,239,230,0.42); }
.maison-horizon .mh-noms { display: grid; gap: 2px; margin: 30px 0 0; padding: 0; list-style: none; }
.maison-horizon .mh-nom {
  display: flex; align-items: baseline; gap: 18px; font-size: clamp(34px, 3.3vw, 60px); font-weight: 330; line-height: 1.14;
  letter-spacing: -0.03em; color: rgba(245,239,230,0.22); transition: color 0.7s ease, font-weight 0.7s ease;
}
.maison-horizon .mh-nom small { min-width: 2.2em; font-size: 11px; font-weight: 550; letter-spacing: 0.16em; }
.maison-horizon .mh-nom[data-on="true"] { color: var(--mh-clair); font-weight: 420; }
.maison-horizon .mh-description { display: grid; max-width: 34ch; margin-top: clamp(26px, 4.5svh, 48px); }
.maison-horizon .mh-description p {
  grid-area: 1 / 1; margin: 0; font-size: 16px; line-height: 1.6; color: rgba(245,239,230,0.62); opacity: 0;
  transform: translate3d(0, 10px, 0); transition: opacity 0.45s ease, transform 0.8s cubic-bezier(0.22,1,0.36,1);
}
.maison-horizon .mh-description p[data-on="true"] { opacity: 1; transform: none; transition-delay: 0.12s; }
.maison-horizon .mh-demande {
  display: inline-flex; align-items: center; gap: 12px; margin-top: clamp(34px, 6svh, 64px); padding: 14px 20px 14px 22px;
  border-radius: 8px; background: linear-gradient(180deg, #f8f3ec 0%, #ece4d8 100%); color: #16140f; font-size: 15px; font-weight: 500; text-decoration: none;
}
.maison-horizon .mh-demande-mot { display: grid; overflow: hidden; height: 1.3em; line-height: 1.3; }
.maison-horizon .mh-demande-mot span { grid-area: 1 / 1; transition: transform 0.55s cubic-bezier(0.22,1,0.36,1); }
.maison-horizon .mh-demande-mot span + span { transform: translateY(110%); }
.maison-horizon .mh-demande:hover .mh-demande-mot span:first-child,
.maison-horizon .mh-demande:focus-visible .mh-demande-mot span:first-child { transform: translateY(-110%); }
.maison-horizon .mh-demande:hover .mh-demande-mot span + span,
.maison-horizon .mh-demande:focus-visible .mh-demande-mot span + span { transform: none; }
.maison-horizon .mh-demande svg { transition: transform 0.5s cubic-bezier(0.22,1,0.36,1); }
.maison-horizon .mh-demande:hover svg { transform: translateX(3px); }

.maison-horizon .mh-fixes {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 56px clamp(24px, 3vw, 48px);
  padding: clamp(60px, 12svh, 140px) var(--mh-bord) clamp(110px, 18svh, 220px);
}
.maison-horizon .mh-fixes figure { margin: 0; }
.maison-horizon .mh-fixes img { display: block; width: 100%; aspect-ratio: 16 / 10; object-fit: cover; border-radius: 10px; }
.maison-horizon .mh-fixes figcaption { margin-top: 18px; }
.maison-horizon .mh-fixes b { display: block; font-size: 22px; font-weight: 420; letter-spacing: -0.015em; }
.maison-horizon .mh-fixes p { margin: 6px 0 0; max-width: 40ch; font-size: 15px; line-height: 1.6; color: rgba(245,239,230,0.62); }

.maison-horizon.mh-calme .mh-segment { height: 100svh; }
.maison-horizon.mh-calme .mh-image { position: relative; }
.maison-horizon.mh-calme .mh-relais { opacity: 1; }
.maison-horizon.mh-calme .mh-anneau { animation: none; }

@media (max-width: 900px) {
  .maison-horizon .mh-suite-tete { grid-template-columns: minmax(0, 1fr); gap: 28px; }
  .maison-horizon .mh-suite-tete > .mh-petit { margin-bottom: 0; }
  .maison-horizon .mh-donnees { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 52px 28px; }
  .maison-horizon .mh-pieces { height: calc(100svh + 3 * 75svh); }
  .maison-horizon .mh-scene {
    grid-template-columns: minmax(0, 1fr); align-content: center; gap: 26px; padding: 18px 20px calc(env(safe-area-inset-bottom, 0px) + 22px);
  }
  .maison-horizon .mh-cadre { height: 44svh; border-radius: 10px; }
  .maison-horizon .mh-noms { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 16px; margin-top: 16px; }
  .maison-horizon .mh-nom { gap: 10px; font-size: 26px; }
  .maison-horizon .mh-nom small { min-width: 0; font-size: 10px; }
  .maison-horizon .mh-description { margin-top: 16px; }
  .maison-horizon .mh-description p { font-size: 15px; }
  .maison-horizon .mh-demande { margin-top: 22px; }
  .maison-horizon .mh-fixes { grid-template-columns: minmax(0, 1fr); padding: 0 20px 110px; }
}
@media (max-width: 560px) {
  .maison-horizon .mh-donnees { grid-template-columns: minmax(0, 1fr); gap: 44px; }
}
/* Sur téléphone, on ne voit que le centre de l'image : tous les blocs passent
   en clair, en bas, dans les marges. */
@media (max-width: 767px) {
  .maison-horizon .mh-segment { height: 620svh; }
  .maison-horizon .mh-part.mh-gauche, .maison-horizon .mh-part.mh-droite { left: 20px; right: 20px; }
  .maison-horizon .mh-part.mh-haut, .maison-horizon .mh-part.mh-bas { top: auto; bottom: calc(env(safe-area-inset-bottom, 0px) + 11svh); }
  .maison-horizon .mh-lieu { display: none; }
  .maison-horizon .mh-fin { flex-direction: column; align-items: flex-start; gap: 24px; }
  .maison-horizon .mh-axe { translate: none; text-align: left; }
  .maison-horizon .mh-part.mh-rangee { left: 20px; right: auto; }
  .maison-horizon .mh-part.mh-r3 { bottom: calc(env(safe-area-inset-bottom, 0px) + 11svh); }
  .maison-horizon .mh-part.mh-r2 { bottom: calc(env(safe-area-inset-bottom, 0px) + 11svh + 96px); }
  .maison-horizon .mh-part.mh-r1 { bottom: calc(env(safe-area-inset-bottom, 0px) + 11svh + 192px); }
  .maison-horizon .mh-part.mh-rt { bottom: calc(env(safe-area-inset-bottom, 0px) + 11svh + 288px); }
  .maison-horizon .mh-mot strong { font-size: 38px; }
}
@media (prefers-reduced-motion: reduce) {
  .maison-horizon .mh-anneau { animation: none; }
}
`;

/** Bruit blanc, un grain par pixel de l'écran, en tuile. */
const tuileGrain = () => {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const cote = Math.round(96 * dpr);
  const c = document.createElement("canvas");
  c.width = cote;
  c.height = cote;
  const g = c.getContext("2d");
  if (!g) return null;
  const image = g.createImageData(cote, cote);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const clair = Math.random() < 0.5;
    const v = clair ? 255 : 0;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = Math.round(Math.random() * (clair ? 16 : 22));
  }
  g.putImageData(image, 0, 0);
  return { url: c.toDataURL("image/png"), taille: cote / dpr };
};

export function MaisonHorizonFilm() {
  const calme = useReducedMotion() ?? false;
  const idAnneau = useId().replace(/:/g, "");
  const segment = useRef<HTMLDivElement>(null);
  const cadreImage = useRef<HTMLDivElement>(null);
  const film = useRef<HTMLVideoElement>(null);
  const expo = useRef<HTMLDivElement>(null);
  const relais = useRef<HTMLDivElement>(null);
  const grain = useRef<HTMLDivElement>(null);
  const grainApres = useRef<HTMLDivElement>(null);
  const parts = useRef<Partial<Record<Nom, HTMLElement | null>>>({});
  const tenir = (nom: Nom) => (el: HTMLElement | null) => {
    parts.current[nom] = el;
  };

  // Une seule tuile de grain pour le film et la suite de la page.
  useEffect(() => {
    const tuile = tuileGrain();
    if (!tuile) return;
    for (const k of [grain.current, grainApres.current]) {
      if (!k) continue;
      k.style.backgroundImage = `url(${tuile.url})`;
      k.style.backgroundSize = `${tuile.taille}px ${tuile.taille}px`;
    }
  }, []);

  useEffect(() => {
    if (calme) return;
    const el = segment.current;
    const image = cadreImage.current;
    const v = film.current;
    const sombre = expo.current;
    const fondu = relais.current;
    if (!el || !image || !v || !sombre || !fondu) return;
    const etroit = window.matchMedia("(max-width: 767px)");

    /* On réveille le décodeur tout de suite : un téléphone ne charge pas une
       vidéo que personne n'a lancée. Une vidéo muette et en ligne peut être
       lancée puis arrêtée sans geste, ce qui suffit pour qu'elle se charge et
       affiche l'image demandée. Sinon, le premier toucher s'en charge. */
    let reveille = false;
    const reveiller = () => {
      if (reveille) return;
      v.muted = true;
      v.defaultMuted = true;
      v.setAttribute("muted", "");
      const lecture = v.play();
      if (!lecture) return;
      lecture
        .then(() => {
          reveille = true;
          v.pause();
        })
        .catch(() => {});
    };
    reveiller();
    window.addEventListener("touchend", reveiller, { passive: true });
    window.addEventListener("pointerup", reveiller, { passive: true });

    /* Les styles ne sont écrits que s'ils changent. */
    const dernier = new Map<HTMLElement, Record<string, string>>();
    const ecrire = (cible: HTMLElement, prop: string, valeur: string) => {
      let avant = dernier.get(cible);
      if (!avant) dernier.set(cible, (avant = {}));
      if (avant[prop] === valeur) return;
      avant[prop] = valeur;
      cible.style.setProperty(prop, valeur);
    };

    const lignes = new Map<Nom, HTMLElement[]>();
    for (const nom of Object.keys(TEMPS) as Nom[]) {
      const bloc = parts.current[nom];
      if (bloc) lignes.set(nom, [...bloc.querySelectorAll<HTMLElement>(".mh-zi")]);
    }

    const poser = (nom: Nom, p: number) => {
      const cible = parts.current[nom];
      if (!cible) return;
      let visible = 0;
      let entree = 0;
      let sortie = 0;
      let fenetre: Fenetre | null = null;
      for (const f of TEMPS[nom] as readonly Fenetre[]) {
        const e = doux(borner((p - f.entree[0]) / (f.entree[1] - f.entree[0])));
        const s = f.sortie ? doux(borner((p - f.sortie[0]) / (f.sortie[1] - f.sortie[0]))) : 0;
        const vis = e * (1 - s);
        if (vis >= visible || !fenetre) {
          visible = vis;
          entree = e;
          sortie = s;
          fenetre = f;
        }
      }
      const att = ATTENUATION[nom];
      const opaque = visible * (att ? courbe(att, p) : 1);
      const ls = lignes.get(nom);
      if (ls?.length && fenetre) {
        const f = fenetre;
        // À l'entrée, chaque ligne sort de son masque ; à la sortie, le bloc s'efface.
        ls.forEach((z, j) => {
          const e = doux(borner((p - f.entree[0] - j * DECALAGE) / (f.entree[1] - f.entree[0])));
          ecrire(z, "transform", `translate3d(0, ${((1 - e) * 108).toFixed(2)}%, 0)`);
        });
        ecrire(cible, "opacity", opaque.toFixed(3));
        ecrire(cible, "transform", `translate3d(0, ${(-sortie * 8).toFixed(2)}px, 0)`);
        ecrire(cible, "filter", sortie < 0.02 || opaque < 0.002 ? "none" : `blur(${(sortie * 1.5).toFixed(2)}px)`);
        return;
      }
      const y = (1 - entree) * 14 - sortie * 8;
      const flou = (1 - entree) * 3.5 + sortie * 1.5;
      ecrire(cible, "opacity", opaque.toFixed(3));
      ecrire(cible, "transform", `translate3d(0, ${y.toFixed(2)}px, 0)`);
      ecrire(cible, "filter", flou < 0.02 || visible < 0.002 ? "none" : `blur(${flou.toFixed(2)}px)`);
      if (INTERACTIFS.has(nom)) ecrire(cible, "visibility", visible < 0.02 ? "hidden" : "visible");
    };

    let image_ = 0;
    let tourne = false;
    let premier = true;
    let actuel = 0;
    let dernierTemps = 0;
    const battement = (maintenant: number) => {
      if (!tourne) return;
      image_ = requestAnimationFrame(battement);
      // Un huitième de l'écart par soixantième de seconde, quel que soit l'écran.
      const dt = dernierTemps ? Math.min(64, maintenant - dernierTemps) : 16.7;
      dernierTemps = maintenant;
      const suivre = 1 - Math.pow(1 - 0.12, dt / 16.7);

      const haut = image.clientHeight;
      const r = el.getBoundingClientRect();
      const etendue = Math.max(1, r.height - haut);
      const parcours = -r.top;
      const but = borner(parcours / etendue);
      if (premier) {
        actuel = but;
        premier = false;
      }
      actuel += (but - actuel) * suivre;
      if (Math.abs(but - actuel) < 0.0003) actuel = but;
      const p = actuel;

      /* Arrondi au milieu d'une image, et demandé seulement si c'est une autre
         image que celle à l'écran et que la précédente demande a abouti. */
      const temps = Math.min(tempsFilm(p), ARRET);
      const tempsImage = (Math.floor(temps * CADENCE) + 0.5) / CADENCE;
      if (v.readyState >= 1 && !v.seeking && Math.abs(v.currentTime - tempsImage) > 0.04) {
        v.currentTime = tempsImage;
      }

      // L'image arrêtée se rapproche encore de 2 %, puis d'un demi-pour-cent en partant.
      const arret = doux(borner((p - 0.96) / 0.04));
      const marche = borner((parcours - etendue) / haut);
      const echelle = 1 + 0.02 * arret + 0.005 * marche;
      ecrire(v, "transform", `translate3d(0, ${(-4 * arret).toFixed(2)}px, 0) scale(${echelle.toFixed(4)})`);

      ecrire(sombre, "opacity", (etroit.matches ? courbe(EXPOSITION_ETROITE, p) : courbe(EXPOSITION, p)).toFixed(3));
      ecrire(fondu, "opacity", doux(borner((parcours - (etendue - haut * 0.6)) / (haut * 0.6))).toFixed(3));

      for (const nom of Object.keys(TEMPS) as Nom[]) poser(nom, p);
    };

    const demarrer = () => {
      if (tourne) return;
      tourne = true;
      dernierTemps = 0;
      image_ = requestAnimationFrame(battement);
    };
    const pause = () => {
      tourne = false;
      cancelAnimationFrame(image_);
    };
    const eveil = new IntersectionObserver(([e]) => (e?.isIntersecting ? demarrer() : pause()), { rootMargin: "35% 0px" });
    eveil.observe(el);
    return () => {
      eveil.disconnect();
      window.removeEventListener("touchend", reveiller);
      window.removeEventListener("pointerup", reveiller);
      pause();
    };
  }, [calme]);

  const glisser = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    const cible = document.getElementById(id);
    if (!cible) return;
    e.preventDefault();
    cible.scrollIntoView({ behavior: calme ? "auto" : "smooth", block: "start" });
    cible.focus({ preventScroll: true });
  };

  const cta = (
    <div className="mh-cta" ref={tenir("cta")} style={calme ? undefined : { opacity: 0, visibility: "hidden" }}>
      <a href={`#${ANCRE_DETAILS}`} aria-label="Explorer la maison" onClick={(e) => glisser(e, ANCRE_DETAILS)}>
        <svg className="mh-anneau" viewBox="0 0 100 100" aria-hidden>
          <defs>
            <path id={idAnneau} d="M 50,50 m -39,0 a 39,39 0 1,1 78,0 a 39,39 0 1,1 -78,0" />
          </defs>
          <text>
            <textPath href={`#${idAnneau}`} textLength={243} lengthAdjust="spacing">
              Explorer la maison · Explorer la maison ·
            </textPath>
          </text>
        </svg>
        <ArrowDownRight className="mh-fleche" size={22} strokeWidth={1.25} aria-hidden />
      </a>
    </div>
  );

  const cache = calme ? undefined : ({ opacity: 0 } as CSSProperties);

  return (
    <section className={`maison-horizon${calme ? " mh-calme" : ""}`} aria-label="Maison Horizon">
      <style>{STYLE}</style>

      <div className="mh-segment" ref={segment}>
        <div className="mh-image" ref={cadreImage}>
          {calme ? (
            <img className="mh-film" src={AFFICHE} alt="La maison éclairée au crépuscule, vue depuis le jardin, la piscine au premier plan" />
          ) : (
            <video
              ref={film}
              className="mh-film"
              preload="auto"
              poster={PREMIERE_IMAGE}
              muted
              playsInline
              disablePictureInPicture
              aria-label="Un vol de caméra au-dessus du jardin, sur la terrasse, à travers la baie vitrée, dans le séjour et la cuisine, puis jusqu'à la piscine face à la maison"
            >
              <source src={FILM_MP4} type='video/mp4; codecs="avc1.640028"' />
              <source src={FILM_WEBM} type="video/webm" />
            </video>
          )}
          <div className="mh-voile" aria-hidden />
          <div className="mh-expo" ref={expo} aria-hidden />
          <div className="mh-relais" ref={relais} aria-hidden />
          <div className="mh-grain" ref={grain} aria-hidden />

          <div className="mh-part mh-marque" ref={tenir("marque")} style={cache}>
            <span className="mh-nom-marque">Maison Horizon</span>
          </div>
          <span className="mh-part mh-prive mh-petit" ref={tenir("prive")} style={cache}>
            Résidence privée
          </span>
          <span className="mh-part mh-lieu mh-petit" ref={tenir("lieu")} style={cache}>
            {LIEU}
          </span>

          {calme ? (
            <div className="mh-part mh-droite mh-bas" style={{ "--xr": 0.052, "--yb": 0.1 } as CSSProperties}>
              <div className="mh-fin">
                <p className="mh-serif mh-fin-titre">
                  Vivre
                  <br />
                  la lumière.
                </p>
                {cta}
              </div>
            </div>
          ) : (
            <>
              {/* Ouverture : en bas à gauche, sur le jardin sombre. */}
              <div
                className="mh-part mh-ouverture mh-gauche mh-bas"
                ref={tenir("ouverture")}
                style={{ "--x": 0.052, "--yb": 0.085, opacity: 0 } as CSSProperties}
              >
                <p>
                  <Lignes lignes={["Une maison posée", "entre jardin et ciel."]} />
                </p>
              </div>

              {/* Matière : sur la terrasse, en bas à gauche. */}
              <div className="mh-part mh-gauche mh-bas" style={{ "--x": 0.052, "--yb": 0.1 } as CSSProperties}>
                <span className="mh-petit" ref={tenir("matiereNumero")} style={{ opacity: 0 }}>
                  <b>01</b> / Matière
                </span>
                <p className="mh-phrase" ref={tenir("matierePhrase")} style={{ opacity: 0 }}>
                  <Lignes lignes={["Béton ciré, chêne,", "verre toute hauteur."]} />
                </p>
                <span className="mh-petit mh-note" ref={tenir("matiereNote")} style={{ opacity: 0, marginTop: 18 }}>
                  Enduit à la chaux
                </span>
              </div>

              {/* Devant la baie : trois mots en rangée sur la bande sombre de la dalle. */}
              <div
                className="mh-part mh-gauche mh-haut mh-rangee mh-rt"
                ref={tenir("motTete")}
                style={{ "--x": 0.04, "--y": 0.06, opacity: 0 } as CSSProperties}
              >
                <span className="mh-petit">
                  <b>02</b> / Éléments
                </span>
              </div>
              <div
                className="mh-part mh-mot mh-gauche mh-libre mh-haut mh-rangee mh-r1"
                ref={tenir("motLumiere")}
                style={{ "--x": 0.2, "--y": 0.06, opacity: 0 } as CSSProperties}
              >
                <strong>
                  <Lignes lignes={["Lumière"]} />
                </strong>
                <span className="mh-petit">Baies</span>
              </div>
              <div
                className="mh-part mh-mot mh-gauche mh-libre mh-haut mh-rangee mh-r2"
                ref={tenir("motBois")}
                style={{ "--x": 0.47, "--y": 0.06, opacity: 0 } as CSSProperties}
              >
                <strong>
                  <Lignes lignes={["Bois"]} />
                </strong>
                <span className="mh-petit">Chaleur</span>
              </div>
              <div
                className="mh-part mh-mot mh-gauche mh-libre mh-haut mh-rangee mh-r3"
                ref={tenir("motVolume")}
                style={{ "--x": 0.72, "--y": 0.06, opacity: 0 } as CSSProperties}
              >
                <strong>
                  <Lignes lignes={["Volume"]} />
                </strong>
                <span className="mh-petit">Porte-à-faux</span>
              </div>

              {/* Séjour : une petite étiquette sous le plafond, dans l'axe. */}
              <div
                className="mh-part mh-gauche mh-haut mh-axe"
                ref={tenir("sejour")}
                style={{ "--x": 0.5, "--y": 0.05, opacity: 0 } as CSSProperties}
              >
                <span className="mh-petit">
                  <b>03</b> / Séjour
                </span>
              </div>

              {/* Dehors : sur la pelouse sombre, au bord de l'eau. */}
              <div
                className="mh-part mh-gauche mh-bas"
                ref={tenir("dehors")}
                style={{ "--x": 0.052, "--yb": 0.07, opacity: 0 } as CSSProperties}
              >
                <span className="mh-petit">
                  <b>04</b> / Dehors
                </span>
                <p className="mh-serif mh-grande">
                  <Lignes lignes={["Le jardin", "prolonge la maison."]} />
                </p>
              </div>

              {/* L'image arrêtée : en bas à droite, sur le jardin. */}
              <div className="mh-part mh-droite mh-bas" style={{ "--xr": 0.052, "--yb": 0.1 } as CSSProperties}>
                <div className="mh-fin">
                  <div>
                    <span className="mh-petit" ref={tenir("finLieu")} style={{ opacity: 0 }}>
                      {LIEU_COURT}
                    </span>
                    <p className="mh-serif mh-fin-titre" ref={tenir("finTitre")} style={{ opacity: 0 }}>
                      <Lignes lignes={["Vivre", "la lumière."]} />
                    </p>
                    <p className="mh-fin-texte" ref={tenir("finTexte")} style={{ opacity: 0 }}>
                      Une maison de béton, de bois et de verre.
                    </p>
                  </div>
                  {cta}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="mh-apres">
        <div className="mh-grain" ref={grainApres} aria-hidden />
        <motion.div
          className="mh-suite"
          id={ANCRE_DETAILS}
          tabIndex={-1}
          variants={SEQUENCE}
          initial={calme ? false : "sortie"}
          whileInView="montre"
          viewport={{ once: true, margin: "0px 0px -12% 0px" }}
        >
          <div className="mh-suite-tete">
            <motion.span className="mh-petit" variants={MORCEAU}>
              La maison
            </motion.span>
            <motion.h2 className="mh-suite-phrase" variants={SEQUENCE}>
              {["Deux volumes simples,", "ouverts sur le jardin."].map((l) => (
                <span className="mh-z" key={l}>
                  <motion.span className="mh-zi" variants={LIGNE}>
                    {l}
                  </motion.span>
                </span>
              ))}
            </motion.h2>
            <motion.p className="mh-suite-texte" variants={MORCEAU}>
              Un rez-de-chaussée vitré pour vivre de plain-pied avec la terrasse, et un étage en porte-à-faux pour
              dormir et travailler au calme.
            </motion.p>
          </div>
          <motion.dl className="mh-donnees" variants={SEQUENCE}>
            {DONNEES.map(({ titre, valeur, Icone }) => (
              <motion.div className="mh-donnee" key={titre} variants={MORCEAU}>
                <Icone size={22} strokeWidth={1.3} aria-hidden />
                <dt className="mh-petit">{titre}</dt>
                <dd>{valeur}</dd>
              </motion.div>
            ))}
          </motion.dl>
        </motion.div>

        {calme ? <VuesFixes /> : <Pieces />}
      </div>
    </section>
  );
}
