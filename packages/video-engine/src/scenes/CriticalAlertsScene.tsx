/**
 * @file Cena de alertas críticos, riscos/oportunidades e radar narrativo (`CriticalAlertsScene`) do Estúdio de Vídeos Automatizados Lagos.
 * Suporta dois layouts: modo `NARRATIVE_RADAR` com ativação sequencial de pontos no `LagosRadar`,
 * e modo comparativo de 2 colunas separando Riscos & Alertas (magenta) de Oportunidades (ciano).
 */
import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { BrandKit, ScriptScene, VisualStyle } from '@lagos/shared';
import { LagosRadar, type LagosRadarNode } from '../components/LagosRadar.js';
import { createSceneCueCalculator } from '../components/sceneTiming.js';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
  sceneDurationInFrames?: number;
}

/**
 * Cena 6: Riscos vs. Oportunidades (2 colunas com barras superiores e bullets quadrados)
 * e modo Narrativas/Destaques sincronizado com pontos numerados (01..04) no LagosRadar.
 */
export const CriticalAlertsScene: React.FC<SceneProps> = ({
  scene,
  visualStyle,
  brandKit,
  sceneDurationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const palette = getStylePalette(visualStyle, brandKit);
  const { stagger } = createSceneCueCalculator(sceneDurationInFrames, fps);
  const fade = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' });

  const alerts = Array.isArray(scene.visualData?.alerts)
    ? (scene.visualData.alerts as string[])
    : [
        'Monitoramento contínuo de pautas regulatórias e crédito consignado.',
        'Atuação preventiva recomendada junto aos porta-vozes setoriais.',
      ];

  const opportunities = Array.isArray(scene.visualData?.opportunities)
    ? (scene.visualData.opportunities as string[])
    : [
        'Consolidação de narrativas positivas em inovação financeira e Pix.',
        'Ampliação de espaço editorial para porta-vozes com dados validados.',
      ];

  const narrativeItems = Array.isArray(scene.visualData?.narrativeItems)
    ? (scene.visualData.narrativeItems as string[])
    : null;

  const isNarrativeRadarMode =
    scene.sceneType === 'NARRATIVE_RADAR' || (narrativeItems && narrativeItems.length > 0);

  if (isNarrativeRadarMode) {
    // Mapeia até 4 narrativas para coordenadas polares e frames de ativação no radar
    const items = (narrativeItems && narrativeItems.length > 0 ? narrativeItems : alerts).slice(0, 4);
    const angles = [32, 118, 214, 305];
    const radii = [0.76, 0.58, 0.82, 0.64];
    const nodes: LagosRadarNode[] = items.map((_, idx) => ({
      num: `0${idx + 1}`,
      angleDeg: angles[idx % angles.length],
      radiusPct: radii[idx % radii.length],
      activateAtFrame: stagger(idx, items.length, 0.08, 0.72),
    }));

    return (
      <div
        style={{
          flex: 1,
          padding: '130px 92px 118px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 48,
          opacity: fade,
          position: 'relative',
          zIndex: 5,
        }}
      >
        <div style={{ flex: 1.25, display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div>
            <div
              style={{
                color: palette.magenta,
                fontSize: 20,
                fontWeight: 800,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                marginBottom: 10,
              }}
            >
              NARRATIVAS &amp; DESTAQUES MONITORADOS
            </div>
            <h2
              style={{
                color: palette.textPrimary,
                fontSize: 52,
                fontWeight: 800,
                margin: 0,
                fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
              }}
            >
              {scene.onScreenTitle}
            </h2>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {items.map((text, idx) => {
              const activateAt = stagger(idx, items.length, 0.08, 0.72);
              const itemSpring = spring({
                frame: Math.max(0, frame - activateAt),
                fps,
                config: { damping: 16, stiffness: 110 },
              });
              const active = frame >= activateAt;

              return (
                <div
                  key={idx}
                  style={{
                    opacity: active ? interpolate(itemSpring, [0, 1], [0.2, 1]) : 0.2,
                    transform: `translateX(${active ? interpolate(itemSpring, [0, 1], [-24, 0]) : -24}px)`,
                    backgroundColor: palette.cardBg,
                    borderLeft: `4px solid ${palette.accent}`,
                    borderRadius: 16,
                    padding: '20px 24px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 18,
                  }}
                >
                  <span
                    style={{
                      minWidth: 44,
                      height: 44,
                      borderRadius: 10,
                      backgroundColor: 'rgba(0, 229, 255, 0.16)',
                      color: palette.accent,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 20,
                      fontWeight: 800,
                    }}
                  >
                    0{idx + 1}
                  </span>
                  <span style={{ color: palette.textPrimary, fontSize: 23, lineHeight: 1.35, fontWeight: 500 }}>
                    {text}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ flex: 0.9, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          <LagosRadar
            size={450}
            opacity={0.95}
            accentColor={palette.accent}
            magentaColor={palette.magenta}
            isLightTheme={palette.isLight}
            nodes={nodes}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        flex: 1,
        padding: '130px 92px 118px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 32,
        opacity: fade,
        position: 'relative',
        zIndex: 5,
      }}
    >
      <div>
        <div
          style={{
            color: palette.magenta,
            fontSize: 20,
            fontWeight: 800,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            marginBottom: 10,
          }}
        >
          RADAR ESTRATÉGICO · RISCOS E OPORTUNIDADES
        </div>
        <h2
          style={{
            color: palette.textPrimary,
            fontSize: 54,
            fontWeight: 800,
            margin: 0,
            fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
          }}
        >
          {scene.onScreenTitle}
        </h2>
      </div>

      {/* 2 Colunas: Riscos (Magenta) vs Oportunidades (Ciano) */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 36, maxWidth: 1500 }}>
        {/* Coluna Esquerda: Riscos */}
        <div
          style={{
            backgroundColor: palette.cardBg,
            borderTop: `5px solid ${palette.magenta}`,
            borderRadius: '6px 6px 22px 22px',
            padding: '32px 34px',
            display: 'flex',
            flexDirection: 'column',
            gap: 22,
          }}
        >
          <div style={{ color: palette.magenta, fontSize: 26, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Riscos &amp; Alertas
          </div>
          {alerts.slice(0, 3).map((item, idx) => {
            const cueFrame = stagger(idx, Math.min(3, alerts.length), 0.06, 0.45);
            const itemSpring = spring({
              frame: Math.max(0, frame - cueFrame),
              fps,
              config: { damping: 16, stiffness: 110 },
            });
            return (
              <div
                key={idx}
                style={{
                  opacity: interpolate(itemSpring, [0, 1], [0, 1]),
                  transform: `translateY(${interpolate(itemSpring, [0, 1], [18, 0])}px)`,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 16,
                }}
              >
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 3,
                    backgroundColor: palette.magenta,
                    marginTop: 10,
                    flexShrink: 0,
                  }}
                />
                <span style={{ color: palette.textPrimary, fontSize: 25, lineHeight: 1.4, fontWeight: 500 }}>
                  {item}
                </span>
              </div>
            );
          })}
        </div>

        {/* Coluna Direita: Oportunidades */}
        <div
          style={{
            backgroundColor: palette.cardBg,
            borderTop: `5px solid ${palette.accent}`,
            borderRadius: '6px 6px 22px 22px',
            padding: '32px 34px',
            display: 'flex',
            flexDirection: 'column',
            gap: 22,
          }}
        >
          <div style={{ color: palette.accent, fontSize: 26, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Oportunidades
          </div>
          {opportunities.slice(0, 3).map((item, idx) => {
            const cueFrame = stagger(idx, Math.min(3, opportunities.length), 0.35, 0.78);
            const itemSpring = spring({
              frame: Math.max(0, frame - cueFrame),
              fps,
              config: { damping: 16, stiffness: 110 },
            });
            return (
              <div
                key={idx}
                style={{
                  opacity: interpolate(itemSpring, [0, 1], [0, 1]),
                  transform: `translateY(${interpolate(itemSpring, [0, 1], [18, 0])}px)`,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 16,
                }}
              >
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 3,
                    backgroundColor: palette.accent,
                    marginTop: 10,
                    flexShrink: 0,
                  }}
                />
                <span style={{ color: palette.textPrimary, fontSize: 25, lineHeight: 1.4, fontWeight: 500 }}>
                  {item}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Radar discreto no canto inferior direito */}
      <div style={{ position: 'absolute', right: 56, bottom: 92, pointerEvents: 'none' }}>
        <LagosRadar
          size={200}
          opacity={0.5}
          accentColor={palette.accent}
          magentaColor={palette.magenta}
          isLightTheme={palette.isLight}
        />
      </div>
    </div>
  );
};
