"use client";
import { useEffect, useState } from "react";
import { usePrices } from "@/lib/prices/store";

/** The time the app runs on, refreshed every second: wall time, or the tape's time while a replay plays. 0 before mount. */
export function useNow(): number {
  const prices = usePrices();
  const [wall, setWall] = useState(0);
  useEffect(() => {
    setWall(Date.now());
    const t = setInterval(() => setWall(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return prices.mode === "replay" ? prices.at : wall;
}
