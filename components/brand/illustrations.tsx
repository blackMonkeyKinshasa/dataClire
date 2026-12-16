/**
 * Illustrations maison (SVG en ligne, sans dépendance ni image à charger).
 * Décoratives : `aria-hidden`, le texte de la page porte le sens.
 * Couleurs : teintes de la marque (cyan / indigo) avec variantes claire et sombre ; elles
 * suivent le thème le plus proche (un panneau `.light` dans une page sombre, par exemple).
 * Animations : classes `.ill-*` et `.empty-*` de globals.css, immobiles si mouvement réduit.
 */

type IllustrationProps = { className?: string };

const POINTS: [number, number][] = [
  [128, 150],
  [190, 112],
  [250, 168],
  [300, 132],
  [214, 214],
];

/** Connexion : un carnet d'enquête, un graphique et des points de collecte sur une carte. */
export function ResearchIllustration({ className }: IllustrationProps) {
  return (
    <svg viewBox="0 0 400 300" className={className} aria-hidden="true" focusable="false" fill="none">
      {/* Carte en arrière-plan : quadrillage et contour simplifié */}
      <g className="text-slate-300 dark:text-slate-700" stroke="currentColor" strokeWidth="1">
        {[40, 80, 120, 160, 200, 240].map((y) => (
          <path key={`h${y}`} d={`M20 ${y} H380`} strokeDasharray="2 6" />
        ))}
        {[60, 120, 180, 240, 300, 360].map((x) => (
          <path key={`v${x}`} d={`M${x} 20 V280`} strokeDasharray="2 6" />
        ))}
      </g>
      <path
        d="M70 210c18-40 10-70 40-92s58-6 72-34 52-30 78-12 18 52 46 64 40 46 22 70-64 18-94 22-58 26-90 10-80-6-74-28z"
        className="fill-cyan-500/10 stroke-slate-300 dark:fill-slate-800/70 dark:stroke-slate-600"
        strokeWidth="1.5"
      />
      {/* Trajet de collecte, qui avance */}
      <path
        d="M128 150 L190 112 L250 168 L300 132 M250 168 L214 214"
        className="ill-dash stroke-cyan-600/60 dark:stroke-cyan-400/60"
        strokeWidth="1.5"
        strokeDasharray="4 4"
      />
      {/* Points de collecte : une onde part de chacun, à tour de rôle */}
      {POINTS.map(([x, y], index) => (
        <g key={index} transform={`translate(${x} ${y})`}>
          <circle r="11" className="ill-pulse fill-cyan-500/30 dark:fill-cyan-400/25" style={{ animationDelay: `${index * 0.55}s` }} />
          <circle r="4.5" className="fill-cyan-600 dark:fill-cyan-400" />
        </g>
      ))}

      {/* Carnet d'enquête */}
      <g transform="translate(36 44) rotate(-6)">
        <g className="ill-float">
          <rect width="112" height="140" rx="10" className="fill-white stroke-slate-300 dark:fill-slate-100 dark:stroke-transparent" strokeWidth="1.5" />
          <path d="M10 0h92a10 10 0 0 1 10 10v16H0V10A10 10 0 0 1 10 0z" className="fill-indigo-500" />
          {[44, 66, 88, 110].map((y, index) => (
            <g key={y}>
              <rect x="14" y={y - 7} width="12" height="12" rx="3" className={index < 3 ? "fill-cyan-500" : "fill-slate-300"} />
              {index < 3 ? <path d={`M17 ${y - 1} l3 3 l5 -6`} stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /> : null}
              <rect x="34" y={y - 4} width={index % 2 ? 48 : 62} height="6" rx="3" className="fill-slate-300" />
            </g>
          ))}
        </g>
      </g>

      {/* Carte graphique : les barres respirent en décalé */}
      <g transform="translate(236 176)">
        <g className="ill-float ill-float-late">
          <rect width="136" height="96" rx="12" className="fill-white stroke-slate-300 dark:fill-slate-100 dark:stroke-transparent" strokeWidth="1.5" />
          <rect x="14" y="14" width="54" height="6" rx="3" className="fill-slate-300" />
          {[
            [18, 38],
            [40, 52],
            [62, 30],
            [84, 60],
            [106, 44],
          ].map(([x, h], index) => (
            <rect
              key={x}
              x={x}
              y={84 - h}
              width="14"
              height={h}
              rx="3"
              className={`ill-bar ${index === 3 ? "fill-indigo-500" : "fill-cyan-500"}`}
              style={{ animationDelay: `${index * -0.6}s` }}
            />
          ))}
          <path d="M14 84 H122" className="stroke-slate-400" strokeWidth="1.5" />
        </g>
      </g>
    </svg>
  );
}

/** Profil : une fiche chercheur et un repère de localisation qui se pose sur un globe. */
export function ProfileIllustration({ className }: IllustrationProps) {
  return (
    <svg viewBox="0 0 400 300" className={className} aria-hidden="true" focusable="false" fill="none">
      {/* Globe */}
      <g transform="translate(250 150)">
        <circle r="104" className="fill-cyan-500/10 stroke-cyan-600/40 dark:stroke-cyan-500/40" strokeWidth="1.5" />
        <ellipse rx="104" ry="38" className="stroke-cyan-600/30 dark:stroke-cyan-500/30" strokeWidth="1.5" />
        <ellipse rx="44" ry="104" className="stroke-cyan-600/30 dark:stroke-cyan-500/30" strokeWidth="1.5" />
        <path d="M-104 0 H104 M0 -104 V104" className="stroke-cyan-600/30 dark:stroke-cyan-500/30" strokeWidth="1.5" />
        <path
          d="M-30 -62c16-8 34-4 40 8s-6 22 4 34 26 10 24 30-22 36-36 30-8-28-22-38-30-6-28-26 4-30 18-38z"
          className="fill-cyan-500/25 stroke-cyan-600/60 dark:stroke-cyan-500/60"
          strokeWidth="1.5"
        />
        {/* Repère : il rebondit, une onde marque l'endroit */}
        <g transform="translate(8 -18)">
          <ellipse cy="34" rx="14" ry="5" className="ill-ring fill-indigo-500/30" />
          <g className="ill-pin">
            <path d="M0 34c-16-20-26-34-26-48a26 26 0 0 1 52 0c0 14-10 28-26 48z" className="fill-indigo-500" />
            <circle cy="-14" r="9" className="fill-white" />
          </g>
        </g>
      </g>

      {/* Fiche chercheur */}
      <g transform="translate(28 70)">
        <g className="ill-float">
          <rect width="170" height="160" rx="14" className="fill-white stroke-slate-300 dark:fill-slate-100 dark:stroke-transparent" strokeWidth="1.5" />
          <circle cx="42" cy="44" r="22" className="fill-indigo-100" />
          <circle cx="42" cy="38" r="9" className="fill-indigo-500" />
          <path d="M26 58a16 12 0 0 1 32 0" className="fill-indigo-500" />
          <rect x="76" y="32" width="74" height="8" rx="4" className="fill-slate-700" />
          <rect x="76" y="48" width="52" height="6" rx="3" className="fill-slate-300" />
          {[88, 112, 136].map((y, index) => (
            <g key={y}>
              <rect x="20" y={y - 10} width="130" height="18" rx="6" className="fill-slate-100 stroke-slate-200 dark:fill-slate-200" strokeWidth="1" />
              <rect x="28" y={y - 3} width={[64, 88, 46][index]} height="5" rx="2.5" className={index === 2 ? "fill-cyan-500" : "fill-slate-400"} />
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}

/** État vide : un dossier ouvert d'où s'échappent des points de données. */
export function EmptyIllustration({ className }: IllustrationProps) {
  return (
    <svg viewBox="0 0 160 120" className={className} aria-hidden="true" focusable="false" fill="none">
      <ellipse cx="80" cy="106" rx="46" ry="6" className="empty-shadow fill-slate-400/20" />
      <g className="empty-float">
        <path d="M34 44h30l8 8h54a6 6 0 0 1 6 6v38a6 6 0 0 1-6 6H34a6 6 0 0 1-6-6V50a6 6 0 0 1 6-6z" className="fill-cyan-500/15 stroke-cyan-600 dark:stroke-cyan-400" strokeWidth="2" strokeLinejoin="round" />
        <path d="M28 64h104" className="stroke-cyan-600/40 dark:stroke-cyan-400/40" strokeWidth="2" />
        <rect x="58" y="74" width="44" height="5" rx="2.5" className="fill-slate-400/40" />
        <rect x="66" y="84" width="28" height="5" rx="2.5" className="fill-slate-400/30" />
      </g>
      <circle cx="60" cy="30" r="4" className="empty-dot fill-indigo-500" style={{ animationDelay: "0s" }} />
      <circle cx="80" cy="20" r="3" className="empty-dot fill-cyan-500" style={{ animationDelay: "0.6s" }} />
      <circle cx="100" cy="30" r="4" className="empty-dot fill-indigo-400" style={{ animationDelay: "1.2s" }} />
    </svg>
  );
}

/**
 * Publications vides : une étagère de documents vierges qu'une loupe parcourt sans rien
 * trouver ; un point d'interrogation flotte au-dessus.
 */
export function ShelfIllustration({ className }: IllustrationProps) {
  return (
    <svg viewBox="0 0 200 140" className={className} aria-hidden="true" focusable="false" fill="none">
      <ellipse cx="100" cy="128" rx="70" ry="6" className="empty-shadow fill-slate-400/20" />
      {/* Étagère */}
      <path d="M30 112h140" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="3" strokeLinecap="round" />
      {/* Trois documents vierges, en pointillés : rien n'est encore publié */}
      {[
        [44, 0],
        [86, 1],
        [128, 2],
      ].map(([x, index]) => (
        <g key={x} className="empty-float" style={{ animationDelay: `${index * -1.2}s` }}>
          <rect
            x={x}
            y="52"
            width="30"
            height="58"
            rx="4"
            className="fill-cyan-500/5 stroke-cyan-600/70 dark:stroke-cyan-400/70"
            strokeWidth="1.8"
            strokeDasharray="5 4"
          />
          <path d={`M${x + 7} 66h16 M${x + 7} 74h10`} className="stroke-slate-400/40" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      ))}
      {/* Loupe qui balaie l'étagère */}
      <g className="ill-sweep" style={{ transformOrigin: "100px 70px" }}>
        <circle cx="100" cy="70" r="20" className="fill-white/40 stroke-indigo-500 dark:fill-slate-900/40" strokeWidth="4" />
        <path d="M114 84l16 16" className="stroke-indigo-500" strokeWidth="6" strokeLinecap="round" />
        <path d="M91 63a10 10 0 0 1 9-4" className="stroke-white/80" strokeWidth="2.5" strokeLinecap="round" />
      </g>
      {/* Point d'interrogation */}
      <g className="empty-dot" style={{ animationDuration: "4s" }}>
        <path d="M150 24a8 8 0 1 1 10 8c-2 1-2 3-2 5" className="stroke-cyan-600 dark:stroke-cyan-400" strokeWidth="3" strokeLinecap="round" />
        <circle cx="158" cy="44" r="2" className="fill-cyan-600 dark:fill-cyan-400" />
      </g>
    </svg>
  );
}
