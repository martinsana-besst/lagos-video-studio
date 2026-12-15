/**
 * @file Utilitário de temporização e distribuição de cue points das cenas no Estúdio de Vídeos Automatizados Lagos.
 * Converte percentuais da duração útil da narração em números de frame para sincronizar entradas
 * e escalonamentos (stagger) sem invadir o respiro final da cena.
 */

/**
 * Calcula cue points proporcionais à duração real da narração de cada cena
 * (descontando os ~12 frames / 0.4s de respiro final) para manter animações
 * e entradas visuais sincronizadas com a locução.
 */
export function createSceneCueCalculator(sceneDurationInFrames?: number, fps = 30) {
  const totalFrames = Math.max(30, sceneDurationInFrames ?? 180);
  const tailBreathFrames = Math.round(0.4 * fps);
  const narrationFrames = Math.max(24, totalFrames - tailBreathFrames);

  // Converte um progresso normalizado [0..1] da locução para o índice exato de frame
  const cue = (pct: number) =>
    Math.max(0, Math.round(narrationFrames * Math.max(0, Math.min(1, pct))));

  // Distribui os frames iniciais de uma sequência de itens entre startPct e endPct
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
