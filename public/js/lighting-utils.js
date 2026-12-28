// Общие утилиты расчёта студийного света (Kelvin -> HEX, сферические координаты -> XYZ, превью промпта)

export function kelvinToHex(kelvin) {
  const temp = Math.max(1000, Math.min(40000, Number(kelvin) || 5500)) / 100;
  let r, g, b;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v) => clampByte(v).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Перевод сферических координат лампы (azimuth, elevation, distance) в позицию Three.js
 * azimuth: 0° = прямо перед моделью (+Z), +90° = справа от камеры (+X), 180° = сзади (-Z)
 */
export function sphericalLightPosition(azimuthDeg, elevationDeg, distance, targetY = 1.0) {
  const az = ((Number(azimuthDeg) || 0) * Math.PI) / 180;
  const el = ((Number(elevationDeg) || 35) * Math.PI) / 180;
  const d = Number(distance) || 4.0;
  const horiz = Math.cos(el) * d;
  return {
    x: Math.sin(az) * horiz,
    y: Math.max(0.25, targetY + Math.sin(el) * d),
    z: Math.cos(az) * horiz
  };
}

export function buildLightingPromptPreview(cfg) {
  if (!cfg) return '';
  const k = Math.round(Number(cfg.kelvin) || 5500);
  const tempMood = k < 4000
    ? 'warm golden tungsten-balanced'
    : (k < 4900
      ? 'slightly warm daylight-balanced'
      : (k <= 6000
        ? 'neutral crisp daylight'
        : 'cool clean overcast-balanced'));

  const parts = [`${k}K ${tempMood} commercial studio lighting`];
  if (cfg.key?.enabled && cfg.key.intensity > 0.05) {
    const side = cfg.key.azimuth > 12 ? 'camera-right' : (cfg.key.azimuth < -12 ? 'camera-left' : 'front-on');
    const softness = (cfg.key.softness ?? 0.7) >= 0.65 ? 'soft diffused' : ((cfg.key.softness ?? 0.7) >= 0.35 ? 'medium-soft' : 'crisp directional');
    parts.push(`${softness} key light at ${Math.abs(Math.round(cfg.key.azimuth))} degrees ${side} (${Math.round(cfg.key.elevation)} deg elevation)`);
  }
  if (cfg.fill?.enabled && cfg.fill.intensity > 0.05) {
    const fillLevel = cfg.fill.intensity >= 0.7 ? 'bright even fill' : (cfg.fill.intensity >= 0.35 ? 'gentle fill light' : 'subtle minimal fill for deep contrast');
    parts.push(fillLevel);
  } else {
    parts.push('no fill light (high-contrast shadows)');
  }
  if (cfg.rim?.enabled && cfg.rim.intensity > 0.05) {
    parts.push(cfg.rim.intensity >= 0.9 ? 'strong rim backlight separation' : 'subtle rim separation');
  }
  const bg = cfg.backgroundLabel || 'neutral light-grey';
  return `clean ${bg} studio cyclorama background, ${parts.join(', ')}`;
}
