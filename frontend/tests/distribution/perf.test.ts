import { it, expect } from 'vitest'
import { varCvar } from '../../src/charts/distribution/histMath'
import { distributionFigure } from '../../src/charts/distribution/DistributionChart'
it('VaR/CVaR + shapes figure path is far under 100 ms (60-bin histogram)', () => {
  const edges = Array.from({ length: 61 }, (_, i) => 50 + i * 2)
  const h = { bin_edges: edges, counts: Array.from({ length: 60 }, (_, i) => Math.round(1000 * Math.exp(-((i - 30) ** 2) / 200))) }
  const t0 = performance.now()
  for (let i = 0; i < 100; i++) {
    const v = varCvar(h, 0.8 + i * 0.002, 100)
    distributionFigure({ hist: h, S0: 100, varPrice: v.varPrice, cvarPrice: v.cvarPrice, confidence: 0.9 })
  }
  const per = (performance.now() - t0) / 100
  console.log('per-input maths+figure ms', per.toFixed(3))
  expect(per).toBeLessThan(20)
})
