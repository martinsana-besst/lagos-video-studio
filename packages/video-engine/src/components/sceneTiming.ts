/**
 * Calcula cue points proporcionais à duração real da narração de cada cena
 * (descontando os ~12 frames / 0.4s de respiro final) para manter animações
 * e entradas visuais sincronizadas com a locução.
 */
export function createSceneCueCalculator(sceneDurationInFrames?: number, fps = 30) {
  const totalFrames = Math.max(30, sceneDurationInFrames ?? 180);
  const tailBreathFrames = Math.round(0.4 * fps);
  const narrationFrames = Math.max(24, totalFrames - tailBreathFrames);

  const cue = (pct: number) =>
    Math.max(0, Math.round(narrationFrames * Math.max(0, Math.min(1, pct))));

  const stagger = (index: number, count: number, startPct = 0.05, endPct = 0.72) => {
    const startFrame = cue(startPct);
    const endFrame = cue(endPct);
    if (count <= 1) return startFrame;
    const span = Math.max(count, endFrame - startFrame);
    return startFrame + Math.round((index / count) * span);
  };

  return {
    totalFrames,
    narrationFrames,
    cue,
    stagger,
  };
}
