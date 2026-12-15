/**
 * @file Cena de métricas em gráfico radar (`RadarMetricsScene`) do Estúdio de Vídeos Automatizados Lagos.
 * Constrói um gráfico poligonal SVG com expansão progressiva frame a frame nos 6 eixos de reputação
 * ao lado dos cartões de indicadores vinculados à fonte.
 */
import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import type { BrandKit, ScriptScene, VisualStyle } from '@lagos/shared';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
}

/** Eixos padrão utilizados no gráfico radar quando `visualData.radarAxes` não é informado. */
const DEFAULT_AXES = [
  { label: 'Menções', score: 0.84 },
  { label: 'Alcance', score: 0.78 },
  { label: 'Sentimento +', score: 0.68 },
  { label: 'Imprensa Online', score: 0.88 },
  { label: 'Porta-voz', score: 0.64 },
  { label: 'Controle Alertas', score: 0.74 },
];

/**
 * RNF-01: Gráfico de radar animado em Ciano (#00DCEE), Verde (#00F39A),
 * Magenta (#FF005A) e eixos Cinza (#AFAFAF) com contadores dinâmicos.
 */
export const RadarMetricsScene: React.FC<SceneProps> = ({ scene, visualStyle, brandKit }) => {
  const frame = useCurrentFrame();
  const palette = getStylePalette(visualStyle, brandKit);
  const fade = interpolate(frame, [0, 14], [0, 1], { extrapolateRight: 'clamp' });
  // Expande o polígono do radar de 25% até 100% entre os frames 4 e 28
  const radarScale = interpolate(frame, [4, 28], [0.25, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const cx = 230;
  const cy = 230;
  const maxR = 160;
  const rawMetrics = Array.isArray(scene.visualData?.radarAxes)
    ? (scene.visualData.radarAxes as Array<{ label: string; score: number }>)
    : DEFAULT_AXES;
  const axes = rawMetrics.slice(0, 6);

  // Calcula os vértices do polígono radar aplicando o fator de escala animado por frame
  const buildPolygonPoints = (scaleFactor: number) =>
    axes
      .map((axis, idx) => {
        const angle = (Math.PI * 2 * idx) / axes.length - Math.PI / 2;
        const r = maxR * Math.max(0.15, Math.min(1, axis.score)) * scaleFactor;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const indicators = scene.lockedIndicators.slice(0, 3);

  return (
    <div
      style={{
        flex: 1,
        padding: '145px 90px 140px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 32,
        opacity: fade,
        zIndex: 5,
      }}
    >
      <div>
        <div
          style={{
            color: '#00DCEE',
            fontSize: 19,
            fontWeight: 700,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            marginBottom: 10,
          }}
        >
          RADAR DE MONITORAMENTO · PADRÃO LAGOS UI/MOTION
        </div>
        <h2
          style={{
            color: palette.textPrimary,
            fontSize: 52,
            fontWeight: 800,
            margin: 0,
            fontFamily: `${brandKit.headingFont}, Space Grotesk, Verdana, sans-serif`,
          }}
        >
          {scene.onScreenTitle}
        </h2>
        <p style={{ color: palette.textMuted, fontSize: 24, marginTop: 10, maxWidth: 1080 }}>
          {scene.onScreenSubtitle}
        </p>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 48 }}>
        {/* Radar SVG */}
        <div
          style={{
            backgroundColor: palette.cardBg,
            border: `1px solid ${palette.isLight ? 'rgba(37,35,117,0.14)' : 'rgba(255,255,255,0.16)'}`,
            borderRadius: 24,
            padding: 20,
            flexShrink: 0,
          }}
        >
          <svg width={460} height={460} viewBox="0 0 460 460">
            {[0.25, 0.5, 0.75, 1].map((ring) => (
              <circle
                key={ring}
                cx={cx}
                cy={cy}
                r={maxR * ring}
                fill="none"
                stroke="#AFAFAF"
                strokeOpacity={0.32}
                strokeWidth={1.2}
                strokeDasharray={ring < 1 ? '4 6' : undefined}
              />
            ))}

            {axes.map((axis, idx) => {
              const angle = (Math.PI * 2 * idx) / axes.length - Math.PI / 2;
              const x2 = cx + Math.cos(angle) * maxR;
              const y2 = cy + Math.sin(angle) * maxR;
              const lx = cx + Math.cos(angle) * (maxR + 30);
              const ly = cy + Math.sin(angle) * (maxR + 30);
              return (
                <g key={axis.label}>
                  <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="#AFAFAF" strokeOpacity={0.45} strokeWidth={1.2} />
                  <text
                    x={lx}
                    y={ly}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill={palette.textMuted}
                    fontSize={13}
                    fontWeight={700}
                  >
                    {axis.label}
                  </text>
                </g>
              );
            })}

            <polygon
              points={buildPolygonPoints(radarScale)}
              fill="rgba(0, 220, 238, 0.24)"
              stroke="#00DCEE"
              strokeWidth={3}
            />

            {axes.map((axis, idx) => {
              const angle = (Math.PI * 2 * idx) / axes.length - Math.PI / 2;
              const r = maxR * Math.max(0.15, Math.min(1, axis.score)) * radarScale;
              const px = cx + Math.cos(angle) * r;
              const py = cy + Math.sin(angle) * r;
              const dotColor = idx === axes.length - 1 ? '#FF005A' : '#00F39A';
              return <circle key={axis.label} cx={px} cy={py} r={6} fill={dotColor} stroke="#FFFFFF" strokeWidth={2} />;
            })}
          </svg>
        </div>

        {/* Cards dinâmicos de KPIs */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 18 }}>
          {(indicators.length > 0
            ? indicators
            : [
                {
                  id: 'radar-1',
                  label: 'Índice Composto de Reputação',
                  valueText: '82,4 pts',
                  deltaText: '+6,2 p.p.',
                  sourcePage: 1,
                },
              ]
          ).map((item, idx) => {
            const cardOpacity = interpolate(frame, [idx * 6 + 6, idx * 6 + 18], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            });
            const isNeg = item.deltaText?.trim().startsWith('-');
            const badgeColor = isNeg ? '#FF005A' : '#00F39A';
            return (
              <div
                key={item.id}
                style={{
                  opacity: cardOpacity,
                  backgroundColor: palette.cardBg,
                  border: `1px solid ${palette.isLight ? 'rgba(37,35,117,0.14)' : 'rgba(255,255,255,0.16)'}`,
                  borderRadius: 20,
                  padding: '22px 26px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div style={{ color: palette.textMuted, fontSize: 18, fontWeight: 600 }}>{item.label}</div>
                  <div
                    style={{
                      color: palette.textPrimary,
                      fontSize: 40,
                      fontWeight: 800,
                      marginTop: 6,
                      fontFamily: `${brandKit.headingFont}, Space Grotesk, Verdana, sans-serif`,
                    }}
                  >
                    {item.valueText}
                  </div>
                </div>
                {item.deltaText && (
                  <span
                    style={{
                      backgroundColor: isNeg ? 'rgba(255, 0, 90, 0.16)' : 'rgba(0, 243, 154, 0.16)',
                      color: badgeColor,
                      padding: '8px 16px',
                      borderRadius: 99,
                      fontSize: 18,
                      fontWeight: 700,
                    }}
                  >
                    {item.deltaText}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
