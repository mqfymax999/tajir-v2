import { useEffect } from "react";

import { usePosState } from "@/lib/pos/store";
import { THEME_VARIABLES, themeVariables } from "@/lib/pos/theme";

/** Applies the colours chosen in the store settings to the whole app. Renders nothing. */
export function ThemeColors() {
  const { colors } = usePosState().settings;

  useEffect(() => {
    const style = document.documentElement.style;
    const vars = themeVariables(colors);
    for (const name of THEME_VARIABLES) {
      const value = vars[name];
      if (value) style.setProperty(name, value);
      else style.removeProperty(name);
    }
  }, [colors]);

  return null;
}
