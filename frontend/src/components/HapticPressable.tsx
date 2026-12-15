import { isNativeShell } from '../lib/haptics'
import { useEnabled } from '../lib/preferences'
import type { HTMLAttributes, MouseEvent, PointerEvent, ReactNode } from 'react'

interface HapticPressableProps extends Omit<HTMLAttributes<HTMLLabelElement>, 'onClick'> {
  /** Accessible name of the action. */
  label: string
  onPress?: (event: MouseEvent<HTMLInputElement>) => void
  onPressStart?: (event: PointerEvent<HTMLInputElement>) => void
  onPressEnd?: (event: PointerEvent<HTMLInputElement>) => void
  children?: ReactNode
}

// React does not know the `switch` attribute yet; spread it as a plain string attribute.
// Not in the native shell: there the Taptic Engine is called directly and a switch tick would double it.
// Not when vibration is off in Settings: a plain checkbox gives no tick.
const switchOn = { switch: '' } as Record<string, string>

/**
 * A pressable area that gives the iOS system haptic tick on tap.
 * An invisible native switch covers the area, so the real finger toggles it (the only way iOS 26.5+
 * lets a web page produce a haptic). The tick comes when the finger is lifted, like any click.
 */
export function HapticPressable({ label, onPress, onPressStart, onPressEnd, children, className = '', ...rest }: HapticPressableProps) {
  const haptics = useEnabled('haptics')
  const switchAttribute = haptics && !isNativeShell ? switchOn : {}
  return (
    <label className={className || 'relative block'} {...rest}>
      {children}
      <input
        type="checkbox"
        role="button"
        aria-label={label}
        {...switchAttribute}
        onClick={onPress}
        onPointerDown={onPressStart}
        onPointerUp={onPressEnd}
        onPointerLeave={onPressEnd}
        onPointerCancel={onPressEnd}
        onContextMenu={(event) => event.preventDefault()}
        className="absolute inset-0 z-10 m-0 size-full cursor-pointer touch-none opacity-0 select-none"
      />
    </label>
  )
}
