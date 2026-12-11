import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { X } from "lucide-react";

/* La coupe interactive de Maison Horizon : la maquette exportée de Blender
   (public/models/maison.glb). Au fil du scroll, la caméra passe de 3/4 à la
   vue de face, un plan de coupe tranche la façade, le toit s'envole et
   l'étage se soulève ; puis un point apparaît sur chaque pièce. La souris
   (ou l'inclinaison du téléphone) déplace légèrement le point de vue. */

type Piece = {
  nom: string;
  niveau: "rdc" | "etage";
  surface: string;
  /** centre de la pièce en mètres (repère Three.js), avant soulèvement de l'étage */
  position: [number, number, number];
  texte: string;
  travaux: string[];
};

/* Contenu d'exemple, à remplacer par celui de l'architecte. */
const PIECES: Piece[] = [
  {
    nom: "Séjour", niveau: "rdc", surface: "48 m²", position: [-3, 1.5, -1],
    texte: "Un grand volume vitré sur toute la façade, ouvert sur la terrasse et le jardin.",
    travaux: ["Ouverture d'un mur porteur avec poutre acier", "Baie coulissante de 6 m à galandage", "Sol en béton ciré chauffant", "Éclairage indirect intégré au plafond"],
  },
  {
    nom: "Cuisine", niveau: "rdc", surface: "22 m²", position: [3.4, 1.5, -1],
    texte: "Une cuisine ouverte organisée autour d'un îlot central en chêne.",
    travaux: ["Îlot sur mesure en chêne massif", "Plan de travail en pierre naturelle", "Ventilation double flux", "Mobilier intégré toute hauteur"],
  },
  {
    nom: "Suite parentale", niveau: "etage", surface: "30 m²", position: [-4, 5, -1],
    texte: "Installée dans le porte-à-faux, la suite domine le jardin.",
    travaux: ["Porte-à-faux de 1,5 m en structure acier", "Isolation en fibre de bois", "Menuiseries aluminium triple vitrage", "Parquet en chêne massif"],
  },
  {
    nom: "Salle de bain", niveau: "etage", surface: "12 m²", position: [0.75, 5, -1.8],
    texte: "Une salle d'eau minérale, baignée de lumière zénithale.",
    travaux: ["Douche à l'italienne", "Baignoire îlot", "Carrelage grand format", "Puits de lumière en toiture"],
  },
  {
    nom: "Bureau", niveau: "etage", surface: "16 m²", position: [4.8, 5, -1.2],
    texte: "Un bureau calme derrière un claustra en bois qui filtre la lumière.",
    travaux: ["Claustra en lames de bois", "Panneaux acoustiques en lin", "Rangements intégrés sur mesure", "Prises et réseau encastrés"],
  },
];

const CHAPITRES = [
  { de: -1, a: 0.3, etiquette: "05 — Le volume", titre: "Deux boîtes,\nun porte-à-faux", texte: "La maquette de la maison, telle qu'elle a été dessinée. L'étage déborde de plus d'un mètre au-dessus du séjour vitré." },
  { de: 0.34, a: 0.62, etiquette: "06 — La coupe", titre: "On tranche\nla façade", texte: "Comme sur un plan d'architecte, la maison est coupée pour montrer l'intérieur. Le toit et l'étage se soulèvent." },
  { de: 0.68, a: 2, etiquette: "07 — Les pièces", titre: "Entrez dans\nchaque pièce", texte: "Touchez un point pour découvrir les travaux réalisés. Bougez la souris pour regarder autour." },
];

const borner = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const phase = (a: number, b: number, s: number) => {
  const t = borner((s - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const melange = (a: number, b: number, t: number) => a + (b - a) * t;

// matériaux concernés par le plan de coupe (mêmes noms que dans Blender)
const COUPABLES = new Set(["enduit", "cloison", "verre", "cadre", "bardage", "beton", "parquet", "lumiere", "douche", "voilage"]);
const SANS_OMBRE = new Set(["verre", "douche", "lumiere", "abatJour", "sol", "herbe", "eau", "voilage"]);

export function CoupeMaison() {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const points = useRef<(HTMLButtonElement | null)[]>([]);
  const chapitres = useRef<(HTMLDivElement | null)[]>([]);
  const [ouverte, setOuverte] = useState<number | null>(null);
  const [etat, setEtat] = useState<"chargement" | "pret" | "erreur">("chargement");
  const ouverteRef = useRef<number | null>(null);
  ouverteRef.current = ouverte;

  useEffect(() => {
    const el = section.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rendu: THREE.WebGLRenderer;
    try {
      rendu = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: "high-performance" });
    } catch {
      setEtat("erreur");
      return;
    }
    rendu.setPixelRatio(Math.min(devicePixelRatio, 2));
    rendu.shadowMap.enabled = true;
    rendu.shadowMap.type = THREE.PCFShadowMap;
    rendu.localClippingEnabled = true;
    rendu.toneMapping = THREE.ACESFilmicToneMapping;
    rendu.toneMappingExposure = 1.05;
    rendu.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#11100d");
    scene.fog = new THREE.Fog("#11100d", 38, 90);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);

    scene.add(new THREE.HemisphereLight("#b9c6d9", "#2a221c", 0.9));
    const soleil = new THREE.DirectionalLight("#ffd2a6", 2.2);
    soleil.position.set(-14, 18, 14);
    soleil.castShadow = true;
    soleil.shadow.mapSize.set(2048, 2048);
    Object.assign(soleil.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 70 });
    soleil.shadow.bias = -0.0004;
    soleil.shadow.normalBias = 0.03;
    scene.add(soleil);

    // le plan de coupe : tout ce qui est devant (z > constante) disparaît
    const planCoupe = new THREE.Plane(new THREE.Vector3(0, 0, -1), 30);

    const terrain = new THREE.Group();
    const rdc = new THREE.Group();
    const etage = new THREE.Group();
    const toit = new THREE.Group();
    scene.add(terrain, rdc, etage, toit);

    const lampe = (x: number, y: number, z: number, groupe: THREE.Group) => {
      const l = new THREE.PointLight("#ffb466", 22, 11, 2);
      l.position.set(x, y, z);
      groupe.add(l);
    };
    lampe(-3, 2.9, -0.8, rdc);
    lampe(3.4, 2.9, -0.8, rdc);
    lampe(-4, 6.4, -0.8, etage);
    lampe(4.5, 6.4, -0.8, etage);

    const draco = new DRACOLoader();
    draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    const chargeur = new GLTFLoader();
    chargeur.setDRACOLoader(draco);
    let detruit = false;
    chargeur.load(
      `${import.meta.env.BASE_URL}models/maison.glb`,
      (gltf) => {
        if (detruit) return;
        const groupes: Record<string, THREE.Group> = { Terrain: terrain, RDC: rdc, Etage: etage, Toit: toit };
        for (const [nom, groupe] of Object.entries(groupes)) {
          const noeud = gltf.scene.getObjectByName(nom);
          if (noeud) groupe.add(noeud);
        }
        scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats as THREE.MeshPhysicalMaterial[]) {
            const nom = m.name;
            mesh.castShadow = !SANS_OMBRE.has(nom);
            mesh.receiveShadow = nom !== "lumiere";
            if (COUPABLES.has(nom)) {
              m.clippingPlanes = [planCoupe];
              m.clipShadows = true;
              m.side = THREE.DoubleSide;
            }
            // le verre de Cycles (transmission) devient une vitre légère, moins coûteuse en temps réel
            if (nom === "verre" || nom === "douche" || nom === "voilage") {
              m.transmission = 0;
              m.transparent = true;
              m.opacity = nom === "voilage" ? 0.75 : 0.16;
            }
            if (m.transparent) m.depthWrite = false;
            if (nom === "lumiere") m.emissiveIntensity = 2.2;
            if (nom === "abatJour") m.emissiveIntensity = 1.6;
          }
        });
        setEtat("pret");
      },
      undefined,
      () => setEtat("erreur"),
    );

    // --- le regard : souris sur ordinateur, inclinaison sur téléphone ---
    const cible = { x: 0, y: 0 };
    const regard = { x: 0, y: 0 };
    const surSouris = (e: PointerEvent) => {
      cible.x = (e.clientX / innerWidth) * 2 - 1;
      cible.y = (e.clientY / innerHeight) * 2 - 1;
    };
    const surInclinaison = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      cible.x = borner(e.gamma / 30, -1, 1);
      cible.y = borner((e.beta - 45) / 30, -1, 1);
    };
    addEventListener("pointermove", surSouris, { passive: true });
    addEventListener("deviceorientation", surInclinaison, { passive: true });

    const redimensionner = () => {
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      rendu.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    redimensionner();
    addEventListener("resize", redimensionner);

    const visee = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    let progression = 0;
    let visible = false;
    let image = 0;
    const observateur = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) {
        cancelAnimationFrame(image);
        image = requestAnimationFrame(boucle);
      }
    }, { rootMargin: "20% 0px" });
    observateur.observe(el);

    function boucle() {
      if (!visible) return;
      image = requestAnimationFrame(boucle);
      const r = el!.getBoundingClientRect();
      const total = Math.max(1, r.height - innerHeight);
      const but = borner(-r.top / total);
      progression += (but - progression) * (reduit ? 1 : 0.1);
      const s = progression;
      regard.x += (cible.x - regard.x) * 0.06;
      regard.y += (cible.y - regard.y) * 0.06;

      // textes des chapitres
      CHAPITRES.forEach((c, i) => {
        const ch = chapitres.current[i];
        if (!ch) return;
        const o = phase(c.de - 0.04, c.de, s) * (1 - phase(c.a, c.a + 0.04, s));
        ch.style.opacity = String(o);
        ch.style.transform = `translateY(${(1 - o) * 20}px)`;
      });

      // la maquette : coupe et soulèvements
      planCoupe.constant = melange(30, 0.55, phase(0.36, 0.52, s));
      const leveeEtage = 1.7 * phase(0.46, 0.62, s);
      const leveeToit = 3.2 * phase(0.4, 0.56, s);
      etage.position.y = leveeEtage;
      toit.position.y = leveeEtage + leveeToit;
      toit.visible = leveeToit < 3.1;

      // la caméra : de 3/4 à la vue de face, puis on s'approche
      const angle = melange(0.42, 0, phase(0.05, 0.32, s));
      let distance = melange(25, 21, phase(0.05, 0.32, s));
      distance = melange(distance, 18.5, phase(0.62, 0.9, s));
      const vertical = camera.aspect < 1;
      if (vertical) distance *= 1.15 / camera.aspect;
      const hauteur = melange(1.8, 3.4, phase(0.05, 0.32, s));
      const decalage = camera.aspect > 1.2 ? -2.6 * phase(0, 0.2, s) : 0;
      visee.set(0.25 + decalage, melange(3.4, 4.1, phase(0.46, 0.62, s)) + (vertical ? 2 : 0), 0);
      const amplitude = reduit ? 0 : melange(1.2, 3.6, phase(0.2, 0.8, s));
      camera.position.set(
        visee.x + Math.sin(angle) * distance + regard.x * amplitude,
        visee.y + hauteur - regard.y * amplitude * 0.6,
        visee.z + Math.cos(angle) * distance,
      );
      camera.lookAt(visee);
      rendu.render(scene, camera);

      // les points : projection des positions 3D sur l'écran
      const apparition = phase(0.66, 0.72, s);
      const w = cv!.clientWidth;
      const h = cv!.clientHeight;
      PIECES.forEach((p, i) => {
        const b = points.current[i];
        if (!b) return;
        tmp.set(...p.position);
        if (p.niveau === "etage") tmp.y += leveeEtage;
        tmp.project(camera);
        const x = (tmp.x * 0.5 + 0.5) * w;
        const y = (-tmp.y * 0.5 + 0.5) * h;
        b.style.transform = `translate(${x - 22}px, ${y - 22}px)`;
        b.style.opacity = String(apparition);
        b.style.pointerEvents = apparition > 0.5 ? "auto" : "none";
        b.tabIndex = apparition > 0.5 ? 0 : -1;
      });
      if (apparition < 0.5 && ouverteRef.current !== null) setOuverte(null);
    }

    return () => {
      detruit = true;
      cancelAnimationFrame(image);
      observateur.disconnect();
      removeEventListener("pointermove", surSouris);
      removeEventListener("deviceorientation", surInclinaison);
      removeEventListener("resize", redimensionner);
      draco.dispose();
      rendu.dispose();
    };
  }, []);

  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOuverte(null);
    };
    addEventListener("keydown", touche);
    return () => removeEventListener("keydown", touche);
  }, []);

  const piece = ouverte !== null ? PIECES[ouverte] : null;

  return (
    <section ref={section} className="relative h-[420svh] bg-[#11100d] text-[#f5efe6]" aria-label="Maison Horizon en coupe">
      <div className="sticky top-0 h-svh overflow-hidden">
        <canvas ref={canvas} className="absolute inset-0 block h-full w-full" aria-hidden />
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "linear-gradient(to right, rgba(17,16,13,0.82), rgba(17,16,13,0.35) 32%, transparent 52%)" }}
          aria-hidden
        />

        {etat !== "pret" && (
          <p className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[11px] uppercase tracking-[0.18em] text-[#f5efe6]/60">
            {etat === "chargement" ? "Chargement de la maquette…" : "La 3D n'a pas pu démarrer sur cet appareil."}
          </p>
        )}

        {CHAPITRES.map((c, i) => (
          <div
            key={c.etiquette}
            ref={(d) => {
              chapitres.current[i] = d;
            }}
            className="pointer-events-none absolute bottom-[clamp(6.5rem,16svh,10rem)] left-[clamp(1.25rem,6vw,5rem)] max-w-lg opacity-0 max-md:bottom-auto max-md:top-[5.5rem]"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#f5efe6]/70">{c.etiquette}</p>
            <h2 className="mt-3 mb-4 whitespace-pre-line font-['Instrument_Serif',Georgia,serif] text-[clamp(2.2rem,4.5vw,3.8rem)] leading-[0.98] tracking-[-0.02em]">
              {c.titre}
            </h2>
            <p className="max-w-md text-[15px] leading-relaxed text-[#f5efe6]/65">{c.texte}</p>
          </div>
        ))}

        <div className="pointer-events-none absolute inset-0 z-10">
          {PIECES.map((p, i) => (
            <button
              key={p.nom}
              type="button"
              ref={(b) => {
                points.current[i] = b;
              }}
              aria-expanded={ouverte === i}
              aria-label={`${p.nom} : voir les travaux réalisés`}
              onClick={() => setOuverte(i)}
              className="group absolute left-0 top-0 flex cursor-pointer items-center gap-2 whitespace-nowrap border-0 bg-transparent p-0 text-[13px] font-medium text-[#f5efe6] opacity-0"
            >
              <span className="relative grid size-11 shrink-0 place-items-center">
                <span className="absolute size-3.5 animate-ping rounded-full border border-[#ffcf8a]" />
                <span
                  className={`size-3.5 rounded-full shadow-[0_0_0_4px_rgba(255,207,138,0.25)] ${
                    ouverte === i ? "bg-white" : "bg-[#ffcf8a]"
                  }`}
                />
              </span>
              <span className="rounded-full border border-white/15 bg-[#11100d]/70 px-3 py-1 backdrop-blur-md">{p.nom}</span>
            </button>
          ))}
        </div>

        {piece && (
          <div
            role="dialog"
            aria-labelledby="fiche-titre"
            className="absolute right-[clamp(1.25rem,4vw,3rem)] top-1/2 z-20 max-h-[calc(100%-8rem)] w-[min(380px,calc(100%-2.5rem))] -translate-y-1/2 overflow-auto rounded-2xl border border-white/15 bg-[#11100d]/90 p-6 shadow-[0_30px_80px_rgba(0,0,0,0.45)] backdrop-blur-xl"
          >
            <button
              type="button"
              onClick={() => setOuverte(null)}
              aria-label="Fermer la fiche"
              autoFocus
              className="absolute right-3 top-3 grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-white/10 text-[#f5efe6]"
            >
              <X size={18} aria-hidden />
            </button>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#f5efe6]/60">
              {piece.niveau === "rdc" ? "Rez-de-chaussée" : "Étage"} · {piece.surface}
            </p>
            <h3 id="fiche-titre" className="mt-2 mb-3 font-['Instrument_Serif',Georgia,serif] text-[2rem] leading-tight">
              {piece.nom}
            </h3>
            <p className="mb-4 text-[15px] leading-relaxed text-[#f5efe6]/70">{piece.texte}</p>
            <ul className="m-0 grid list-none gap-2 p-0">
              {piece.travaux.map((t) => (
                <li key={t} className="relative pl-5 text-[14px] before:absolute before:left-0 before:top-[0.6em] before:size-1.5 before:rounded-full before:bg-[#ffcf8a]">
                  {t}
                </li>
              ))}
            </ul>
            <p className="mt-5 text-[10px] uppercase tracking-[0.16em] text-[#f5efe6]/40">Contenu d'exemple</p>
          </div>
        )}
      </div>
    </section>
  );
}
