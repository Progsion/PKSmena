const glyphs = {
  palette:
    '<path d="M12 3a9 9 0 1 0 0 18h1.1a2.1 2.1 0 0 0 1.6-3.5 2.2 2.2 0 0 1 1.7-3.6h1.8c1.9 0 3-1.6 3-3.3C21.2 6.4 17.1 3 12 3Z"/><g fill="currentColor" stroke="none"><circle cx="7.5" cy="12.8" r="1.25"/><circle cx="9.3" cy="8.3" r="1.25"/><circle cx="13.8" cy="7.3" r="1.25"/><circle cx="17.5" cy="10" r="1.25"/></g>',
  startup: '<path d="M12 2v10M6.3 5.2a9 9 0 1 0 11.4 0"/>',
  duty: '<rect x="5" y="4.5" width="14" height="17" rx="2.5"/><rect x="9" y="2" width="6" height="5" rx="1.5" fill="none"/><path d="m8.5 14 2.4 2.4L16 11"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 4h1m3 0h1m3 0h.1M8 17.5h1m3 0h1"/>',
  cycle: '<path d="M19.5 10a8 8 0 0 0-13.7-3L3 10m0-5v5h5m-3.5 4a8 8 0 0 0 13.7 3l2.8-3m0 5v-5h-5"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 6 2.5 8H3.5C3.5 15 6 15 6 9ZM10 20a2.4 2.4 0 0 0 4 0M12 2v1"/>',
  beach:
    '<path d="M2 10a10.5 10.5 0 0 1 20 3L2 10Zm6 1c.7-5 3.2-7.7 5-7.3 1.7.3 3.4 4.1 2.9 8.3M12 12l-1.6 8M3 21c4-2 14-1 18 0"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  prev: '<path d="m15 6-6 6 6 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  sun: '<circle cx="12" cy="12" r="4.3"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5m0-14.2-1.5 1.5M6.4 17.6l-1.5 1.5"/>',
  moon: '<path d="M20.7 14.3A9 9 0 0 1 9.7 3.2a9 9 0 1 0 11 11.1Z"/><path d="M17 3v6m-3-3h6"/>',
  rest: '<path d="M3 9h14v5a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V9Zm14 0h1.7a3 3 0 0 1 0 6H17M6 3v2m4-2v2m4-2v2M3 21h15"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  alarm:
    '<circle cx="12" cy="13" r="8"/><path d="m3 6 3-3m12 0 3 3m-9 3v4l2.8 1.5M6 19l-1.5 2m13.5-2 1.5 2"/>',
  bolt: '<path d="M14 2 4.5 13H11l-1 9 9.5-12H13z" fill="currentColor"/>',
  edit: '<path d="m4 15 12-12a2.2 2.2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1 1-6ZM14 5l5 5"/>',
  tune: '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.35"/><circle cx="15" cy="17" r="2.35"/>',
  x: '<path d="m6 6 12 12M6 18 18 6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.3"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3m-10 0 1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13m-9 4v7m4-7v7"/>',
  user: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2"/>',
  people:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2 21v-2c0-7 14-7 14 0v2m0-17a4 4 0 0 1 0 8m2 3a5 5 0 0 1 4 5"/>',
  play: '<path d="m6 4 13 8-13 8Z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  chart: '<path d="M4 20V10m8 10V4m8 16v-7" stroke-width="3"/>',
  volume: '<path d="M3 9h4l5-5v16l-5-5H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
};
function icon(name, size = 18) {
  return `<svg class="icon" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${glyphs[name] || ''}</svg>`;
}
const logo = `<svg width="37" height="37" viewBox="0 0 48 48" fill="none" aria-hidden="true"><rect width="48" height="48" rx="14" fill="var(--brand-fill,#554CE6)"/><path d="M11 20v13a4 4 0 0 0 4 4h18a4 4 0 0 0 4-4V20Z" fill="var(--on-fill,white)"/><path d="M11 17h26v-1a4 4 0 0 0-4-4H15a4 4 0 0 0-4 4Z" fill="var(--on-fill,white)"/><path d="M17 9v5m14-5v5" stroke="var(--on-fill,white)" stroke-width="3.2" stroke-linecap="round"/><path d="m18.7 28 3.6 3.5 7.5-7.5" stroke="var(--brand-fill,#554CE6)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// A layered landscape for the shift card. Coordinates are deterministic.
function scenery(night) {
  const stars = Array.from(
    { length: 26 },
    (_, i) =>
      `<circle cx="${(17 + i * 113) % 330}" cy="${(8 + i * 41) % 115}" r="${i % 4 ? 0.85 : 1.55}" opacity="${0.22 + 0.12 * (i % 6)}"/>`,
  ).join('');
  const trees = (x, count, step, base, scale) =>
    Array.from({ length: count }, (_, i) => {
      const h = (8 + ((i * 29) % 39)) * scale;
      return `<path transform="translate(${x + i * step} ${base - 0.18 * i * step}) scale(${h / 40})" d="M-1 0v-6h-8l5-10h-3l5-10h-2l4-14 4 14H2l5 10H4L9-6H1v6z"/>`;
    }).join('');
  return `<svg class="scenery" viewBox="0 0 340 226" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
 <defs>
 <linearGradient id="sky" x2=".45" y2="1"><stop stop-color="var(--land-0,#343594)"/><stop offset=".54" stop-color="var(--land-sky,${night ? '#6255d2' : '#7967e4'})"/><stop offset="1" stop-color="${night ? 'var(--land-4,#ad96fd)' : '#ffb49a'}"/></linearGradient>
 <radialGradient id="glow"><stop stop-color="#ffdca8" stop-opacity=".48"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
 <linearGradient id="shade"><stop stop-color="var(--land-10,#202174)" stop-opacity=".5"/><stop offset=".8" stop-color="var(--land-11,#28237d)" stop-opacity="0"/></linearGradient>
 </defs>
 <path fill="url(#sky)" d="M0 0h340v226H0z"/>
 <g fill="#fff">${stars}<path d="m221 30 1.3 4.7L227 36l-4.7 1.3L221 42l-1.3-4.7L215 36l4.7-1.3Z"/></g>
 <circle cx="272" cy="70" r="73" fill="url(#glow)"/>
 ${night ? '<path fill="#fff8d8" d="M275 41a30 30 0 1 0 26 44 31 31 0 0 1-26-44Z"/>' : '<circle cx="272" cy="70" r="26" fill="#ffda91"/><circle cx="272" cy="70" r="36" fill="#ffe4c5" opacity=".14"/>'}
 <path class="clouds" d="M181 98h97l-36-3-7-5-21 1-11 5ZM272 86h68V73l-22 6-18-1-8 5Z" fill="#fff" opacity=".22"/>
 <path fill="var(--land-1,#9283ed)" d="m0 154 36-26 20 9 25-12 54 28 59-37 18 8 17-11 18 6 35-20 27 16 31-4v115H0Z"/>
 <path fill="var(--land-2,#7166d8)" d="m0 171 70-26 45 12 60-10 43-16 34 8 50-16 38-25v128H0Z"/>
 <path fill="var(--land-3,#4e4bbc)" d="m0 179 36-22 32 7 28-8 56 10 31-9 52-7 36-20 26 3 43-23v116H0Z"/>
 <path fill="var(--land-4,#aba1ff)" d="M0 165h340v61H0z"/>
 <path fill="var(--land-5,#d5c6ff)" d="M164 167h84l-43 3 22 3-39 3 11 2-67 3 22-4 32-2-10-3 32-2Z"/>
 <path fill="var(--land-6,#413fa6)" d="M0 160q120-8 184 9l-57 7 39 5L0 213Zm340-19-68 14-48 18h116z"/>
 <g fill="var(--land-7,#353492)">${trees(208, 23, 6, 193, 0.8)}<path d="m340 153-59 21-62 7-68 19 189 26z"/></g>
 <path fill="var(--land-8,#292c83)" d="M0 175q60 3 119 29t221 7v15H0Z"/>
 <g fill="var(--land-9,#222573)">${trees(245, 17, 6, 217, 1.35)}${trees(283, 8, 8, 210, 1.9)}${trees(-5, 12, 7, 227, 0.8)}<path d="M0 198q66-2 137 16t203-41v53H0Z"/></g>
 <path fill="url(#shade)" d="M0 0h340v226H0z"/></svg>`;
}
