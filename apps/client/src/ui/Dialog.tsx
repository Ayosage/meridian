import { useEffect, useId, useRef, type ReactNode } from 'react'

interface DialogProps {
  title: string
  /** Escape and nothing else calls this; leave it out for a choice the game is waiting on. */
  onClose?: () => void
  testId?: string
  className?: string
  children: ReactNode
}

/** A wooden board over the island: focus moves in, stays in, and goes back where it was. */
export function Dialog({ title, onClose, testId, className = '', children }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus()
    return () => before?.focus?.()
  }, [])

  // On the document, not the panel: a stepper that hits its limit is disabled,
  // the browser drops focus to the page, and the next Tab has to come back in.
  useEffect(() => {
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })
  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') onClose?.()
    if (e.key !== 'Tab') return
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input') ?? [])]
    const edge = e.shiftKey ? items[0] : items.at(-1)
    if (!ref.current?.contains(document.activeElement) || items.length === 0 || document.activeElement === edge || (e.shiftKey && document.activeElement === ref.current)) {
      e.preventDefault()
      ;(e.shiftKey ? items.at(-1) : items[0])?.focus()
    }
  }

  return (
    <div className="modal-backdrop">
      <div ref={ref} className={`modal sign ${className}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-testid={testId}>
        <h2 id={titleId} className="modal-title">{title}</h2>
        {children}
      </div>
    </div>
  )
}
