/** One stroke-based icon vocabulary shared by Astro and React. Labels belong to the enclosing action. */
export const iconPaths = {
  book: ['M4 4h6a2 2 0 0 1 2 2v15a3 3 0 0 0-3-2H4z', 'M20 4h-6a2 2 0 0 0-2 2v15a3 3 0 0 1 3-2h5z'],
  dashboard: ['M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
  users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8', 'M22 21v-2a4 4 0 0 0-3-4M16 3a4 4 0 0 1 0 8'],
  targeting: ['M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', 'M12 8v8M8 12h8'],
  swords: ['m3 3 7 2 11 14-2 2L5 10z', 'm21 3-7 2-3 4M3 21l6-6M2 16l6 6M16 2l6 6'],
  settings: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8', 'M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2'],
  chart: ['M3 3v18h18M7 16v-4M12 16V7M17 16v-7'],
  heart: ['M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8'],
  shield: ['m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6z'],
  bolt: ['m13 2-9 12h7l-1 8 10-12h-7z'],
  coins: ['M12 3c5 0 9 2 9 4s-4 4-9 4-9-2-9-4 4-4 9-4', 'M3 7v5c0 2 4 4 9 4s9-2 9-4V7M3 12v5c0 2 4 4 9 4s9-2 9-4v-5'],
  refresh: ['M20 7a9 9 0 1 0 1 8M20 2v6h-6'],
  reset: ['M3 3v6h6M3 9a9 9 0 1 1 0 6'],
  check: ['m5 12 4 4L19 6'],
  download: ['M21 15v5H3v-5M12 3v12m-5-5 5 5 5-5'],
  calendar: ['M3 5h18v16H3zM3 10h18M7 3v4M17 3v4'],
  letters: ['m3 18 5-12 5 12M5 14h6M16 6h5l-5 12h5'],
} as const;
export type IconName = keyof typeof iconPaths;
