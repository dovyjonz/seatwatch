import regular from '../../../frontend/node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2';
import semibold from '../../../frontend/node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2';

function fontFace(weight: number, font: ArrayBuffer): string {
  return `@font-face { font-family: "IBM Plex Sans"; font-weight: ${weight}; font-display: block; src: url(data:font/woff2;base64,${new Uint8Array(font).toBase64()}) format("woff2"); }`;
}

// Production installs only the frontend's dependencies, so the fonts come from there.
// Browser Run renders the card from a string, so its fonts travel inside the document.
export const FONT_FACES = `${fontFace(400, regular)}\n${fontFace(600, semibold)}`;
