import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import type { BrandKit, ScriptScene, VisualStyle } from '@lagos/shared';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
}

export const ExecutiveSummaryScene: React.FC<SceneProps> = ({
  scene,
  visualStyle,
  brandKit,
}) => {
  const frame = useCurrentFrame();
  const palette = getStylePalette(visualStyle, brandKit);
  const fade = interpolate(frame, [0, 14], [0, 1], { extrapolateRight: 'clamp' });

  const indicators = scene.lockedIndicators.slice(0, 3);

  return (
    <div
      style={{
        flex: 1,
        padding: '150px 96px 140px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 40,
        opacity: fade,
      }}
    >
      <div>
        <div
          style={{
            color: palette.accent,
            fontSize: 20,
            fontWeight: 700,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            marginBottom: 12,
          }}
        >
          SUMÁRIO EXECUTIVO · DADOS TRAVADOS NA FONTE
        </div>
        <h2
          style={{
            color: palette.textPrimary,
            fontSize: 56,
            fontWeight: 800,
            margin: 0,
            fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
          }}
        >
          {scene.onScreenTitle}
        </h2>
        <p style={{ color: palette.textMuted, fontSize: 26, marginTop: 12, maxWidth: 1120 }}>
          {scene.onScreenSubtitle}
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 28 }}>
        {indicators.map((item, idx) => {
          const cardOpacity = interpolate(frame, [idx * 6, idx * 6 + 14], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          });
          return (
            <div
              key={item.id}
              style={{
                opacity: cardOpacity,
                backgroundColor: palette.cardBg,
                border: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.16)'}`,
                borderRadius: 22,
                padding: '34px 32px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                minHeight: 230,
                boxShadow: palette.isLight ? '0 14px 36px rgba(15,23,42,0.06)' : 'none',
              }}
            >
              <div style={{ color: palette.textMuted, fontSize: 20, fontWeight: 600 }}>
                {item.label}
              </div>
              <div
                style={{
                  color: palette.textPrimary,
                  fontSize: 54,
                  fontWeight: 800,
                  margin: '14px 0',
                  fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
                }}
              >
                {item.valueText}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                {item.deltaText ? (
                  <span
                    style={{
                      backgroundColor: 'rgba(0, 210, 211, 0.16)',
                      color: palette.isLight ? brandKit.primaryColor : '#00D2D3',
                      padding: '6px 14px',
                      borderRadius: 99,
                      fontSize: 18,
                      fontWeight: 700,
                    }}
                  >
                    {item.deltaText}
                  </span>
                ) : (
                  <span />
                )}
                <span style={{ color: palette.textMuted, fontSize: 16 }}>
                  {item.sourceCitationLabel ?? `PDF pág. ${String(item.sourcePage).padStart(2, '0')}`}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
