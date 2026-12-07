import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, Palette } from 'lucide-react';
import { Modal } from './Dialogs';
import type { PaletteGroup } from './ColorPalette';
import { isLightColor, normalizeHexColor } from '../appearance';
import { cn } from '../utils';

interface ColorPickerDialogProps {
  open: boolean;
  title: string;
  value: string;
  groups: PaletteGroup[];
  onClose: () => void;
  onSelect: (color: string) => void;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Hsv {
  h: number;
  s: number;
  v: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hexToRgb(hex: string): Rgb {
  const value = normalizeHexColor(hex, '#000000');
  return {
    r: parseInt(value.slice(1, 3), 16),
    g: parseInt(value.slice(3, 5), 16),
    b: parseInt(value.slice(5, 7), 16),
  };
}

function rgbToHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b]
    .map((channel) => clamp(Math.round(channel), 0, 255).toString(16).padStart(2, '0'))
    .join('')}`;
}

function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  let h = 0;
  if (delta > 0) {
    if (max === red) h = ((green - blue) / delta) % 6;
    else if (max === green) h = (blue - red) / delta + 2;
    else h = (red - green) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : delta / max, v: max };
}

function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rgb = [0, 0, 0];
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return {
    r: (rgb[0] + m) * 255,
    g: (rgb[1] + m) * 255,
    b: (rgb[2] + m) * 255,
  };
}

function hsvToHex(hsv: Hsv): string {
  return rgbToHex(hsvToRgb(hsv));
}

export function ColorPickerDialog({
  open,
  title,
  value,
  groups,
  onClose,
  onSelect,
}: ColorPickerDialogProps) {
  const [draft, setDraft] = useState(() => normalizeHexColor(value, '#000000'));
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(hexToRgb(value)));
  const [hexText, setHexText] = useState(() => normalizeHexColor(value, '#000000'));
  const [activeGroup, setActiveGroup] = useState(0);
  const [customTab, setCustomTab] = useState(false);
  const squareRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const next = normalizeHexColor(value, '#000000');
    setDraft(next);
    setHsv(rgbToHsv(hexToRgb(next)));
    setHexText(next);
    setActiveGroup(0);
    setCustomTab(false);
  }, [open, value]);

  const updateDraft = (color: string) => {
    const next = normalizeHexColor(color, draft);
    setDraft(next);
    setHexText(next);
  };

  const updateHsv = (next: Hsv) => {
    setHsv(next);
    const color = hsvToHex(next);
    setDraft(color);
    setHexText(color);
  };

  const onSquarePointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = squareRef.current?.getBoundingClientRect();
    if (!rect) return;
    const s = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const v = 1 - clamp((event.clientY - rect.top) / rect.height, 0, 1);
    updateHsv({ ...hsv, s, v });
  };

  const selected = normalizeHexColor(draft, '#000000');
  const previewText = isLightColor(selected) ? '#1b2a24' : '#fffdf7';
  const activeColors = customTab ? [] : groups[activeGroup]?.colors ?? [];

  const commitHex = () => {
    const next = normalizeHexColor(hexText, selected);
    setDraft(next);
    setHsv(rgbToHsv(hexToRgb(next)));
    setHexText(next);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle="选好后点「使用这个颜色」"
      size="medium"
      icon={<Palette size={19} />}
      footer={
        <div className="modal-actions push-right">
          <button type="button" className="ghost-button" onClick={onClose}>
            取消
          </button>
          <button type="button" className="primary-button" onClick={() => onSelect(selected)}>
            <Check size={16} />
            使用这个颜色
          </button>
        </div>
      }
    >
      <div className="color-picker">
        <div
          className="color-picker-preview"
          style={{ backgroundColor: selected, color: previewText }}
        >
          <div>
            <span>预览</span>
            <strong>Aa 文字颜色</strong>
          </div>
          <code>{selected.toUpperCase()}</code>
        </div>

        <div className="color-picker-tabs" role="tablist" aria-label="颜色分类">
          {groups.map((group, index) => (
            <button
              type="button"
              key={group.label}
              role="tab"
              aria-selected={!customTab && activeGroup === index}
              className={cn(
                'color-picker-tab',
                !customTab && activeGroup === index && 'is-active',
              )}
              onClick={() => {
                setCustomTab(false);
                setActiveGroup(index);
              }}
            >
              {group.label}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={customTab}
            className={cn('color-picker-tab', customTab && 'is-active')}
            onClick={() => setCustomTab(true)}
          >
            自定义
          </button>
        </div>

        {customTab ? (
          <div className="custom-color-picker">
            <div className="custom-color-top">
              <div
                ref={squareRef}
                className="color-square"
                style={{
                  background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`,
                }}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  onSquarePointer(event);
                }}
                onPointerMove={(event) => {
                  if (event.buttons === 1) onSquarePointer(event);
                }}
                role="slider"
                aria-label="饱和度和明度"
                aria-valuenow={Math.round(hsv.s * 100)}
              >
                <span
                  className="color-square-cursor"
                  style={{
                    left: `${hsv.s * 100}%`,
                    top: `${(1 - hsv.v) * 100}%`,
                    backgroundColor: selected,
                  }}
                />
              </div>
              <div className="custom-color-side">
                <div className="custom-color-big" style={{ backgroundColor: selected }} />
                <label className="custom-hex">
                  <span>HEX</span>
                  <input
                    value={hexText}
                    onChange={(event) => setHexText(event.target.value)}
                    onBlur={commitHex}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitHex();
                    }}
                    spellCheck={false}
                    aria-label="十六进制颜色"
                  />
                </label>
              </div>
            </div>

            <label className="hue-slider-label">
              <span>色相</span>
              <input
                type="range"
                min={0}
                max={360}
                value={Math.round(hsv.h)}
                onChange={(event) => updateHsv({ ...hsv, h: Number(event.target.value) })}
                className="hue-slider"
              />
            </label>

            <div className="color-meta-row">
              <span>RGB</span>
              <code>
                {hexToRgb(selected).r}, {hexToRgb(selected).g}, {hexToRgb(selected).b}
              </code>
            </div>
          </div>
        ) : (
          <div className="picker-swatch-grid">
            {activeColors.map((color) => {
              const active = normalizeHexColor(color.value, '#000000') === selected;
              return (
                <button
                  type="button"
                  key={color.value}
                  className={cn('picker-swatch', active && 'is-active')}
                  onClick={() => updateDraft(color.value)}
                >
                  <span
                    className="picker-swatch-color"
                    style={{ backgroundColor: color.value }}
                    aria-hidden="true"
                  >
                    {active && (
                      <Check
                        size={15}
                        style={{ color: isLightColor(color.value) ? '#1b2a24' : '#fffdf7' }}
                      />
                    )}
                  </span>
                  <span className="picker-swatch-name">{color.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
