export const brandColors = [
  { name: 'Response Navy', token: '--brand-navy', hex: '#0B1F3D', usage: 'Primary brand field, dispatcher sidebar, logo tile' },
  { name: 'Signal Blue', token: '--brand-blue', hex: '#1557E0', usage: 'Primary actions, links, focus, progress' },
  { name: 'Route Sky', token: '--brand-sky', hex: '#6F9CF2', usage: 'Route line in mark, accents on navy only' },
  { name: 'Clear White', token: '--brand-white', hex: '#FFFFFF', usage: 'Surfaces, marks on navy' },
] as const

export const semanticColors = [
  {
    name: 'Emergency',
    token: 'emergency',
    meaning: 'Life-threatening, critical patient, failed handover, destructive action.',
    light: { base: '#C8102E', contrast: '5.9:1 on white' },
    dark: { base: '#FF5A6E', contrast: '6.6:1 with dark text' },
  },
  {
    name: 'Warning',
    token: 'warning',
    meaning: 'Serious but stable, delays, capacity nearing limits, needs attention.',
    light: { base: '#E8A317', contrast: '8.4:1 with dark text' },
    dark: { base: '#F2B53A', contrast: 'Always paired with dark text' },
  },
  {
    name: 'Success',
    token: 'success',
    meaning: 'Unit available, bed confirmed, handover complete, stable patient.',
    light: { base: '#1E7F4F', contrast: '5.0:1 on white' },
    dark: { base: '#3CCB7F', contrast: '8.9:1 with dark text' },
  },
  {
    name: 'Info',
    token: 'info',
    meaning: 'System notices, routing updates, non-urgent status.',
    light: { base: '#1557E0', contrast: '6.0:1 on white' },
    dark: { base: '#4C8DFF', contrast: '6.0:1 with dark text' },
  },
  {
    name: 'Neutral',
    token: 'neutral',
    meaning: 'Unassigned, closed, archived, offline, no data.',
    light: { base: '#5B6880', contrast: 'Subtle pair 8.7:1' },
    dark: { base: '#8392AB', contrast: 'Subtle pair 9.2:1' },
  },
] as const

export const typeScale = [
  { name: 'Display', className: 'text-4xl font-extrabold tracking-tight md:text-5xl', spec: '36 / 48px · 800 · -0.025em', usage: 'Citizen SOS screens, marketing only' },
  { name: 'Heading 1', className: 'text-3xl font-bold tracking-tight', spec: '30px · 700 · -0.025em', usage: 'Page title' },
  { name: 'Heading 2', className: 'text-2xl font-bold tracking-tight', spec: '24px · 700', usage: 'Section title' },
  { name: 'Heading 3', className: 'text-lg font-bold', spec: '18px · 700', usage: 'Card and panel title' },
  { name: 'Body', className: 'text-base leading-relaxed', spec: '16px · 400 · 1.625', usage: 'Default reading text' },
  { name: 'Body small', className: 'text-sm leading-relaxed', spec: '14px · 400 · 1.625', usage: 'Dense dashboards, table cells. Minimum size.' },
  { name: 'Label', className: 'text-sm font-semibold', spec: '14px · 600', usage: 'Form labels, buttons' },
  { name: 'Overline', className: 'font-mono text-xs font-medium uppercase tracking-widest', spec: 'Mono 12px · 500 · 0.1em', usage: 'Incident IDs, section eyebrows' },
  { name: 'Data', className: 'font-mono text-3xl font-semibold tabular-nums', spec: 'Mono 30px · 600 · tabular', usage: 'ETAs, counts, timers, bed numbers' },
] as const

export const spacingScale = [
  { token: '1', px: 4, usage: 'Icon to label' },
  { token: '2', px: 8, usage: 'Inside chips, tight groups' },
  { token: '3', px: 12, usage: 'Table cell padding, control gaps' },
  { token: '4', px: 16, usage: 'Card padding (dense), grid gutter mobile' },
  { token: '5', px: 20, usage: 'Card padding (default)' },
  { token: '6', px: 24, usage: 'Grid gutter desktop, dialog padding' },
  { token: '8', px: 32, usage: 'Between related sections' },
  { token: '12', px: 48, usage: 'Between page sections' },
] as const

export const radiusScale = [
  { token: 'rounded-sm', value: '4px', usage: 'Badges, counters' },
  { token: 'rounded-md', value: '6px', usage: 'Buttons, inputs, nav items' },
  { token: 'rounded-lg', value: '8px', usage: 'Cards, tiles, panels' },
  { token: 'rounded-xl', value: '12px', usage: 'Dialogs, popovers' },
  { token: 'rounded-full', value: '9999px', usage: 'Status dots, avatars only' },
] as const

export const elevationScale = [
  { token: 'shadow-elevation-1', usage: 'Resting cards, buttons' },
  { token: 'shadow-elevation-2', usage: 'Hovered cards, sticky headers' },
  { token: 'shadow-elevation-3', usage: 'Menus, popovers, toasts' },
  { token: 'shadow-elevation-4', usage: 'Dialogs, sheets' },
  { token: 'shadow-emergency', usage: 'Critical incident cards only' },
] as const

export const controlSizes = [
  { size: 'sm', height: 32, usage: 'Inline table actions (desktop only)' },
  { size: 'default', height: 40, usage: 'Standard control height' },
  { size: 'lg', height: 48, usage: 'Primary actions on touch, hospital tablets' },
  { size: 'xl', height: 56, usage: 'Citizen SOS and confirm-under-stress actions' },
] as const

export const breakpoints = [
  { name: 'base', min: 0, columns: 4, gutter: 16, target: 'Citizen phone' },
  { name: 'sm', min: 640, columns: 8, gutter: 16, target: 'Large phone, small tablet' },
  { name: 'md', min: 768, columns: 8, gutter: 24, target: 'Hospital tablet, ambulance terminal' },
  { name: 'lg', min: 1024, columns: 12, gutter: 24, target: 'Hospital desk' },
  { name: 'xl', min: 1280, columns: 12, gutter: 24, target: 'Dispatcher console' },
  { name: '2xl', min: 1536, columns: 12, gutter: 32, target: 'Dispatcher wall / multi-monitor' },
] as const
