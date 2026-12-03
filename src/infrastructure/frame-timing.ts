/** Un cuadro elegido del GIF y cuánto tiempo se muestra en el sticker. */
export interface PickedFrame {
  index: number;
  durationMs: number;
}

/** Los navegadores muestran a 100 ms los cuadros de GIF con 0-10 ms; aquí igual. */
const GIF_MIN_DELAY_MS = 10;
const GIF_DEFAULT_DELAY_MS = 100;

/**
 * Elige qué cuadros del GIF conservar para no pasar de `maxFps` ni de `maxTotalMs`,
 * respetando los tiempos originales: un cuadro saltado alarga el anterior.
 */
export function pickFrames(durationsMs: readonly number[], maxFps: number, maxTotalMs: number): PickedFrame[] {
  const minGap = 1000 / maxFps;
  const starts: { index: number; start: number }[] = [];
  let t = 0;
  let nextSlot = 0;
  for (const [index, raw] of durationsMs.entries()) {
    if (t >= maxTotalMs) break;
    if (t >= nextSlot - 0.5) {
      starts.push({ index, start: t });
      // Avanza sobre una grilla fija (no desde t) para no perder cuadros de más cuando
      // los tiempos del GIF no coinciden con la grilla; nunca menos de medio paso.
      nextSlot = Math.max(nextSlot + minGap, t + minGap / 2);
    }
    t += raw > GIF_MIN_DELAY_MS ? raw : GIF_DEFAULT_DELAY_MS;
  }
  const end = Math.min(t, maxTotalMs);
  return starts.map((f, i) => ({
    index: f.index,
    durationMs: Math.max(1, Math.round((starts[i + 1]?.start ?? end) - f.start)),
  }));
}
