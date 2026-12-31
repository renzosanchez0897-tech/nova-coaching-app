import type { CSSProperties } from 'react';

// The sidebar uses the turquoise pebbled texture from public/textures (made with scripts/turquoise_glow_texture.py). A dark
// gradient sits over it so the text stays readable.
export const SIDEBAR_TEXTURE: CSSProperties = {
  backgroundColor: '#050b0d',
  backgroundImage: "linear-gradient(180deg, rgba(4, 12, 15, 0.8), rgba(3, 8, 10, 0.92)), url('/textures/turquoise-tile.webp')",
  backgroundSize: 'auto, 512px 512px',
};
