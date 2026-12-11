import { MaisonHorizonFilm } from "@/components/ui/maison-horizon-film";
import { CoupeMaison } from "@/components/ui/coupe-maison";

export default function App() {
  return (
    <main className="w-full" style={{ fontFamily: '"Albert Sans", ui-sans-serif, system-ui, sans-serif' }}>
      <MaisonHorizonFilm />
      <CoupeMaison />
      <footer id="contact" className="bg-[#11100d] px-[clamp(20px,3.4vw,64px)] py-[clamp(90px,16svh,180px)] text-[#f5efe6]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#f5efe6]/45">Contact</p>
        <h2 className="mt-5 max-w-3xl font-['Instrument_Serif',Georgia,serif] text-[clamp(40px,5vw,84px)] leading-none">
          Visiter Maison Horizon
        </h2>
        <p className="mt-6 max-w-[40ch] text-[16px] leading-relaxed text-[#f5efe6]/60">
          [À remplacer] Coordonnées de l'architecte, formulaire de contact ou lien de prise de rendez-vous.
        </p>
        <p className="mt-16 text-[11px] uppercase tracking-[0.18em] text-[#f5efe6]/35">Prototype Diurn Studio · rendus Blender</p>
      </footer>
    </main>
  );
}
