import React from 'react';

interface RadarCrossGridProps {
  isLightTheme?: boolean;
  accentColor?: string;
}

/**
 * RNF-01: Malha sutil de cruzes (+) e anéis de radar sobre o gradiente institucional #252375.
 */
export const RadarCrossGrid: React.FC<RadarCrossGridProps> = ({
  isLightTheme = false,
  accentColor = '#00DCEE',
}) => {
  const stroke = isLightTheme ? 'rgba(37, 35, 117, 0.09)' : 'rgba(255, 255, 255, 0.1)';
  const ringStroke = isLightTheme ? 'rgba(37, 35, 117, 0.06)' : 'rgba(0, 220, 238, 0.09)';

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
        <pattern id="lagos-cross-grid" width="80" height="80" patternUnits="userSpaceOnUse">
          <path d="M 40 34 L 40 46 M 34 40 L 46 40" stroke={stroke} strokeWidth="1.5" />
        </pattern>
        <radialGradient id="lagos-radar-glow" cx="78%" cy="45%" r="48%">
          <stop offset="0%" stopColor={accentColor} stopOpacity="0.14" />
          <stop offset="100%" stopColor={accentColor} stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="1920" height="1080" fill="url(#lagos-cross-grid)" />
      <rect width="1920" height="1080" fill="url(#lagos-radar-glow)" />

      <circle cx="1500" cy="480" r="240" fill="none" stroke={ringStroke} strokeWidth="1.5" />
      <circle cx="1500" cy="480" r="390" fill="none" stroke={ringStroke} strokeWidth="1.2" strokeDasharray="8 10" />
      <circle cx="1500" cy="480" r="540" fill="none" stroke={ringStroke} strokeWidth="1" />
    </svg>
  );
};
