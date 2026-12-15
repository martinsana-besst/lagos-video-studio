/**
 * @file Fundo vetorial institucional `RadarCrossGrid` do Estúdio de Vídeos Automatizados Lagos.
 * Renderiza uma malha SVG de sinais '+' com gradientes radiais em magenta e ciano para compor
 * o plano de fundo tecnológico de todas as cenas.
 */
import React from 'react';

interface RadarCrossGridProps {
  isLightTheme?: boolean;
  accentColor?: string;
  radialGlowColor?: string;
}

/**
 * Malha tecnológica de sinais '+' (opacity 0.15) + brilho radial sutil magenta (#6D1D5C)
 * no canto superior direito, replicando o vídeo institucional Lagos Data Intelligence.
 */
export const RadarCrossGrid: React.FC<RadarCrossGridProps> = ({
  isLightTheme = false,
  accentColor = '#00E5FF',
  radialGlowColor = '#6D1D5C',
}) => {
  const crossStroke = isLightTheme
    ? 'rgba(24, 26, 107, 0.12)'
    : 'rgba(203, 213, 225, 0.15)';

  return (
    <svg
      width="100%"
      height="100%"
      viewBox="0 0 1920 1080"
      preserveAspectRatio="xMidYMid slice"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 1,
      }}
    >
      <defs>
        <pattern id="lagos-plus-grid" width="64" height="64" patternUnits="userSpaceOnUse">
          <path d="M 32 27 L 32 37 M 27 32 L 37 32" stroke={crossStroke} strokeWidth="1.4" />
        </pattern>
        <radialGradient id="lagos-magenta-glow" cx="88%" cy="14%" r="54%">
          <stop offset="0%" stopColor={radialGlowColor} stopOpacity={isLightTheme ? '0.12' : '0.42'} />
          <stop offset="55%" stopColor={radialGlowColor} stopOpacity={isLightTheme ? '0.04' : '0.14'} />
          <stop offset="100%" stopColor={radialGlowColor} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="lagos-cyan-glow" cx="18%" cy="85%" r="48%">
          <stop offset="0%" stopColor={accentColor} stopOpacity={isLightTheme ? '0.06' : '0.12'} />
          <stop offset="100%" stopColor={accentColor} stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="1920" height="1080" fill="url(#lagos-plus-grid)" />
      <rect width="1920" height="1080" fill="url(#lagos-magenta-glow)" />
      <rect width="1920" height="1080" fill="url(#lagos-cyan-glow)" />
    </svg>
  );
};
