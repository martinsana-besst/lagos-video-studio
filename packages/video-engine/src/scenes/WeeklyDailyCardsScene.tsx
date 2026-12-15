/**
 * @file Cena de desempenho diário semanal (`WeeklyDailyCardsScene`) do Estúdio de Vídeos Automatizados Lagos.
 * Exibe os 7 cards diários (segunda a domingo) com entrada escalonada, destaque em magenta para
 * dias negativos e resumo inferior apontando o pico e o menor desempenho da semana.
 */
import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { BrandKit, ScriptScene, VisualStyle } from '@lagos/shared';
import { AnimatedCounter } from '../components/AnimatedCounter.js';
import { LagosRadar } from '../components/LagosRadar.js';
import { createSceneCueCalculator } from '../components/sceneTiming.js';
import { getStylePalette } from '../types.js';

interface SceneProps {
  scene: ScriptScene;
  visualStyle: VisualStyle;
  brandKit: BrandKit;
  sceneDurationInFrames?: number;
}

interface DailyCardItem {
  day: string;
  valueText: string;
  numericValue: number;
  note?: string;
}

/** Série diária padrão usada como fallback quando `visualData.dailyCards` não é fornecido. */
const DEFAULT_DAILY_CARDS: DailyCardItem[] = [
  { day: 'seg', valueText: '+142', numericValue: 142, note: 'Estável' },
  { day: 'ter', valueText: '+186', numericValue: 186, note: 'Alta' },
  { day: 'qua', valueText: '+248', numericValue: 248, note: 'Pico' },
  { day: 'qui', valueText: '-34', numericValue: -34, note: 'Alerta' },
  { day: 'sex', valueText: '+195', numericValue: 195, note: 'Positivo' },
  { day: 'sáb', valueText: '+118', numericValue: 118, note: 'Moderado' },
  { day: 'dom', valueText: '+92', numericValue: 92, note: 'Consolidado' },
];

/**
 * Cena 4: Cards Diários / Semanais (7 dias seg–dom) com stagger sequencial,
 * contadores animados, dia negativo em destaque Magenta (#E11D48) e painel inferior
 * destacando Pico da Semana e Único Dia Negativo.
 */
export const WeeklyDailyCardsScene: React.FC<SceneProps> = ({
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

  const cards: DailyCardItem[] = Array.isArray(scene.visualData?.dailyCards)
    ? (scene.visualData.dailyCards as DailyCardItem[]).slice(0, 7)
    : DEFAULT_DAILY_CARDS;

  const peakCard = cards.reduce((best, cur) =>
    cur.numericValue > best.numericValue ? cur : best,
  );
  const negativeCard =
    cards.find((c) => c.numericValue < 0) ??
    cards.reduce((lowest, cur) => (cur.numericValue < lowest.numericValue ? cur : lowest));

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
          DESEMPENHO DIÁRIO COMPILADO · SEGUNDA A DOMINGO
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
        <p style={{ color: palette.textMuted, fontSize: 23, marginTop: 8 }}>
          {scene.onScreenSubtitle}
        </p>
      </div>

      {/* 7 cards lado a lado */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 16 }}>
        {cards.map((card, idx) => {
          // Entrada escalonada (stagger) dos 7 cards diários ao longo dos primeiros 65% da narração
          const cardStart = stagger(idx, cards.length, 0.05, 0.65);
          const cardSpring = spring({
            frame: Math.max(0, frame - cardStart),
            fps,
            config: { damping: 15, stiffness: 115 },
          });
          const isNegative = card.numericValue < 0;

          return (
            <div
              key={card.day}
              style={{
                opacity: interpolate(cardSpring, [0, 1], [0, 1]),
                transform: `translateY(${interpolate(cardSpring, [0, 1], [28, 0])}px)`,
                backgroundColor: isNegative
                  ? palette.magentaCard
                  : palette.isLight
                    ? '#FFFFFF'
                    : 'rgba(0, 209, 255, 0.12)',
                border: isNegative
                  ? '2px solid #FF1E56'
                  : `1.5px solid ${palette.isLight ? 'rgba(24,26,107,0.18)' : 'rgba(0, 229, 255, 0.35)'}`,
                borderTop: `4px solid ${isNegative ? '#FFFFFF' : palette.accent}`,
                borderRadius: 18,
                padding: '22px 14px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'space-between',
                minHeight: 205,
                boxShadow: isNegative ? '0 14px 32px rgba(225, 29, 72, 0.35)' : 'none',
              }}
            >
              <span
                style={{
                  textTransform: 'uppercase',
                  fontSize: 18,
                  fontWeight: 800,
                  letterSpacing: '0.14em',
                  color: isNegative ? '#FFFFFF' : palette.accent,
                }}
              >
                {card.day}
              </span>

              <div
                style={{
                  color: '#FFFFFF',
                  fontSize: 42,
                  fontWeight: 800,
                  fontFamily: `${brandKit.headingFont}, Space Grotesk, sans-serif`,
                }}
              >
                <AnimatedCounter valueText={card.valueText} delayFrames={stagger(idx, cards.length, 0.05, 0.65)} durationFrames={22} />
              </div>

              <span
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: 99,
                  backgroundColor: isNegative ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.1)',
                  color: isNegative ? '#FFE4E6' : palette.textMuted,
                }}
              >
                {card.note || (isNegative ? 'Negativo' : 'Positivo')}
              </span>
            </div>
          );
        })}
      </div>

      {/* Painel inferior: Pico da Semana & Único Dia Negativo */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, maxWidth: 1360 }}>
        <div
          style={{
            backgroundColor: palette.cardBg,
            borderLeft: `5px solid ${palette.accent}`,
            borderRadius: 16,
            padding: '20px 26px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <div style={{ color: palette.accent, fontSize: 15, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.12em' }}>
              Pico da Semana
            </div>
            <div style={{ color: palette.textPrimary, fontSize: 22, fontWeight: 700, marginTop: 4 }}>
              Maior desempenho em <span style={{ textTransform: 'uppercase' }}>{peakCard.day}</span>
            </div>
          </div>
          <div style={{ color: palette.accent, fontSize: 38, fontWeight: 800 }}>
            {peakCard.valueText}
          </div>
        </div>

        <div
          style={{
            backgroundColor: palette.cardBg,
            borderLeft: `5px solid ${palette.magenta}`,
            borderRadius: 16,
            padding: '20px 26px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <div style={{ color: palette.magenta, fontSize: 15, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.12em' }}>
              {negativeCard.numericValue < 0 ? 'Único Dia Negativo' : 'Menor Desempenho'}
            </div>
            <div style={{ color: palette.textPrimary, fontSize: 22, fontWeight: 700, marginTop: 4 }}>
              Ponto de atenção em <span style={{ textTransform: 'uppercase' }}>{negativeCard.day}</span>
            </div>
          </div>
          <div style={{ color: palette.magenta, fontSize: 38, fontWeight: 800 }}>
            {negativeCard.valueText}
          </div>
        </div>
      </div>

      {/* Radar discreto no canto inferior direito */}
      <div style={{ position: 'absolute', right: 56, bottom: 92, pointerEvents: 'none' }}>
        <LagosRadar
          size={195}
          opacity={0.5}
          accentColor={palette.accent}
          magentaColor={palette.magenta}
          isLightTheme={palette.isLight}
        />
      </div>
    </div>
  );
};
