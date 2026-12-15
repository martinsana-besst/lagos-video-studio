/**
 * @file Componente Remotion de contador numérico animado no Estúdio de Vídeos Automatizados Lagos.
 * Interpreta números formatados em PT-BR (milhares com ponto, decimais com vírgula, sinais e sufixos)
 * e anima a contagem progressiva frame a frame com curva de desaceleração cúbica.
 */
import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

interface AnimatedCounterProps {
  valueText: string;
  delayFrames?: number;
  durationFrames?: number;
  style?: React.CSSProperties;
}

/**
 * Contador numérico animado (CountUp) preservando formatação PT-BR
 * (ex.: "7", "1.206", "2,0 mi", "178", "11,4", "61%", "+12%").
 */
export const AnimatedCounter: React.FC<AnimatedCounterProps> = ({
  valueText,
  delayFrames = 2,
  durationFrames = 25,
  style,
}) => {
  const frame = useCurrentFrame();

  // Extrai sinal opcional, parte numérica e sufixo textual (ex.: "%", " mi", " pts")
  const match = valueText.trim().match(/^([+-]?)\s*([\d.,]+)(.*)$/);
  if (!match) {
    // Valores puramente textuais entram com fade simples
    const fade = interpolate(frame, [delayFrames, delayFrames + 12], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    return <span style={{ ...style, opacity: fade }}>{valueText}</span>;
  }

  const [, sign, rawNumber, suffix] = match;
  const usesCommaDecimal = rawNumber.includes(',');
  const usesDotThousands = /\.\d{3}(?!\d)/.test(rawNumber);

  let normalizedNumberStr = rawNumber;
  if (usesDotThousands || usesCommaDecimal) {
    normalizedNumberStr = rawNumber.replace(/\./g, '').replace(',', '.');
  }

  const targetValue = Number.parseFloat(normalizedNumberStr);
  if (Number.isNaN(targetValue)) {
    return <span style={style}>{valueText}</span>;
  }

  // Converte separadores PT-BR para formato numérico JS preservando casas decimais originais
  const decimalMatch = normalizedNumberStr.split('.')[1];
  const decimalPlaces = decimalMatch ? decimalMatch.length : 0;

  // Progresso frame a frame de 0 até 1 com easing cúbico suave
  const progress = interpolate(
    frame,
    [delayFrames, delayFrames + durationFrames],
    [0, 1],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.out(Easing.cubic),
    },
  );

  const currentVal = targetValue * progress;
  const formattedNumber = currentVal.toLocaleString('pt-BR', {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  });

  // Se o texto original não usava separador de milhar mas tinha ponto decimal (ex: "11.4"), preserva estilo
  const finalNumberText =
    !usesCommaDecimal && !usesDotThousands && decimalPlaces > 0
      ? currentVal.toFixed(decimalPlaces)
      : formattedNumber;

  return (
    <span style={style}>
      {sign}
      {finalNumberText}
      {suffix}
    </span>
  );
};
