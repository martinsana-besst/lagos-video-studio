/**
 * Serviço de comparação (diff) entre versões de roteiro da plataforma Lagos.
 * Identifica cenas adicionadas, removidas, modificadas ou inalteradas e calcula
 * a variação total de duração entre duas versões consecutivas ou arbitrárias.
 */
import type { ScriptScene } from '@lagos/shared';

/**
 * Detalhamento das diferenças encontradas em uma cena específica entre duas versões.
 */
export interface SceneDiffItem {
  sceneNumber: number;
  status: 'UNCHANGED' | 'MODIFIED' | 'ADDED' | 'REMOVED';
  titleBefore: string | null;
  titleAfter: string | null;
  narrationChanged: boolean;
  narrationBefore: string | null;
  narrationAfter: string | null;
  onScreenTitleChanged: boolean;
  onScreenTitleBefore: string | null;
  onScreenTitleAfter: string | null;
  durationDeltaSec: number;
}

/**
 * Resultado agregado da comparação entre duas versões de roteiro.
 */
export interface VersionComparisonResult {
  fromVersionNumber: number;
  toVersionNumber: number;
  totalDurationDeltaSec: number;
  changedScenesCount: number;
  scenes: SceneDiffItem[];
}

/**
 * RF-V06: Compara duas versões de roteiro/vídeo cena a cena.
 */
export function compareScriptVersions(params: {
  fromVersionNumber: number;
  toVersionNumber: number;
  fromScenes: ScriptScene[];
  toScenes: ScriptScene[];
}): VersionComparisonResult {
  const fromMap = new Map(params.fromScenes.map((s) => [s.sceneNumber, s]));
  const toMap = new Map(params.toScenes.map((s) => [s.sceneNumber, s]));
  const allNumbers = Array.from(new Set([...fromMap.keys(), ...toMap.keys()])).sort((a, b) => a - b);

  const scenes: SceneDiffItem[] = [];
  let changedScenesCount = 0;

  for (const num of allNumbers) {
    const before = fromMap.get(num);
    const after = toMap.get(num);

    if (!before && after) {
      changedScenesCount += 1;
      scenes.push({
        sceneNumber: num,
        status: 'ADDED',
        titleBefore: null,
        titleAfter: after.title,
        narrationChanged: true,
        narrationBefore: null,
        narrationAfter: after.narrationText,
        onScreenTitleChanged: true,
        onScreenTitleBefore: null,
        onScreenTitleAfter: after.onScreenTitle,
        durationDeltaSec: after.durationSec,
      });
      continue;
    }

    if (before && !after) {
      changedScenesCount += 1;
      scenes.push({
        sceneNumber: num,
        status: 'REMOVED',
        titleBefore: before.title,
        titleAfter: null,
        narrationChanged: true,
        narrationBefore: before.narrationText,
        narrationAfter: null,
        onScreenTitleChanged: true,
        onScreenTitleBefore: before.onScreenTitle,
        onScreenTitleAfter: null,
        durationDeltaSec: -before.durationSec,
      });
      continue;
    }

    if (before && after) {
      const narrationChanged = before.narrationText !== after.narrationText;
      const onScreenTitleChanged = before.onScreenTitle !== after.onScreenTitle;
      const durationDeltaSec = after.durationSec - before.durationSec;
      const modified =
        narrationChanged ||
        onScreenTitleChanged ||
        before.title !== after.title ||
        durationDeltaSec !== 0;

      if (modified) changedScenesCount += 1;

      scenes.push({
        sceneNumber: num,
        status: modified ? 'MODIFIED' : 'UNCHANGED',
        titleBefore: before.title,
        titleAfter: after.title,
        narrationChanged,
        narrationBefore: before.narrationText,
        narrationAfter: after.narrationText,
        onScreenTitleChanged,
        onScreenTitleBefore: before.onScreenTitle,
        onScreenTitleAfter: after.onScreenTitle,
        durationDeltaSec,
      });
    }
  }

  const fromTotal = params.fromScenes.reduce((acc, s) => acc + s.durationSec, 0);
  const toTotal = params.toScenes.reduce((acc, s) => acc + s.durationSec, 0);

  return {
    fromVersionNumber: params.fromVersionNumber,
    toVersionNumber: params.toVersionNumber,
    totalDurationDeltaSec: toTotal - fromTotal,
    changedScenesCount,
    scenes,
  };
}
