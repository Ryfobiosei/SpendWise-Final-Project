import React from 'react'

// Shared by native vectors and the pre-rendered compatibility assets.
export const ICON_NAMES = [
  'overview',
  'activity',
  'budgets',
  'wallet',
  'insights',
  'chart',
  'more',
  'goals',
  'recurring',
  'reports',
  'categories',
  'settings',
  'plus',
  'minus',
  'arrow-up-right',
  'arrow-down-left',
  'arrow-right',
  'arrow-left',
  'arrow-up',
  'arrow-down',
  'chevron-left',
  'chevron-right',
  'chevron-up',
  'chevron-down',
  'check',
  'close',
  'calendar',
  'mail',
  'sun',
  'moon',
  'eye',
  'eye-off',
  'logout',
  'edit',
  'trash',
  'user',
  'shield',
  'search',
  'download',
  'clock',
  'bell',
  'menu',
  'food',
  'transport',
  'shopping',
  'health',
  'education',
  'gift',
  'entertainment',
  'work',
  'tag',
  'pause',
  'play',
  'info',
  'fallback',
]

export default function IconArtwork({ name, accent, components }) {
  const { Circle, Path, Rect } = components
  switch (name) {
    case 'overview':
      return (
        <>
          <Path d="m3.5 10 7-5.8a2.4 2.4 0 0 1 3 0l7 5.8" />
          <Path fill={accent} d="M5.5 8.5v10A2 2 0 0 0 7.5 20h9a2 2 0 0 0 2-1.5v-10" />
          <Path d="M9.5 20v-6.2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V20" />
        </>
      )
    case 'activity':
      return (
        <>
          <Path d="M5 7.5h13.5m-3.5-3.5 3.5 3.5L15 11M19 16.5H5.5M9 13l-3.5 3.5L9 20" />
        </>
      )
    case 'budgets':
    case 'wallet':
      return (
        <>
          <Path
            d="M19.5 7V5.5A2 2 0 0 0 17.5 3.5h-11a3 3 0 0 0 0 6h13v10a1 1 0 0 1-1 1h-12a3 3 0 0 1-3-3v-11"
            fill={accent}
          />
          <Path d="M20 11.5h-4.5a2 2 0 0 0 0 4H20M6.5 6.5h10" />
          <Circle cx="16" cy="13.5" r=".65" fill="currentColor" stroke="none" />
        </>
      )
    case 'insights':
    case 'chart':
      return (
        <>
          <Rect x="4" y="12" width="3.5" height="8" rx="1.2" fill={accent} />
          <Rect x="10.2" y="8" width="3.5" height="12" rx="1.2" fill={accent} />
          <Rect x="16.5" y="3.5" width="3.5" height="16.5" rx="1.2" fill={accent} />
        </>
      )
    case 'more':
      return (
        <>
          {[5, 12, 19].map((cx) => (
            <Circle key={cx} cx={cx} cy="12" r="1.65" fill={accent} />
          ))}
        </>
      )
    case 'goals':
      return (
        <>
          <Circle cx="11.5" cy="12.5" r="8" fill={accent} />
          <Circle cx="11.5" cy="12.5" r="4" />
          <Path d="m11.5 12.5 8-8M16 4.5h3.5V8" />
        </>
      )
    case 'recurring':
      return (
        <>
          <Path d="M19.7 8a8.2 8.2 0 0 0-13.8-3L3.5 7.5m0-4v4h4M4.3 16a8.2 8.2 0 0 0 13.8 3l2.4-2.5m0 4v-4h-4" />
        </>
      )
    case 'reports':
      return (
        <>
          <Rect x="5" y="3.5" width="14" height="17" rx="2.5" fill={accent} />
          <Path d="M8.5 8h7M8.5 12h7m-7 4h4" />
        </>
      )
    case 'categories':
      return (
        <>
          <Rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.8" fill={accent} />
          <Rect x="3.5" y="14" width="6.5" height="6.5" rx="1.8" fill={accent} />
          <Rect x="14" y="14" width="6.5" height="6.5" rx="1.8" fill={accent} />
          <Path d="m17.25 2.8 4 4-4 4-4-4Z" fill={accent} />
        </>
      )
    case 'settings':
      return (
        <>
          <Path
            d="m10 3.5-.5 2-2 .8-1.8-.5-2 3.4 1.4 1.5v2.6L3.7 15l2 3.4 1.8-.5 2 .8.5 2h4l.5-2 2-.8 1.8.5 2-3.4-1.4-1.7v-2.6l1.4-1.5-2-3.4-1.8.5-2-.8-.5-2Z"
            fill={accent}
          />
          <Circle cx="12" cy="12" r="3" />
        </>
      )
    case 'plus':
      return <Path d="M12 5v14M5 12h14" />
    case 'minus':
      return <Path d="M5 12h14" />
    case 'arrow-up-right':
      return <Path d="m6 18 12-12M7 6h11v11" />
    case 'arrow-down-left':
      return <Path d="M18 6 6 18m0-11v11h11" />
    case 'arrow-right':
      return <Path d="M4 12h16m-6-6 6 6-6 6" />
    case 'arrow-left':
      return <Path d="M20 12H4m6-6-6 6 6 6" />
    case 'arrow-up':
      return <Path d="M12 20V4m-6 6 6-6 6 6" />
    case 'arrow-down':
      return <Path d="M12 4v16m-6-6 6 6 6-6" />
    case 'chevron-left':
      return <Path d="m14.5 5.5-6.5 6.5 6.5 6.5" />
    case 'chevron-right':
      return <Path d="m9.5 5.5 6.5 6.5-6.5 6.5" />
    case 'chevron-up':
      return <Path d="m5.5 15 6.5-6.5 6.5 6.5" />
    case 'chevron-down':
      return <Path d="m5.5 9 6.5 6.5L18.5 9" />
    case 'check':
      return <Path d="m5 12 4.5 4.5L19 7" />
    case 'close':
      return <Path d="m6.5 6.5 11 11m-11 0 11-11" />
    case 'calendar':
      return (
        <>
          <Rect x="3.5" y="5.5" width="17" height="15" rx="2.5" fill={accent} />
          <Path d="M7.5 3.5v4m9-4v4m-13 3h17m-13 4h2m5 0h2" />
        </>
      )
    case 'mail':
      return (
        <>
          <Rect x="3.5" y="5.5" width="17" height="13" rx="2.5" fill={accent} />
          <Path d="m4.5 7 6.2 4.8a2.1 2.1 0 0 0 2.6 0L19.5 7" />
        </>
      )
    case 'sun':
      return (
        <>
          <Circle cx="12" cy="12" r="4" fill={accent} />
          <Path d="M12 2.5V4m0 16v1.5M2.5 12H4m16 0h1.5M5.3 5.3l1.1 1.1m11.2 11.2 1.1 1.1M5.3 18.7l1.1-1.1M17.6 6.4l1.1-1.1" />
        </>
      )
    case 'moon':
      return <Path d="M20.5 13.3A8.7 8.7 0 0 1 10.7 3.5a8.7 8.7 0 1 0 9.8 9.8Z" fill={accent} />
    case 'eye':
      return (
        <>
          <Path d="M2.5 12s3.3-6 9.5-6 9.5 6 9.5 6-3.3 6-9.5 6-9.5-6-9.5-6Z" />
          <Circle cx="12" cy="12" r="2.6" />
        </>
      )
    case 'eye-off':
      return (
        <>
          <Path d="M9.3 6.4A11.2 11.2 0 0 1 12 6c6.2 0 9.5 6 9.5 6a17.8 17.8 0 0 1-2.7 3.2M6 7.7A18 18 0 0 0 2.5 12s3.3 6 9.5 6a11 11 0 0 0 4.2-.8M10.2 10.2a2.6 2.6 0 0 0 3.6 3.6M3.5 3.5l17 17" />
        </>
      )
    case 'logout':
      return (
        <>
          <Path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3m6-13 5 5-5 5M9 12h11" />
        </>
      )
    case 'edit':
      return (
        <>
          <Path d="m14.5 5.5 4 4M4 20l4.5-1 12-12a1.4 1.4 0 0 0 0-2l-1.5-1.5a1.4 1.4 0 0 0-2 0L5 15.5Z" />
        </>
      )
    case 'trash':
      return (
        <>
          <Path d="M3.5 6.5h17M9 6.5v-3h6v3m-10 0 1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M10 10v6.5m4-6.5v6.5" />
        </>
      )
    case 'user':
      return (
        <>
          <Circle cx="12" cy="8" r="3.5" fill={accent} />
          <Path d="M4.5 20v-1.5a7.5 7.5 0 0 1 15 0V20" />
        </>
      )
    case 'shield':
      return (
        <>
          <Path
            d="m12 3 7.5 3v5.3c0 4.2-3.3 7.3-7.5 9.7-4.2-2.4-7.5-5.5-7.5-9.7V6Z"
            fill={accent}
          />
          <Path d="m8.5 12 2.5 2.5 4.5-5" />
        </>
      )
    case 'search':
      return (
        <>
          <Circle cx="10.5" cy="10.5" r="6.5" />
          <Path d="m15.5 15.5 4.8 4.8" />
        </>
      )
    case 'download':
      return <Path d="M12 3.5v11m-4-4 4 4 4-4M4.5 16v4h15v-4" />
    case 'clock':
      return (
        <>
          <Circle cx="12" cy="12" r="8.5" fill={accent} />
          <Path d="M12 7v5l3.5 2" />
        </>
      )
    case 'bell':
      return (
        <>
          <Path d="M5 16.5h14l-2-3V9a5 5 0 0 0-10 0v4.5Zm5 3h4M12 2.5V4" fill={accent} />
        </>
      )
    case 'menu':
      return <Path d="M4 6.5h16M4 12h16M4 17.5h16" />
    case 'food':
      return (
        <>
          <Path d="M5 3.5v6a2.5 2.5 0 0 0 5 0v-6m-2.5 0v17m11 0v-17c-3.5 2-5 7-1 8.5h1" />
        </>
      )
    case 'transport':
      return (
        <>
          <Path d="m5 9 1.5-4h11L19 9m-14 0h14a1.5 1.5 0 0 1 1.5 1.5V17h-17v-6.5A1.5 1.5 0 0 1 5 9ZM5 17v3m14-3v3" />
          <Path d="M7 13h1m8 0h1" />
        </>
      )
    case 'shopping':
      return (
        <>
          <Path d="M5 7.5h14l1 13H4Zm3.5 0v-1a3.5 3.5 0 0 1 7 0v1" fill={accent} />
        </>
      )
    case 'health':
      return (
        <>
          <Path d="M9 3.5h6V9h5.5v6H15v5.5H9V15H3.5V9H9Z" fill={accent} />
        </>
      )
    case 'education':
      return (
        <>
          <Path d="m2.5 8.5 9.5-5 9.5 5-9.5 5Zm4 2.2V17c3.7 2.7 7.3 2.7 11 0v-6.3m4-2.2V16" />
        </>
      )
    case 'gift':
      return (
        <>
          <Rect x="3.5" y="8.5" width="17" height="4" rx="1" />
          <Path d="M5 12.5v8h14v-8M12 8.5v12m0-12H8a2.5 2.5 0 1 1 2.5-2.5Zm0 0h4a2.5 2.5 0 1 0-2.5-2.5Z" />
        </>
      )
    case 'entertainment':
      return (
        <>
          <Rect x="3.5" y="5.5" width="17" height="13" rx="3" fill={accent} />
          <Path d="m10 9 5 3-5 3Z" />
        </>
      )
    case 'work':
      return (
        <>
          <Rect x="3.5" y="7.5" width="17" height="13" rx="2.5" fill={accent} />
          <Path d="M8 7.5v-4h8v4m-12.5 5a21.5 21.5 0 0 0 17 0M12 12v3" />
        </>
      )
    case 'tag':
      return (
        <>
          <Path d="M3.5 4h8l9 9-8 8-9-9Z" fill={accent} />
          <Circle cx="8" cy="8.5" r="1" />
        </>
      )
    case 'pause':
      return (
        <>
          <Path d="M8 5v14m8-14v14" />
        </>
      )
    case 'play':
      return <Path d="m8 4.5 12 7.5L8 19.5Z" fill={accent} />
    case 'info':
      return (
        <>
          <Circle cx="12" cy="12" r="8.5" />
          <Path d="M12 10.5v6" />
          <Circle cx="12" cy="7.4" r=".7" fill="currentColor" stroke="none" />
        </>
      )
    default:
      return (
        <>
          <Circle cx="12" cy="12" r="8" fill={accent} />
          <Path d="M8 12h8m-4-4v8" />
        </>
      )
  }
}
