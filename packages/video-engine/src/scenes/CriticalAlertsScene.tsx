import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import type { BrandKit, ScriptScene, VisualStyle } from '@lagos/shared';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
}

export const CriticalAlertsScene: React.FC<SceneProps> = ({
  scene,
  visualStyle,
  brandKit,
}) => {
  const frame = useCurrentFrame();
  const palette = getStylePalette(visualStyle, brandKit);
  const fade = interpolate(frame, [0, 14], [0, 1], { extrapolateRight: 'clamp' });

  const alerts = Array.isArray(scene.visualData?.alerts)
    ? (scene.visualData.alerts as string[])
    : [
        'Monitoramento contínuo de pautas regulatórias e crédito consignado.',
        'Atuação preventiva recomendada junto aos porta-vozes setoriais.',
      ];

  return (
    <div
      style={{
        flex: 1,
        padding: '150px 96px 140px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 32,
        opacity: fade,
      }}
    >
      <div>
        <div
          style={{
            color: '#F43F5E',
            fontSize: 20,
            fontWeight: 700,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            marginBottom: 12,
          }}
        >
          ALERTAS CRÍTICOS E DESTAQUES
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

      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        {alerts.slice(0, 3).map((alertText, index) => (
          <div
            key={index}
            style={{
              backgroundColor: palette.cardBg,
              borderLeft: '8px solid #E11D48',
              borderRadius: 18,
              padding: '28px 34px',
              display: 'flex',
              alignItems: 'center',
              gap: 24,
            }}
          >
            <div
              style={{
                minWidth: 52,
                height: 52,
                borderRadius: 12,
                backgroundColor: 'rgba(225, 29, 72, 0.2)',
                color: '#FB7185',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 24,
                fontWeight: 800,
              }}
            >
              0{index + 1}
            </div>
            <div style={{ color: palette.textPrimary, fontSize: 28, lineHeight: 1.35, fontWeight: 500 }}>
              {alertText}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
