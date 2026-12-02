/** Inline 24px stroke icons (currentColor). */
const P: Record<string, string> = {
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M4.5 7.2l2.1 1.2M17.4 15.6l2.1 1.2M4.5 16.8l2.1-1.2M17.4 8.4l2.1-1.2"/>',
  left: '<path d="M14.5 6l-6 6 6 6"/>',
  right: '<path d="M9.5 6l6 6-6 6"/>',
  bolt: '<path d="M13 3L5.5 13.5H11L10 21l8-11h-5.5z"/>',
  drop: '<path d="M12 3.2s6 6.6 6 10.8a6 6 0 0 1-12 0C6 9.800 12 3.200 12 3.200z"/>',
  users: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c0-3.200 2.500-5.500 5.500-5.500s5.500 2.300 5.500 5.500"/><circle cx="17" cy="9.500" r="2.200"/><path d="M16 14c2.800 0 4.800 1.800 4.800 4.500"/>',
  tower: '<path d="M12 3v18M8 21l4-14 4 14M9.500 15h5M7 10a7 7 0 0 1 0-6M17 4a7 7 0 0 1 0 6"/>',
  cross: '<path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  star: '<path d="M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.800-5.200-2.800-5.200 2.800 1-5.800-4.300-4.100 5.900-.8z"/>',
  power: '<path d="M12 3v8"/><path d="M6.500 6.800a8 8 0 1 0 11 0"/>',
  eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/>',
  scale: '<path d="M12 4v16M6 20h12M5 7h14M5 7l-2.500 7h5zM19 7l-2.500 7h5z"/>',
  council: '<circle cx="12" cy="7" r="2.800"/><circle cx="5.500" cy="16.500" r="2.800"/><circle cx="18.500" cy="16.500" r="2.800"/><path d="M10.500 9.500L7 14M13.500 9.500L17 14M8.500 16.500h7"/>',
  rewind: '<path d="M11 7l-6 5 6 5zM19 7l-6 5 6 5z"/>',
  film: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 5v14M16 5v14M4 10h4M16 10h4M4 14h4M16 14h4"/>',
  reset: '<path d="M4.500 12a7.500 7.500 0 1 0 2.300-5.400"/><path d="M4 4.500V9h4.500"/>',
  focus: '<circle cx="12" cy="12" r="3"/><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/>',
};
export function icon(name: keyof typeof P | string, size = 16): string {
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ?? ''}</svg>`;
}
