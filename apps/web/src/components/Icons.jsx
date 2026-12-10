/**
 * @param {{ size?: number, className?: string, strokeWidth?: number }} props
 * @returns {import('react').SVGProps<SVGSVGElement>}
 */
const base = ({ size = 18, className = '', strokeWidth = 1.8 }) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  className,
  'aria-hidden': true,
  focusable: false,
});

export const IconSend = (props) => (
  <svg {...base(props)}>
    <path d="M4 11.5 20 4l-7.5 16-2.2-6.3L4 11.5Z" />
    <path d="m10.3 13.7 4.2-4.2" />
  </svg>
);

export const IconSearch = (props) => (
  <svg {...base(props)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4 4" />
  </svg>
);

export const IconUsers = (props) => (
  <svg {...base(props)}>
    <path d="M16 19v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V19" />
    <circle cx="9.5" cy="7" r="3.2" />
    <path d="M17 11a3 3 0 1 0 0-6M21 19v-1.4a4 4 0 0 0-3-3.8" />
  </svg>
);

export const IconHash = (props) => (
  <svg {...base(props)}>
    <path d="M9 3 7 21M17 3l-2 18M4 9h17M3 15h17" />
  </svg>
);

export const IconLock = (props) => (
  <svg {...base(props)}>
    <rect x="4.5" y="10" width="15" height="10.5" rx="2.5" />
    <path d="M8 10V7.5a4 4 0 0 1 8 0V10M12 14v2.5" />
  </svg>
);

export const IconGlobe = (props) => (
  <svg {...base(props)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.8 9h16.4M3.8 15h16.4M12 3.5c2.2 2.3 3.2 5.2 3.2 8.5s-1 6.2-3.2 8.5c-2.2-2.3-3.2-5.2-3.2-8.5s1-6.2 3.2-8.5Z" />
  </svg>
);

export const IconPlus = (props) => (
  <svg {...base(props)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconClose = (props) => (
  <svg {...base(props)}>
    <path d="m6 6 12 12M18 6 6 18" />
  </svg>
);

export const IconMoon = (props) => (
  <svg {...base(props)}>
    <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
  </svg>
);

export const IconSun = (props) => (
  <svg {...base(props)}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4" />
  </svg>
);

export const IconSettings = (props) => (
  <svg {...base(props)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21h-4v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3v-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5V3h4v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.1v4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
  </svg>
);

export const IconLink = (props) => (
  <svg {...base(props)}>
    <path d="M10 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.4 6.4" />
    <path d="M14 10.5a4 4 0 0 0-5.7 0L5.5 13.3a4 4 0 0 0 5.7 5.7l1.4-1.4" />
  </svg>
);

export const IconArrowDown = (props) => (
  <svg {...base(props)}>
    <path d="M12 4v15M6 13l6 6 6-6" />
  </svg>
);

export const IconCheck = (props) => (
  <svg {...base(props)}>
    <path d="m5 12.5 4.2 4L19 6.5" />
  </svg>
);

export const IconAlert = (props) => (
  <svg {...base(props)}>
    <path d="M12 3.5 21 20H3L12 3.5Z" />
    <path d="M12 9v5M12 17.2v.1" />
  </svg>
);

export const IconMenu = (props) => (
  <svg {...base(props)}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);

export const IconLogout = (props) => (
  <svg {...base(props)}>
    <path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H9M15 8l4 4-4 4M9 12h10" />
  </svg>
);

export const IconEdit = (props) => (
  <svg {...base(props)}>
    <path d="M4 20h4l11-11a2.1 2.1 0 0 0-3-3L5 17l-1 3Z" />
    <path d="m13.5 6.5 4 4" />
  </svg>
);

export const IconTrash = (props) => (
  <svg {...base(props)}>
    <path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v5M14 11v5" />
  </svg>
);

export const IconShield = (props) => (
  <svg {...base(props)}>
    <path d="M12 3 20 6v5.5c0 4.5-3.2 7.9-8 9.5-4.8-1.6-8-5-8-9.5V6l8-3Z" />
    <path d="m8.5 12 2.3 2.3 4.7-4.8" />
  </svg>
);

export const IconCrown = (props) => (
  <svg {...base(props)}>
    <path d="M4 8l4 3 4-6 4 6 4-3-2 10H6L4 8Z" />
    <path d="M6 21h12" />
  </svg>
);

export const IconCopy = (props) => (
  <svg {...base(props)}>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
  </svg>
);

export const IconChevronDown = (props) => (
  <svg {...base(props)}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);

export const IconDoor = (props) => (
  <svg {...base(props)}>
    <path d="M5 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17M3 21h18M12 12.5v.1" />
  </svg>
);

export const IconSpark = (props) => (
  <svg {...base(props)}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
  </svg>
);
