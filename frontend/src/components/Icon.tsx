// Stroke icons from the Figma design system (24×24, 2px stroke, currentColor).
const PATHS = {
  bus: '<rect x="4" y="3" width="16" height="15" rx="3"></rect><path d="M4 11h16M8 18v2M16 18v2"></path>',
  search: '<circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"></path><circle cx="12" cy="10" r="2.5"></circle>',
  back: '<path d="M15 18l-6-6 6-6"></path>',
  next: '<path d="M9 18l6-6-6-6"></path>',
  clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
  warning: '<path d="M12 3l9.5 16.5h-19z"></path><path d="M12 10v4M12 17.5v.5"></path>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"></path>',
  cross: '<path d="M6 6l12 12M18 6L6 18"></path>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"></path>',
  flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3"></path><path d="M7.5 15h9"></path>',
  database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"></ellipse><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"></path>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path><path d="M3 3v5h5M12 7v5l3 2"></path>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"></path><path d="M3 13l9 5 9-5"></path>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"></path>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path>',
  logout: '<path d="M9 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h4M16 17l5-5-5-5M21 12H9"></path>',
  plus: '<path d="M12 5v14M5 12h14"></path>',
  edit: '<path d="M4 20h4l11-11-4-4L4 16z"></path><path d="M13.5 6.5l4 4"></path>',
  route: '<circle cx="6" cy="18" r="2.5"></circle><circle cx="18" cy="6" r="2.5"></circle><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"></path>',
  swap: '<path d="M7 7h11l-3-3M17 17H6l3 3"></path>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"></path><path d="M20 4v7h-7"></path>',
  info: '<circle cx="12" cy="12" r="9"></circle><path d="M12 11v5M12 8v.5"></path>',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, color = "currentColor", strokeWidth = 2, className }: {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0 }}
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  );
}
