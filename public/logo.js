// The RELAY mark: two running-track shapes drawn as three parallel lines. Shared by the app and the server.
(function (root) {
  const PILL = 'M85,35 H135 A35,35 0 0 1 135,105 H85 A35,35 0 0 1 85,35 Z';
  const DROP = 'M62,92 V178 A34,34 0 0 0 130,178 V150 C130,120 112,106 88,104 H62 Z';
  const bands = (d, fg, bg) => [42, 35, 28, 21, 14, 7].map((w, i) =>
    `<path d="${d}" style="fill:none;stroke:${i % 2 ? bg : fg}" stroke-width="${w}" stroke-linejoin="round"/>`).join('') +
    `<path d="${d}" style="fill:${fg}"/>`;
  function relayMark(size = 40, fg = '#fff', bg = '#14161a', cls = '') {
    return `<svg class="${cls}" width="${size}" height="${Math.round(size * 1.25)}" viewBox="18 4 186 236" aria-hidden="true"><g class="mk-d">${bands(DROP, fg, bg)}</g><g class="mk-p">${bands(PILL, fg, bg)}</g></svg>`;
  }
  // The lanyard and metal clip above a badge.
  const badgeClip = () => '<svg class="clip" viewBox="0 0 120 64" aria-hidden="true"><defs><linearGradient id="clipg" x1="0" x2="1"><stop offset="0" stop-color="#d9dce1"/><stop offset=".5" stop-color="#9da2aa"/><stop offset="1" stop-color="#c4c8ce"/></linearGradient></defs>' +
    '<rect x="46" y="0" width="28" height="22" fill="#2b2e34"/><rect x="41" y="14" width="38" height="44" rx="9" fill="url(#clipg)" stroke="#7b8088"/><rect x="51" y="40" width="18" height="9" rx="4.5" fill="#5b6068"/><rect x="47" y="20" width="26" height="4" rx="2" fill="#fff" opacity=".5"/></svg>';
  root.relayMark = relayMark; root.badgeClip = badgeClip;
  if (typeof module !== 'undefined') module.exports = { relayMark, badgeClip };
})(typeof window !== 'undefined' ? window : globalThis);
