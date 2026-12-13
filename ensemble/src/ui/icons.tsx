import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function Svg({ size = 24, children, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...rest}>
      {children}
    </svg>
  )
}

export const MenuIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.8 5.5h16.4M3.8 12h16.4M3.8 18.5h8" />
  </Svg>
)

export const ChatIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.8c4.6 0 8.2 3.2 8.2 7.4s-3.6 7.4-8.2 7.4c-1.1 0-2.2-.2-3.2-.5L4.6 19.6l1.2-3.6c-1.3-1.3-2-2.9-2-4.8 0-4.2 3.6-7.4 8.2-7.4Z" />
    <path d="M8 11.6c1-1.2 2-1.2 3 0s2 1.2 3 0 1.6-.9 2.2-.2" />
  </Svg>
)

export const TasksIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m3.8 6.4 1.6 1.6 2.8-3" />
    <path d="m3.8 13.4 1.6 1.6 2.8-3" />
    <path d="M11.5 6.6h8.7M11.5 13.6h8.7M6 19.2h14.2" />
  </Svg>
)

export const MakeIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M13 3.8H6.6a1.8 1.8 0 0 0-1.8 1.8v12.8a1.8 1.8 0 0 0 1.8 1.8h3" />
    <path d="M9 9.4h6M12 6.4v6" />
    <path d="m19.6 12.6-6.8 6.8-2.6.6.6-2.6 6.8-6.8a1.4 1.4 0 0 1 2 2Z" />
  </Svg>
)

export const VoiceIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 10.5v3M7.2 8v8M10.4 5v14M13.6 8.5v7M16.8 6.5v11M20 10.5v3" />
  </Svg>
)

export const HandIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 12.5V6.8a1.4 1.4 0 0 1 2.8 0v4.7M10.8 11V5.4a1.4 1.4 0 0 1 2.8 0V11M13.6 11V6.6a1.4 1.4 0 0 1 2.8 0v6.2" />
    <path d="M16.4 10.2a1.4 1.4 0 0 1 2.8 0v3.6a6.2 6.2 0 0 1-6.2 6.2h-.6a6 6 0 0 1-4.6-2.2L5 14.6a1.4 1.4 0 0 1 2.1-1.8L8 13.8" />
  </Svg>
)

export const SpinnerIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4.5a7.5 7.5 0 1 0 7.5 7.5" />
  </Svg>
)

export const CheckIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5.5 12.5 4 4 9-9" />
  </Svg>
)
