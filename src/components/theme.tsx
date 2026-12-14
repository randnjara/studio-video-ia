"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

type Theme = "light" | "dark";

// Bascule entre thème clair et sombre (interrupteur soleil / lune) ; le choix est retenu sur cet appareil.
export function ChoixTheme() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  }, []);

  function choisir(suivant: Theme) {
    document.documentElement.dataset.theme = suivant;
    try {
      localStorage.setItem("theme", suivant);
    } catch {}
    setTheme(suivant);
  }

  const sombre = theme !== "light";
  return (
    <div className="flex items-center justify-between rounded-2xl border border-ligne bg-surface-2/40 px-4 py-2.5">
      <span className="text-[15px] font-medium">Thème</span>
      <button
        type="button"
        role="switch"
        aria-checked={sombre}
        aria-label={sombre ? "Passer au thème clair" : "Passer au thème sombre"}
        onClick={() => choisir(sombre ? "light" : "dark")}
        className="relative flex h-9 w-[72px] items-center rounded-full bg-surface-2 p-1"
      >
        <span
          className={`degrade absolute top-1 size-7 rounded-full shadow-md transition-all ${sombre ? "left-[40px]" : "left-1"}`}
          aria-hidden
        />
        <Sun className={`relative z-10 ml-1.5 size-4 ${sombre ? "text-sourdine" : "text-white"}`} aria-hidden />
        <Moon className={`relative z-10 ml-auto mr-1.5 size-4 ${sombre ? "text-white" : "text-sourdine"}`} aria-hidden />
      </button>
    </div>
  );
}
