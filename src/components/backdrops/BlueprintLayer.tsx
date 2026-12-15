// Warstwa tla motywu ladowana leniwie przez ThemeBackdrop (osobny chunk na motyw).

const BlueprintLayer = () => (
  <>
    <div className="bp-grid" />
    {/* Kolo zebate z wymiarami - czysta kreska, bez wypelnien. */}
    <svg className="bp-art bp-art-1" viewBox="0 0 400 300" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
      <circle cx="200" cy="140" r="90" />
      <circle cx="200" cy="140" r="62" strokeDasharray="6 4" />
      <circle cx="200" cy="140" r="18" />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        const x1 = 200 + Math.cos(a) * 90;
        const y1 = 140 + Math.sin(a) * 90;
        const x2 = 200 + Math.cos(a) * 104;
        const y2 = 140 + Math.sin(a) * 104;
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="6" strokeLinecap="square" />;
      })}
      <line x1="80" y1="140" x2="320" y2="140" strokeDasharray="14 4 2 4" />
      <line x1="200" y1="20" x2="200" y2="260" strokeDasharray="14 4 2 4" />
      <line x1="96" y1="270" x2="304" y2="270" />
      <line x1="96" y1="262" x2="96" y2="278" />
      <line x1="304" y1="262" x2="304" y2="278" />
      <path d="M96 270l10-4v8zM304 270l-10-4v8z" fill="currentColor" />
      <text x="200" y="292" fontSize="12" textAnchor="middle">Ø 208</text>
      <rect x="300" y="8" width="96" height="44" />
      <line x1="300" y1="26" x2="396" y2="26" />
      <text x="306" y="21" fontSize="10">PMC / ARK. 01</text>
      <text x="306" y="42" fontSize="10">SKALA 1:1</text>
    </svg>
    <svg className="bp-art bp-art-2" viewBox="0 0 200 200" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
      <rect x="30" y="30" width="140" height="100" />
      <line x1="30" y1="30" x2="170" y2="130" strokeDasharray="4 4" />
      <line x1="170" y1="30" x2="30" y2="130" strokeDasharray="4 4" />
      <circle cx="100" cy="80" r="24" />
      <line x1="30" y1="150" x2="170" y2="150" />
      <path d="M30 150l8-3v6zM170 150l-8-3v6z" fill="currentColor" />
      <text x="100" y="166" fontSize="11" textAnchor="middle">140</text>
      <line x1="185" y1="30" x2="185" y2="130" />
      <text x="192" y="84" fontSize="11">100</text>
    </svg>
  </>
);

export default BlueprintLayer;
