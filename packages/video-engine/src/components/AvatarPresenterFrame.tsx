/**
 * @file Quadro de apresentador e presença visual na Safe Zone direita do Estúdio de Vídeos Automatizados Lagos.
 * Alterna entre presença leve (onda de áudio animada por frame ou logo pulsante na Versão A) e
 * apresentador virtual (vídeo HeyGen ou persona cartoon estritamente interna na Versão B).
 */
import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import type { AvatarMode, LightPresenceMode } from '@lagos/shared';

interface AvatarPresenterFrameProps {
  avatarMode: AvatarMode;
  lightPresenceMode?: LightPresenceMode;
  heygenAvatarId?: string | null;
  heygenVideoUrl?: string | null;
  clientName?: string;
  accentColor: string;
  isLightTheme: boolean;
}

/**
 * Safe Zone no terço direito do quadro:
 * - Versão A (avatarMode === 'NONE'): presença visual leve (onda de áudio animada ou logo pulsando).
 * - Versão B (avatarMode !== 'NONE'): apresentador virtual HeyGen (vídeo real se disponível) ou avatar cartoon interno.
 */
export const AvatarPresenterFrame: React.FC<AvatarPresenterFrameProps> = ({
  avatarMode,
  lightPresenceMode = 'AUDIO_WAVE',
  heygenAvatarId,
  heygenVideoUrl,
  clientName = 'LAGOS',
  accentColor,
  isLightTheme,
}) => {
  const frame = useCurrentFrame();

  if (avatarMode === 'NONE') {
    if (lightPresenceMode === 'NONE') return null;

    const bg = isLightTheme ? 'rgba(37, 35, 117, 0.08)' : 'rgba(15, 23, 42, 0.52)';
    const textColor = isLightTheme ? '#252375' : '#FFFFFF';
    const subColor = isLightTheme ? '#475569' : '#AFAFAF';

    if (lightPresenceMode === 'PULSING_LOGO') {
      const pulse = interpolate(frame % 40, [0, 20, 39], [0.92, 1.06, 0.92]);
      return (
        <div
          style={{
            position: 'absolute',
            right: 54,
            bottom: 138,
            width: 310,
            borderRadius: 20,
            border: `1.5px solid ${accentColor}`,
            background: bg,
            padding: '18px 22px',
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            zIndex: 18,
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '9999px',
              background: `linear-gradient(135deg, #252375 0%, ${accentColor} 100%)`,
              transform: `scale(${pulse})`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: 16,
              flexShrink: 0,
            }}
          >
            LAGOS
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: accentColor, letterSpacing: 1.2 }}>
              LOCUÇÃO PT-BR ATIVA
            </div>
            <div style={{ fontSize: 15, fontWeight: 700, color: textColor, marginTop: 2 }}>
              {clientName} × Lagos
            </div>
            <div style={{ fontSize: 12, color: subColor }}>Versão A · PPT Animado</div>
          </div>
        </div>
      );
    }

    // Modo AUDIO_WAVE padrão: presença leve com barras sincronizadas por frame via senoide
    const bars = [0.35, 0.72, 0.95, 0.55, 0.85, 0.45, 0.9, 0.6, 0.4];
    return (
      <div
        style={{
          position: 'absolute',
          right: 54,
          bottom: 138,
          width: 320,
          borderRadius: 20,
          border: `1.5px solid ${accentColor}`,
          background: bg,
          padding: '16px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          zIndex: 18,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.4, color: accentColor }}>
            APRESENTADOR · ONDA DE ÁUDIO
          </span>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '9999px',
              backgroundColor: '#00F39A',
              display: 'inline-block',
            }}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', height: 42, gap: 6 }}>
          {bars.map((base, idx) => {
            const wave = Math.abs(Math.sin((frame + idx * 5) * 0.24));
            const h = Math.max(8, Math.round((0.25 + base * wave * 0.75) * 40));
            return (
              <div
                key={idx}
                style={{
                  flex: 1,
                  height: h,
                  borderRadius: 4,
                  background: idx % 3 === 0 ? '#00F39A' : accentColor,
                }}
              />
            );
          })}
        </div>
        <div style={{ fontSize: 12, color: subColor, fontWeight: 600 }}>
          Locução executiva PT-BR sincronizada
        </div>
      </div>
    );
  }

  // Pulsação contínua em ciclo de 45 frames para o emblema quando não há vídeo HeyGen
  const pulse = interpolate(frame % 45, [0, 22, 44], [0.85, 1, 0.85]);
  const isCartoon = avatarMode === 'CARTOON_ANIME';
  const badgeLabel = isCartoon ? 'USO INTERNO · AVATAR ANIME' : 'APRESENTADOR HEYGEN';
  const borderColor = isCartoon ? '#F59E0B' : accentColor;
  const bg = isLightTheme ? 'rgba(15, 23, 42, 0.08)' : 'rgba(15, 23, 42, 0.6)';
  const textColor = isLightTheme ? '#0F172A' : '#F8FAFC';

  return (
    <div
      style={{
        position: 'absolute',
        right: 54,
        top: 130,
        width: 390,
        height: 670,
        borderRadius: 24,
        border: `2px dashed ${borderColor}`,
        background: bg,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        overflow: 'hidden',
        zIndex: 18,
      }}
    >
      <div
        style={{
          fontSize: 13,
          fontWeight: 700,
          letterSpacing: 1.5,
          color: borderColor,
          marginBottom: 14,
          textAlign: 'center',
        }}
      >
        SAFE ZONE · {badgeLabel}
      </div>

      {!isCartoon && heygenVideoUrl ? (
        <video
          src={heygenVideoUrl}
          autoPlay
          muted
          playsInline
          style={{
            width: '100%',
            height: 460,
            objectFit: 'cover',
            borderRadius: 18,
            border: `2px solid ${borderColor}`,
            marginBottom: 14,
          }}
        />
      ) : (
        <div
          style={{
            width: 152,
            height: 152,
            borderRadius: '9999px',
            border: `3px solid ${borderColor}`,
            background: isCartoon
              ? 'linear-gradient(135deg, #F59E0B 0%, #EC4899 100%)'
              : `linear-gradient(135deg, ${accentColor} 0%, #252375 100%)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transform: `scale(${pulse})`,
            marginBottom: 18,
            color: '#FFFFFF',
            fontSize: 44,
            fontWeight: 800,
          }}
        >
          {isCartoon ? '★' : 'HG'}
        </div>
      )}

      <div
        style={{
          fontSize: 18,
          fontWeight: 700,
          color: textColor,
          textAlign: 'center',
        }}
      >
        {isCartoon ? 'Persona Cartoon Lagos' : heygenAvatarId || 'Avatar Realista Studio'}
      </div>
      <div
        style={{
          fontSize: 13,
          color: isLightTheme ? '#475569' : '#CBD5E1',
          marginTop: 8,
          textAlign: 'center',
        }}
      >
        Terço direito reservado · Sem sobreposição aos dados
      </div>
    </div>
  );
};
