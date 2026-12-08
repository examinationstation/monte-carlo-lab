export { PathFan, quantilesToCsv, pathCloudXY, buildFanFigure, FAN_GROUPS } from './PathFan'
export type { PathFanProps } from './PathFan'
export { SimChart, OutcomeHistogram } from './sim'
export { makeSampleFan } from './fixtures'
export type { FanProps } from './fixtures'
export { usePlotly, detectWebGL, plotConfig, PLOT_CONFIG, setSceneCamera, loadPlotly } from './usePlotly'
export type { PlotSpec, UsePlotly } from './usePlotly'
export {
  plotBaseLayout, readThemeTokens, useThemeVersion, useThemeTokens, withAlpha, lerpColor, contrastRatio, readableOn,
  sceneLayout, sequentialScale, divergingScale, surfaceLighting, CAMERA_PRESETS,
} from './plotTheme'
export type { ThemeTokens, CameraPreset } from './plotTheme'
export { buildTerrain, terrainFigure, terrainSummary, TerrainChart, useAutoOrbit } from './terrain'
export type { Terrain, TerrainOptions } from './terrain'

export { VolFan, volFanFigure, volFanCsv } from './VolFan'
export type { VolFanProps } from './VolFan'
export { RegimeChart, regimeFigure, regimeCsv, regimeColor, stateSegment } from './RegimeChart'
export type { RegimeChartProps } from './RegimeChart'
export { AssetFans, miniFanFigure, assetFansCsv } from './AssetFans'
export type { AssetFansProps, AssetFan } from './AssetFans'
export { CorrelationHeatmap, correlationFigure, correlationCsv } from './CorrelationHeatmap'
export type { CorrelationHeatmapProps } from './CorrelationHeatmap'
export { DiagnosticsTable, annualise, diagnosticRows, diagnosticsCsv } from './DiagnosticsTable'
export type { DiagnosticsTableProps } from './DiagnosticsTable'
export { PlotFrame, fanXRange, cellAnnotations, ALIGNED_MARGIN, downloadText, rowsToCsv } from './common'

