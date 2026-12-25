import { useState } from "react";
import { useTheme } from "../../theme/theme.js";
import dayAvif from "./scene/day-1672.avif";
import dayAvifLarge from "./scene/day-2880.avif";
import dayWebp from "./scene/day-1672.webp";
import dayWebpLarge from "./scene/day-2880.webp";
import nightAvif from "./scene/night-1672.avif";
import nightAvifLarge from "./scene/night-2880.avif";
import nightWebp from "./scene/night-1672.webp";
import nightWebpLarge from "./scene/night-2880.webp";

const pictures = {
  light: { avif: `${dayAvif} 1672w, ${dayAvifLarge} 2880w`, webp: `${dayWebp} 1672w, ${dayWebpLarge} 2880w`, src: dayWebp },
  dark: { avif: `${nightAvif} 1672w, ${nightAvifLarge} 2880w`, webp: `${nightWebp} 1672w, ${nightWebpLarge} 2880w`, src: nightWebp },
};
// How wide signIn.css draws the picture: it covers a wide screen and overflows a standing one.
const sizes = "(min-width: 640px) and (min-aspect-ratio: 6/5) max(100vw, 178vh), 167vw";

/** The mark as a place: a home with the light on, by day in the light theme and by night in the dark one. */
export function SignInScene() {
  const { theme } = useTheme();
  const picture = pictures[theme];
  const [loaded, setLoaded] = useState("");

  return (
    <div className="cf-signin__scene" aria-hidden="true">
      <div className="cf-signin__frame">
        <picture key={theme}>
          <source type="image/avif" srcSet={picture.avif} sizes={sizes} />
          <source type="image/webp" srcSet={picture.webp} sizes={sizes} />
          <img
            className={loaded === theme ? "is-loaded" : undefined}
            src={picture.src}
            width="1672"
            height="941"
            alt=""
            draggable="false"
            onLoad={() => setLoaded(theme)}
          />
        </picture>
        <span className="cf-signin__glow" />
      </div>
    </div>
  );
}
