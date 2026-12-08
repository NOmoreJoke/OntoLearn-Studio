import type { JSX } from 'react'

export type V3IconName =
  | 'table'
  | 'key'
  | 'link'
  | 'shield'
  | 'search'
  | 'bolt'
  | 'bot'
  | 'book'
  | 'undo'
  | 'upload'
  | 'download'
  | 'check'
  | 'alert'
  | 'close'
  | 'spark'
  | 'graph'
  | 'arrow-right'

interface V3IconProps {
  name: V3IconName
  size?: number
  className?: string
}

export function V3Icon({ name, size = 16, className }: V3IconProps): JSX.Element {
  const shared = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
  }

  switch (name) {
    case 'table':
      return (
        <svg {...shared}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <line x1="3" y1="10" x2="21" y2="10" />
          <line x1="9" y1="10" x2="9" y2="20" />
          <line x1="15" y1="10" x2="15" y2="20" />
        </svg>
      )
    case 'key':
      return (
        <svg {...shared}>
          <circle cx="7.5" cy="15.5" r="4" />
          <path d="M10.5 12.5 20 3" />
          <path d="M16 7l3 3" />
        </svg>
      )
    case 'link':
      return (
        <svg {...shared}>
          <path d="M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11 4.93" />
          <path d="M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07L13 19.07" />
        </svg>
      )
    case 'shield':
      return (
        <svg {...shared}>
          <path d="M12 3 4 6v6c0 5 3.4 8.6 8 9.8 4.6-1.2 8-4.8 8-9.8V6l-8-3z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      )
    case 'search':
      return (
        <svg {...shared}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      )
    case 'bolt':
      return (
        <svg {...shared}>
          <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      )
    case 'bot':
      return (
        <svg {...shared}>
          <rect x="4" y="7" width="16" height="12" rx="3" />
          <line x1="12" y1="3" x2="12" y2="7" />
          <circle cx="9" cy="13" r="1" />
          <circle cx="15" cy="13" r="1" />
          <line x1="9" y1="16" x2="15" y2="16" />
        </svg>
      )
    case 'book':
      return (
        <svg {...shared}>
          <path d="M4 5a2 2 0 0 1 2-2h5v17H6a2 2 0 0 0-2 2V5z" />
          <path d="M20 5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2V5z" />
        </svg>
      )
    case 'undo':
      return (
        <svg {...shared}>
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
        </svg>
      )
    case 'upload':
      return (
        <svg {...shared}>
          <path d="M12 15V4" />
          <path d="m7 9 5-5 5 5" />
          <path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
        </svg>
      )
    case 'download':
      return (
        <svg {...shared}>
          <path d="M12 4v11" />
          <path d="m7 10 5 5 5-5" />
          <path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
        </svg>
      )
    case 'check':
      return (
        <svg {...shared}>
          <circle cx="12" cy="12" r="9" />
          <path d="m8.5 12.5 2.5 2.5 4.5-5" />
        </svg>
      )
    case 'alert':
      return (
        <svg {...shared}>
          <path d="M12 3 2.5 20h19L12 3z" />
          <line x1="12" y1="10" x2="12" y2="14" />
          <circle cx="12" cy="17.5" r="0.5" />
        </svg>
      )
    case 'close':
      return (
        <svg {...shared}>
          <line x1="6" y1="6" x2="18" y2="18" />
          <line x1="18" y1="6" x2="6" y2="18" />
        </svg>
      )
    case 'spark':
      return (
        <svg {...shared}>
          <path d="m12 3 1.8 4.8L19 9.5l-4.5 2.6L16 17l-4-2.8L8 17l1.5-4.9L5 9.5l5.2-1.7L12 3z" />
        </svg>
      )
    case 'graph':
      return (
        <svg {...shared}>
          <circle cx="6" cy="6" r="2.5" />
          <circle cx="18" cy="6" r="2.5" />
          <circle cx="12" cy="18" r="2.5" />
          <line x1="8.2" y1="7.3" x2="15.8" y2="7.3" />
          <line x1="7.2" y1="8.2" x2="10.8" y2="15.8" />
          <line x1="16.8" y1="8.2" x2="13.2" y2="15.8" />
        </svg>
      )
    case 'arrow-right':
      return (
        <svg {...shared}>
          <line x1="4" y1="12" x2="19" y2="12" />
          <path d="m14 7 5 5-5 5" />
        </svg>
      )
  }
}
