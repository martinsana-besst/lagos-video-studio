/**
 * @file Componente visual assinatura `LagosRadar` do Estúdio de Vídeos Automatizados Lagos.
 * Desenha em SVG um radar tecnológico animado frame a frame via `useCurrentFrame()`, com
 * varredura rotativa contínua, ponto central pulsante e nós numerados sincronizados por cue points.
 */
import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

/** Descritor de um ponto numerado posicionado no radar e ativado em determinado frame. */
export interface LagosRadarNode {
  num: string;
  label?: string;
  angleDeg: number;
  radiusPct: number;
  activateAtFrame: number;
}

interface LagosRadarProps {
  size?: number;
  opacity?: number;
  accentColor?: string;
  magentaColor?: string;
  isLightTheme?: boolean;
  nodes?: LagosRadarNode[];
}

/**
 * Elemento assinatura Lagos Data Intelligence:
 * Radar SVG animado via useCurrentFrame() com círculos concêntricos finos,
 * eixos cruzados, ponto central em magenta (#FF1E56), feixe rotativo contínuo em ciano (#00E5FF)
 * e pontos numerados opcionais (01..04) sincronizados com a narração.
 */
export const LagosRadar: React.FC<LagosRadarProps> = ({
  size = 480,
  opacity = 1,
  accentColor = '#00E5FF',
  magentaColor = '#FF1E56',
  isLightTheme = false,
  nodes = [],
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cx = 250;
  const cy = 250;
  const maxR = 200;

  // Varredura contínua a 72 graus/segundo (1 volta a cada 5s)
  const sweepDeg = ((frame / fps) * 72) % 360;
  const pulse = 1 + 0.16 * Math.sin((frame / fps) * Math.PI * 2.5);

  const ringStroke = isLightTheme ? 'rgba(24, 26, 107, 0.2)' : 'rgba(255, 255, 255, 0.16)';
  const axisStroke = isLightTheme ? 'rgba(24, 26, 107, 0.14)' : 'rgba(255, 255, 255, 0.12)';

  // Constrói setor cônico de rastro de 65 graus em múltiplas fatias com opacidade decrescente
  const trailSlices = [0, 1, 2, 3, 4, 5].map((step) => {
    const span = 11;
    const endAngle = (sweepDeg - step * span - 90) * (Math.PI / 180);
    const startAngle = (sweepDeg - (step + 1) * span - 90) * (Math.PI / 180);
    const x1 = cx + Math.cos(startAngle) * maxR;
    const y1 = cy + Math.sin(startAngle) * maxR;
    const x2 = cx + Math.cos(endAngle) * maxR;
    const y2 = cy + Math.sin(endAngle) * maxR;
    const sliceOpacity = Math.max(0.03, 0.28 - step * 0.045);
    return {
      d: `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${maxR} ${maxR} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`,
      opacity: sliceOpacity,
    };
  });

  const leadRad = (sweepDeg - 90) * (Math.PI / 180);
  const leadX = cx + Math.cos(leadRad) * maxR;
  const leadY = cy + Math.sin(leadRad) * maxR;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 500 500"
      style={{ opacity, overflow: 'visible', flexShrink: 0 }}
    >
      {/* Círculos concêntricos */}
      {[0.25, 0.5, 0.75, 1].map((ratio, idx) => (
        <circle
          key={ratio}
          cx={cx}
          cy={cy}
          r={maxR * ratio}
          fill="none"
          stroke={ringStroke}
          strokeWidth={idx === 3 ? 1.8 : 1.2}
          strokeDasharray={idx === 1 || idx === 2 ? '6 8' : undefined}
        />
      ))}

      {/* Eixos cruzados + diagonais sutis */}
      <line x1={cx - maxR - 14} y1={cy} x2={cx + maxR + 14} y2={cy} stroke={axisStroke} strokeWidth="1.2" />
      <line x1={cx} y1={cy - maxR - 14} x2={cx} y2={cy + maxR + 14} stroke={axisStroke} strokeWidth="1.2" />
      <line
        x1={cx - maxR * 0.707}
        y1={cy - maxR * 0.707}
        x2={cx + maxR * 0.707}
        y2={cy + maxR * 0.707}
        stroke={axisStroke}
        strokeWidth="0.9"
        strokeDasharray="4 6"
      />
      <line
        x1={cx + maxR * 0.707}
        y1={cy - maxR * 0.707}
        x2={cx - maxR * 0.707}
        y2={cy + maxR * 0.707}
        stroke={axisStroke}
        strokeWidth="0.9"
        strokeDasharray="4 6"
      />

      {/* Feixe de varredura rotativo com rastro em gradiente */}
      {trailSlices.map((slice, i) => (
        <path key={i} d={slice.d} fill={accentColor} fillOpacity={slice.opacity} />
      ))}
      <line
        x1={cx}
        y1={cy}
        x2={leadX}
        y2={leadY}
        stroke={accentColor}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx={leadX} cy={leadY} r="4.5" fill={accentColor} />

      {/* Pontos numerados opcionais (01, 02, 03, 04) */}
      {nodes.map((node) => {
        const localFrame = Math.max(0, frame - node.activateAtFrame);
        const isActive = frame >= node.activateAtFrame;
        const pop = isActive
          ? spring({ frame: localFrame, fps, config: { damping: 14, stiffness: 130 } })
          : 0.35;
        const ringPulse = isActive
          ? interpolate(localFrame % 36, [0, 36], [1, 1.9], { extrapolateRight: 'clamp' })
          : 1;
        const ringFade = isActive
          ? interpolate(localFrame % 36, [0, 36], [0.7, 0], { extrapolateRight: 'clamp' })
          : 0;
        const rad = (node.angleDeg - 90) * (Math.PI / 180);
        const r = maxR * node.radiusPct;
        const nx = cx + Math.cos(rad) * r;
        const ny = cy + Math.sin(rad) * r;

        return (
          <g key={node.num} opacity={isActive ? 1 : 0.32}>
            {isActive && (
              <circle
                cx={nx}
                cy={ny}
                r={18 * ringPulse}
                fill="none"
                stroke={accentColor}
                strokeWidth="2"
                opacity={ringFade}
              />
            )}
            <circle
              cx={nx}
              cy={ny}
              r={17 * Math.max(0.75, pop)}
              fill={isActive ? '#181A6B' : 'rgba(24,26,107,0.65)'}
              stroke={isActive ? accentColor : 'rgba(255,255,255,0.4)'}
              strokeWidth="2.5"
            />
            <text
              x={nx}
              y={ny + 1}
              textAnchor="middle"
              dominantBaseline="middle"
              fill={isActive ? '#FFFFFF' : '#94A3B8'}
              fontSize="13"
              fontWeight="800"
              fontFamily="Space Grotesk, Inter, sans-serif"
            >
              {node.num}
            </text>
          </g>
        );
      })}

      {/* Ponto central magenta pulsante */}
      <circle cx={cx} cy={cy} r={14 * pulse} fill={magentaColor} fillOpacity={0.26} />
      <circle cx={cx} cy={cy} r={7} fill={magentaColor} stroke="#FFFFFF" strokeWidth="2" />
    </svg>
  );
};
