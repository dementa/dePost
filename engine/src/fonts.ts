import { loadFont as anton } from "@remotion/google-fonts/Anton";
import { loadFont as archivoBlack } from "@remotion/google-fonts/ArchivoBlack";
import { loadFont as bebas } from "@remotion/google-fonts/BebasNeue";
import { loadFont as dmSerif } from "@remotion/google-fonts/DMSerifDisplay";
import { loadFont as playfair } from "@remotion/google-fonts/PlayfairDisplay";
import { loadFont as spaceGrotesk } from "@remotion/google-fonts/SpaceGrotesk";
import { loadFont as syne } from "@remotion/google-fonts/Syne";
import { loadFont as unbounded } from "@remotion/google-fonts/Unbounded";
import { loadFont as loadLocalFont } from "@remotion/fonts";
import { staticFile } from "remotion";
import type { ResolvedDesign } from "./design";
import type { Style } from "./schema";

export type FontSpec = {
  fontFamily: string;
  fontWeight: number;
  uppercase: boolean;
  // Average glyph width in em - used to auto-fit lines to the safe area.
  widthFactor: number;
  letterSpacing: string;
};

const latin = { subsets: ["latin"] as ["latin"] };

export const FONTS: Record<Style["font"], FontSpec> = {
  Anton: {
    fontFamily: anton("normal", { weights: ["400"], ...latin }).fontFamily,
    fontWeight: 400, uppercase: true, widthFactor: 0.5, letterSpacing: "0.01em",
  },
  "Bebas Neue": {
    fontFamily: bebas("normal", { weights: ["400"], ...latin }).fontFamily,
    fontWeight: 400, uppercase: true, widthFactor: 0.44, letterSpacing: "0.02em",
  },
  "Archivo Black": {
    fontFamily: archivoBlack("normal", { weights: ["400"], ...latin }).fontFamily,
    fontWeight: 400, uppercase: true, widthFactor: 0.72, letterSpacing: "-0.02em",
  },
  Unbounded: {
    fontFamily: unbounded("normal", { weights: ["800"], ...latin }).fontFamily,
    fontWeight: 800, uppercase: true, widthFactor: 0.82, letterSpacing: "-0.03em",
  },
  Syne: {
    fontFamily: syne("normal", { weights: ["800"], ...latin }).fontFamily,
    fontWeight: 800, uppercase: false, widthFactor: 0.62, letterSpacing: "-0.03em",
  },
  "Space Grotesk": {
    fontFamily: spaceGrotesk("normal", { weights: ["700"], ...latin }).fontFamily,
    fontWeight: 700, uppercase: false, widthFactor: 0.58, letterSpacing: "-0.03em",
  },
  "Playfair Display": {
    fontFamily: playfair("italic", { weights: ["800"], ...latin }).fontFamily,
    fontWeight: 800, uppercase: false, widthFactor: 0.56, letterSpacing: "-0.01em",
  },
  "DM Serif Display": {
    fontFamily: dmSerif("normal", { weights: ["400"], ...latin }).fontFamily,
    fontWeight: 400, uppercase: false, widthFactor: 0.52, letterSpacing: "-0.01em",
  },
};

// Playfair is loaded in italic for a more editorial look.
export const fontStyleFor = (font: Style["font"]) =>
  font === "Playfair Display" ? "italic" : "normal";

// Custom fonts uploaded through the panel live in public/fonts/<file>. Each is loaded once.
const customLoaded = new Map<string, string>();
const customFamily = (file: string) => {
  let family = customLoaded.get(file);
  if (!family) {
    family = `custom-${file.replace(/[^\w]/g, "-")}`;
    customLoaded.set(file, family);
    loadLocalFont({ family, url: staticFile(`fonts/${file}`) }).catch((err) => {
      console.error(`Could not load custom font ${file}`, err);
    });
  }
  return family;
};

// The font actually used: a custom upload wins over the AI-picked Google font,
// and the layout's uppercase / letter-spacing settings are applied on top.
export const resolveFont = (style: Style, design: ResolvedDesign): FontSpec & { fontStyle: string } => {
  const base: FontSpec & { fontStyle: string } = design.customFont
    ? {
        fontFamily: `"${customFamily(design.customFont)}", sans-serif`,
        fontWeight: 400,
        uppercase: false,
        widthFactor: 0.6,
        letterSpacing: "0em",
        fontStyle: "normal",
      }
    : { ...FONTS[style.font], fontStyle: fontStyleFor(style.font) };
  const { uppercase, letterSpacing } = design.layout;
  return {
    ...base,
    uppercase: uppercase === "auto" ? base.uppercase : uppercase === "on",
    letterSpacing: `calc(${base.letterSpacing} + ${letterSpacing}em)`,
  };
};
