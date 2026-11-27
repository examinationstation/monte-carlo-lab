import { usePlotly, type PlotSpec } from '../usePlotly'
import { useThemeVersion } from '../plotTheme'
import { PlotFrame } from '../common'
import {
  compareFigure, meanBandFigure, seCsv, seFigure, seedCsv, seedFigure,
  type ConvPoint, type NamedSeries, type SeedMetric,
} from './figures'

function Frame({ build, deps, height, empty, label, testId, png, csv, csvName }: {
  build: () => PlotSpec | null
  deps: readonly unknown[]
  height: number
  empty: string
  label: string
  testId: string
  png: string
  csv?: () => string
  csvName?: string
}) {
  const themeVersion = useThemeVersion()
  const fig = build()
  const { ref } = usePlotly(build, [...deps, themeVersion])
  return (
    <div role="img" aria-label={label}>
      <PlotFrame plotRef={ref} height={height} hasData={fig !== null} emptyText={empty} testId={testId} pngName={png} csv={csv} csvName={csvName} />
    </div>
  )
}

export function SeChart({ points, height = 340 }: { points: ConvPoint[]; height?: number }) {
  return (
    <Frame
      build={() => seFigure(points)} deps={[points]} height={height} empty="No convergence data"
      label="Plot with logarithmic axes of the standard error of the mean terminal price against the number of paths, with a one over root n reference line"
      testId="se-chart" png="std-error-vs-n" csv={() => seCsv(points)} csvName="std-error-vs-n.csv"
    />
  )
}

export function MeanBandChart({ points, height = 340 }: { points: ConvPoint[]; height?: number }) {
  return (
    <Frame
      build={() => meanBandFigure(points)} deps={[points]} height={height} empty="No convergence data"
      label="Mean terminal price with a two standard error band against number of paths"
      testId="mean-band-chart" png="mean-band-vs-n" csv={() => seCsv(points)} csvName="mean-vs-n.csv"
    />
  )
}

export function CompareChart({ series, height = 320 }: { series: NamedSeries[]; height?: number }) {
  return (
    <Frame
      build={() => compareFigure(series)} deps={[series]} height={height} empty="Run the comparison"
      label="Plot with logarithmic axes of standard error against the number of paths for pseudo random, antithetic and quasi Monte Carlo runs"
      testId="compare-chart" png="qmc-vs-mc"
      csv={() => seCsv(series[0]?.points ?? [])} csvName="qmc-vs-mc.csv"
    />
  )
}

export function SeedChart({ seeds, metrics, height = 340 }: { seeds: number[]; metrics: SeedMetric[]; height?: number }) {
  return (
    <Frame
      build={() => seedFigure(metrics)} deps={[metrics]} height={height} empty="Run the seed sweep"
      label="Box plots with every point of the mean terminal price, Value at Risk at 95 percent and the chance of a gain across random seeds"
      testId="seed-chart" png="seed-stability" csv={() => seedCsv(seeds, metrics)} csvName="seed-stability.csv"
    />
  )
}
