import { motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'

interface RevealProps {
  children: ReactNode
  /** Position in a group: later items come in a little later. */
  index?: number
  className?: string
  as?: 'div' | 'li' | 'section'
}

/** Rises into place the first time it scrolls into view. */
export function Reveal({ children, index = 0, className, as = 'div' }: RevealProps) {
  const reduceMotion = useReducedMotion()
  const Component = motion[as]
  return (
    <Component
      className={className}
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, margin: '0px 0px -40px 0px' }}
      transition={{ duration: reduceMotion ? 0.2 : 0.5, ease: [0.23, 1, 0.32, 1], delay: Math.min(index, 8) * 0.05 }}
    >
      {children}
    </Component>
  )
}
