import { describe, expect, it } from 'vitest'
import { getHomeScrollSteps } from '../../src/lib/homeScroll'

describe('home navigation scroll steps', () => {
  it.each([
    { currentScroll: 18000, targetScroll: 0, start: 600 },
    { currentScroll: 0, targetScroll: 18000, start: 17400 },
  ])('limits distant scrolling toward $targetScroll to 600px', ({ currentScroll, targetScroll, start }) => {
    expect(getHomeScrollSteps({ currentScroll, targetScroll, windowHeight: 900, animate: true })).toEqual([
      { top: start, behavior: 'instant' },
      { top: targetScroll, behavior: 'smooth' },
    ])
  })

  it('scales the animated distance down for a short viewport', () => {
    expect(getHomeScrollSteps({ currentScroll: 10000, targetScroll: 80, windowHeight: 400, animate: true })).toEqual([
      { top: 380, behavior: 'instant' },
      { top: 80, behavior: 'smooth' },
    ])
  })

  it.each([0, 1, 450, 600])('keeps a nearby %ipx trip in a single native scroll', (targetScroll) => {
    expect(getHomeScrollSteps({ currentScroll: 0, targetScroll, windowHeight: 800, animate: true })).toEqual([
      { top: targetScroll, behavior: targetScroll === 0 ? 'instant' : 'smooth' },
    ])
  })

  it('goes directly to the final position when motion is disabled', () => {
    expect(getHomeScrollSteps({ currentScroll: 18000, targetScroll: 80, windowHeight: 900, animate: false })).toEqual([
      { top: 80, behavior: 'instant' },
    ])
  })

  it('keeps the intermediate step between the current and clamped final positions', () => {
    for (const [currentScroll, targetScroll] of [[0, 18000], [18000, 0], [950, 18000], [18000, 950]]) {
      const steps = getHomeScrollSteps({ currentScroll, targetScroll, windowHeight: 900, animate: true })
      for (const step of steps) {
        expect(step.top).toBeGreaterThanOrEqual(Math.min(currentScroll, targetScroll))
        expect(step.top).toBeLessThanOrEqual(Math.max(currentScroll, targetScroll))
      }
    }
  })
})
