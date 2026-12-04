export interface AppearanceSettings {
  backgroundImage: string | null;
  textColor: string;
  overlay: number;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  backgroundImage: null,
  textColor: '#1b2a24',
  overlay: 0.32,
};

const STORAGE_KEY = 'vnote.appearance.v1';
const HEX_PATTERN = /^#[0-9a-f]{6}$/i;

export function normalizeHexColor(value: unknown, fallback = DEFAULT_APPEARANCE.textColor): string {
  return typeof value === 'string' && HEX_PATTERN.test(value.trim())
    ? value.trim().toLowerCase()
    : fallback;
}

export function loadAppearance(): AppearanceSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    const overlay =
      typeof parsed.overlay === 'number' && Number.isFinite(parsed.overlay)
        ? Math.min(0.8, Math.max(0, parsed.overlay))
        : DEFAULT_APPEARANCE.overlay;
    return {
      backgroundImage:
        typeof parsed.backgroundImage === 'string' && parsed.backgroundImage.startsWith('data:image/')
          ? parsed.backgroundImage
          : null,
      textColor: normalizeHexColor(parsed.textColor),
      overlay,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearance(appearance: AppearanceSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
}

export function isLightColor(hex: string): boolean {
  const value = normalizeHexColor(hex);
  const r = parseInt(value.slice(1, 3), 16);
  const g = parseInt(value.slice(3, 5), 16);
  const b = parseInt(value.slice(5, 7), 16);
  // Relative luminance is enough for choosing a light/dark surface.
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.62;
}

export function hexToRgba(hex: string, alpha: number): string {
  const value = normalizeHexColor(hex);
  const r = parseInt(value.slice(1, 3), 16);
  const g = parseInt(value.slice(3, 5), 16);
  const b = parseInt(value.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha))})`;
}

const MAX_IMAGE_EDGE = 1920;
const JPEG_QUALITY = 0.84;

/** Downscale any picked image and turn it into a compact data URL for local storage. */
export async function fileToBackground(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择图片文件。');
  }
  if (file.size > 30 * 1024 * 1024) {
    throw new Error('图片太大了，请选择 30MB 以内的图片。');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('图片读取失败，请换一张试试。'));
      element.src = objectUrl;
    });

    const ratio = Math.min(1, MAX_IMAGE_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * ratio));
    const height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('当前设备不支持图片处理。');
    context.fillStyle = '#f4f0e6';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
