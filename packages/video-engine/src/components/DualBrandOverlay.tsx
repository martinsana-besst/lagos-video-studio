/**
 * @file Camada fixa de co-branding duplo do Estúdio de Vídeos Automatizados Lagos.
 * Renderiza obrigatoriamente a marca Lagos ao lado da identidade visual do cliente no topo e
 * a citação de fonte com assinatura institucional no rodapé de todas as cenas (RF-P08 / RF-A05).
 */
import React from 'react';
import { DEFAULT_LAGOS_BRAND, type BrandKit, type VisualStyle } from '@lagos/shared';
import { getStylePalette } from '../types.js';

interface DualBrandOverlayProps {
  clientName: string;
  productionTitle: string;
  referencePeriod: string;
  sceneIndex: number;
  totalScenes: number;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
  sourceCitation: string;
}

/**
 * RF-P08: Identidade visual do cliente + Lagos obrigatória em toda saída,
 * sem propriedade ou toggle para desativação.
 */
export const DualBrandOverlay: React.FC<DualBrandOverlayProps> = ({
  clientName,
  productionTitle,
  referencePeriod,
  sceneIndex,
  totalScenes,
  visualStyle,
  brandKit,
  sourceCitation,
}) => {
  const palette = getStylePalette(visualStyle, brandKit);
  const clientBadgeText = brandKit.clientLogoText || clientName;

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '44px 72px',
        fontFamily: `${brandKit.bodyFont}, Inter, system-ui, sans-serif`,
      }}
    >
      {/* Barra Superior de Co-branding (Marca Dupla) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          {/* Selo da Marca Lagos */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              color: DEFAULT_LAGOS_BRAND.primaryColor,
              padding: '10px 22px',
              borderRadius: 12,
              fontWeight: 800,
              fontSize: 28,
              letterSpacing: '0.06em',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              boxShadow: '0 8px 24px rgba(0,0,0,0.16)',
            }}
          >
            <span>LAG</span>
            <span
              style={{
                width: 20,
                height: 20,
                borderRadius: '50%',
                border: `4px solid ${DEFAULT_LAGOS_BRAND.accentColor}`,
                display: 'inline-block',
              }}
            />
            <span>S</span>
          </div>

          <div
            style={{
              width: 2,
              height: 30,
              backgroundColor: palette.isLight ? 'rgba(15,23,42,0.2)' : 'rgba(255,255,255,0.28)',
            }}
          />

          {/* Selo da Marca do Cliente */}
          <div
            style={{
              backgroundColor: palette.isLight ? brandKit.primaryColor : 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              padding: '10px 22px',
              borderRadius: 12,
              fontWeight: 700,
              fontSize: 22,
              letterSpacing: '0.05em',
              border: '1px solid rgba(255,255,255,0.2)',
            }}
          >
            {clientBadgeText}
          </div>

          <div
            style={{
              color: palette.textMuted,
              fontSize: 18,
              fontWeight: 600,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              marginLeft: 8,
            }}
          >
            {productionTitle} · {referencePeriod}
          </div>
        </div>

        <div
          style={{
            color: palette.textMuted,
            fontSize: 20,
            fontWeight: 700,
            letterSpacing: '0.08em',
          }}
        >
          {String(sceneIndex + 1).padStart(2, '0')} / {String(totalScenes).padStart(2, '0')}
        </div>
      </div>

      {/* Rodapé fixo de rastreabilidade + Co-branding obrigatório (RF-A05 / RF-P08) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderTop: `1px solid ${palette.isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.14)'}`,
          paddingTop: 16,
          fontSize: 16,
          color: palette.textMuted,
        }}
      >
        <div>
          <strong style={{ color: palette.textPrimary }}>Fonte:</strong> {sourceCitation} - Lagos Data Intelligence
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span>{brandKit.footerText}</span>
          <span style={{ opacity: 0.45 }}>|</span>
          <span style={{ color: palette.accent, fontWeight: 700 }}>
            {DEFAULT_LAGOS_BRAND.brandName} × {clientBadgeText}
          </span>
        </div>
      </div>
    </div>
  );
};
