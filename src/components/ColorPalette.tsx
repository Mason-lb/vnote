import { Check } from 'lucide-react';
import { isLightColor, normalizeHexColor } from '../appearance';
import { cn } from '../utils';

export interface PaletteColor {
  value: string;
  label: string;
}

export interface PaletteGroup {
  label: string;
  colors: PaletteColor[];
}

export interface ColorPaletteProps {
  value: string;
  groups: PaletteGroup[];
  onChange: (color: string) => void;
  customLabel?: string;
  ariaLabel?: string;
}

export const BACKGROUND_PALETTE_GROUPS: PaletteGroup[] = [
  {
    label: '纸张系',
    colors: [
      { value: '#f4f0e6', label: '纸张' },
      { value: '#faf7ef', label: '米白' },
      { value: '#ebe5d8', label: '燕麦' },
      { value: '#e4dccb', label: '亚麻' },
      { value: '#f1e8da', label: '暖砂' },
    ],
  },
  {
    label: '浅色系',
    colors: [
      { value: '#e8f0ea', label: '薄荷' },
      { value: '#e6eef5', label: '雾蓝' },
      { value: '#f3e8e8', label: '藕粉' },
      { value: '#eef0e9', label: '灰绿' },
      { value: '#f6ead6', label: '杏色' },
    ],
  },
  {
    label: '深色系',
    colors: [
      { value: '#17251f', label: '墨绿' },
      { value: '#1d2a33', label: '深蓝' },
      { value: '#242022', label: '炭黑' },
      { value: '#202a2f', label: '深灰' },
      { value: '#2b2420', label: '咖啡' },
    ],
  },
  {
    label: '莫兰迪',
    colors: [
      { value: '#a8b5a2', label: '鼠尾草' },
      { value: '#c4b7a6', label: '灰驼' },
      { value: '#b6a6a0', label: '灰粉' },
      { value: '#9da9a8', label: '灰青' },
      { value: '#c9c0b6', label: '米灰' },
    ],
  },
];

export const TEXT_PALETTE_GROUPS: PaletteGroup[] = [
  {
    label: '深色文字',
    colors: [
      { value: '#1b2a24', label: '墨绿' },
      { value: '#111111', label: '黑' },
      { value: '#5b3b2e', label: '棕' },
      { value: '#243b53', label: '藏蓝' },
      { value: '#3f4d46', label: '灰绿' },
    ],
  },
  {
    label: '浅色文字',
    colors: [
      { value: '#f4f1e8', label: '米白' },
      { value: '#f7e8c3', label: '暖白' },
      { value: '#dfe7df', label: '灰白' },
      { value: '#f0d9cc', label: '浅粉' },
    ],
  },
];

export function ColorPalette({
  value,
  groups,
  onChange,
  customLabel = '自定义颜色',
  ariaLabel = '选择颜色',
}: ColorPaletteProps) {
  const selected = normalizeHexColor(value, '#000000');
  return (
    <div className="color-palette">
      {groups.map((group) => (
        <div className="palette-group" key={group.label}>
          <span className="palette-group-label">{group.label}</span>
          <div className="palette-swatches">
            {group.colors.map((color) => {
              const active = selected === color.value;
              return (
                <button
                  type="button"
                  key={color.value}
                  className={cn('palette-swatch', active && 'is-active')}
                  style={{
                    backgroundColor: color.value,
                    color: isLightColor(color.value) ? '#1b2a24' : '#fffdf7',
                  }}
                  title={`${color.label} ${color.value}`}
                  aria-label={`${group.label}：${color.label}`}
                  aria-pressed={active}
                  onClick={() => onChange(color.value)}
                >
                  {active && <Check size={13} strokeWidth={3} />}
                </button>
              );
            })}
            <label className="palette-swatch is-custom" title={customLabel}>
              <span
                className="palette-custom-dot"
                style={{ backgroundColor: selected }}
                aria-hidden="true"
              />
              <span className="palette-custom-plus">+</span>
              <input
                type="color"
                value={selected}
                aria-label={`${ariaLabel}（自定义）`}
                onChange={(event) => onChange(event.target.value)}
              />
            </label>
          </div>
        </div>
      ))}
    </div>
  );
}
