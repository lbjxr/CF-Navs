function isInHiddenOrInertSubtree(element: HTMLElement): boolean {
  let current: HTMLElement | null = element
  while (current) {
    if (current.hidden || current.inert || current.getAttribute('aria-hidden') === 'true') return true
    current = current.parentElement
  }
  return false
}

/** Open a conditionally mounted dialog in the browser's modal top layer. */
export function mountNativeModal(node: HTMLDialogElement, returnFocusTo?: HTMLElement | null) {
  const activeElement = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null
  const previousActiveElement = returnFocusTo?.isConnected ? returnFocusTo : activeElement
  node.showModal()

  return {
    destroy() {
      if (node.open) node.close()
      if (previousActiveElement?.isConnected) {
        // Let the browser finish removing the dialog from the top layer before
        // restoring focus. Chromium can otherwise apply its own fallback to
        // BODY after an immediately removed dialog and overwrite this focus.
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!previousActiveElement.isConnected || isInHiddenOrInertSubtree(previousActiveElement)) return

            const activeElement = document.activeElement
            const focusStillBelongsToClosedDialog = activeElement instanceof Node && node.contains(activeElement)
            const focusWasTaken = activeElement instanceof HTMLElement && !isInHiddenOrInertSubtree(activeElement) &&
              !focusStillBelongsToClosedDialog &&
              activeElement !== document.body &&
              activeElement !== document.documentElement &&
              activeElement !== node &&
              activeElement !== previousActiveElement
            const anotherModalOwnsFocus = Array.from(document.querySelectorAll<HTMLElement>(
              'dialog[open], [role="dialog"][aria-modal="true"]',
            )).some((dialog) => dialog !== node &&
              !isInHiddenOrInertSubtree(dialog) &&
              !dialog.contains(previousActiveElement))
            if (focusWasTaken || anotherModalOwnsFocus) return

            previousActiveElement.focus({ preventScroll: true })
          })
        })
      }
    },
  }
}

/** Let an open native dialog own keyboard events that reach background listeners. */
export function isKeyboardEventFromOpenDialog(event: KeyboardEvent): boolean {
  if (event.composedPath().some((target) => target instanceof HTMLDialogElement && target.open)) return true
  const activeElement = document.activeElement
  return activeElement instanceof Node && Array.from(document.querySelectorAll('dialog[open]'))
    .some((dialog) => dialog.contains(activeElement))
}
