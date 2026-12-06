interface HomeScrollInput {
  currentScroll: number
  targetScroll: number
  windowHeight: number
  animate: boolean
}

export function getHomeScrollSteps({
  currentScroll,
  targetScroll,
  windowHeight,
  animate,
}: HomeScrollInput): ScrollToOptions[] {
  if (!animate || Math.abs(targetScroll - currentScroll) < 1) {
    return [{ top: targetScroll, behavior: 'instant' }]
  }

  // Keep native scrolling, but only animate the destination's last partial viewport.
  // Traversing every group makes distant navigation slow and repaints intervening cards.
  const maxTravel = Math.min(600, Math.max(1, windowHeight * 0.75))
  const distance = targetScroll - currentScroll
  const steps: ScrollToOptions[] = []
  if (Math.abs(distance) > maxTravel) {
    steps.push({ top: targetScroll - Math.sign(distance) * maxTravel, behavior: 'instant' })
  }
  steps.push({ top: targetScroll, behavior: 'smooth' })
  return steps
}
