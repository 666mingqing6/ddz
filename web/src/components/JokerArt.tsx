/** Three round jade finials for the small joker, five pointed rays for the big one. */
export function JokerArt({ big }: { big: boolean }) {
  return <svg viewBox="0 0 96 68" aria-hidden="true" focusable="false" strokeLinejoin="round">
    {big ? <>
      <path fill="var(--cinnabar-deep)" d="M18 42 23 8 42 31H54L73 8 78 42Z" />
      <path fill="var(--gold-2)" d="M22 39 24 17 36 32ZM74 39 72 17 60 32Z" />
      <path fill="var(--cinnabar)" stroke="var(--cinnabar-deep)" strokeWidth="3"
        d="M6 21 32 33 48 7 64 33 90 21 78 55H18Z" />
      <path fill="var(--cinnabar-deep)" d="M6 21 33 49 18 55ZM90 21 63 49 78 55ZM48 8V48L64 33Z" />
      <path fill="none" stroke="var(--gold-2)" strokeWidth="4" d="M9 25 33 37 48 13 63 37 87 25" />
      <path fill="var(--gold-2)" stroke="var(--gold-deep)" strokeWidth="2"
        d="M48 2 55 9 48 17 41 9ZM2 15 12 19 8 29 2 24ZM94 15 84 19 88 29 94 24Z" />
      <path fill="var(--gold-highlight)" d="M48 3V13L43 9Z" />
    </> : <>
      <path fill="var(--felt-2)" stroke="var(--ink)" strokeWidth="4"
        d="M8 19Q31 45 48 9 65 45 88 19L77 55H19Z" />
      <path fill="var(--ink)" d="M8 19Q23 43 48 47 73 43 88 19L77 55H19Z" />
      <path fill="none" stroke="var(--gold-2)" strokeWidth="4" d="M10 25Q31 49 48 16 65 49 86 25" />
      <g fill="var(--jade)" stroke="var(--ink)" strokeWidth="3">
        <circle cx="8" cy="19" r="6" />
        <circle cx="48" cy="10" r="8" />
        <circle cx="88" cy="19" r="6" />
      </g>
      <path fill="var(--gold-highlight)" d="M4 19Q5 14 10 16L6 20ZM42 10Q43 3 50 5L45 11ZM84 19Q85 14 90 16L86 20Z" />
    </>}

    <path fill="var(--gold-3)" stroke="currentColor" strokeWidth="3" d="M16 46Q48 38 80 46L76 63Q48 58 20 63Z" />
    <path fill="var(--gold-1)" d="M17 47Q48 39 79 47L78 52Q48 44 18 52Z" />
    <path fill="currentColor" d="M23 52 32 51 35 55 24 56ZM73 52 64 51 61 55 72 56Z" />
    {big ? <>
      <path fill="var(--gold-2)" stroke="var(--cinnabar-deep)" strokeWidth="2" d="M48 26 64 46 48 66 32 46Z" />
      <path fill="var(--cinnabar-deep)" d="M48 32 59 46 48 60 37 46Z" />
      <path fill="var(--cinnabar)" d="M48 32V60L37 46Z" />
      <path fill="var(--gold-highlight)" d="M48 32V44L37 46Z" />
    </> : <>
      <circle cx="48" cy="47" r="16" fill="var(--gold-2)" stroke="var(--ink)" strokeWidth="2" />
      <circle cx="48" cy="47" r="11" fill="var(--jade)" stroke="var(--felt-3)" strokeWidth="3" />
      <path fill="var(--felt-2)" d="M39 49Q54 54 57 44A9.5 9.5 0 0 1 39 49Z" />
      <ellipse cx="45" cy="43" rx="4" ry="3" fill="var(--gold-highlight)" />
    </>}
  </svg>;
}
