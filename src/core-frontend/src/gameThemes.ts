/** Ready-made colours of the community: the brand colour and the end of its gradient (pictures, letters, Discord messages). */
export interface ThemePreset { id: string; name: string; c1: string; c2: string }

export const THEME_PRESETS: ThemePreset[] = [
  { id: 'indigo', name: 'Индиго', c1: '#4f46e5', c2: '#3730a3' },
  { id: 'emerald', name: 'Изумруд', c1: '#059669', c2: '#047857' },
  { id: 'sunset', name: 'Закат', c1: '#ea580c', c2: '#be185d' },
  { id: 'ocean', name: 'Океан', c1: '#0284c7', c2: '#1d4ed8' },
  { id: 'fuchsia', name: 'Фуксия', c1: '#c026d3', c2: '#7e22ce' },
  { id: 'graphite', name: 'Графит', c1: '#475569', c2: '#0f172a' },
];
