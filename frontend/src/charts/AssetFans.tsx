import { Download } from 'lucide-react'
import { IconButton } from '../components/Button'
﻿import { usePlotly, type PlotSpec } from './usePlotly'
import { plotBaseLayout, readThemeTokens, useThemeVersion, withAlpha, type ThemeTokens } from './plotTheme'
import { PlotFrame, bandTraces, downloadText, rowsToCsv, sortQuantileKeys } from './common'
import type { components } from '../api/types'

export type AssetFan = components['schemas']['AssetFan']

export interface AssetFansProps {
  assets: AssetFan[]
  portfolio?: AssetFan | null
  futureDates: string[]
  height?: number
}

export function miniFanFigure(fan: AssetFan, dates: string[], highlight = false): PlotSpec | null {
  if (!Object.values(fan.quantiles).some((v) => v.length > 0)) return null
  const t: ThemeTokens = readThemeTokens()
  if (highlight) t.accent = t.c[0]
  const base = plotBaseLayout(t)
  return {
    data: bandTraces(dates, fan.quantiles, t, 1, ',.2f'),
    layout: {
      ...base,
      autosize: true,
      hovermode: 'x unified',
      showlegend: false,
      margin: { l: 56, r: 16, t: 32, b: 32 },
      title: { text: fan.name, font: { color: t.text, size: 13 }, x: 0.03, xanchor: 'left' },
      xaxis: { ...base.xaxis, type: 'date', hoverformat: '%d %B %Y' },
      yaxis: { ...base.yaxis, gridcolor: withAlpha(t.text, 0.08), tickformat: ',.3~s' },
      uirevision: fan.name,
    },
  }
}

export function assetFansCsv(fans: { name: string; quantiles: Record<string, number[]> }[], dates: string[]): string {
  const keys = sortQuantileKeys([...new Set(fans.flatMap((f) => Object.keys(f.quantiles)))])
  const rows: unknown[][] = [['asset', 'date', ...keys]]
  for (const f of fans) dates.forEach((d, i) => rows.push([f.name, d, ...keys.map((k) => f.quantiles[k]?.[i])]))
  return rowsToCsv(rows)
}

function MiniFan({ fan, dates, height, highlight }: { fan: AssetFan; dates: string[]; height: number; highlight?: boolean }) {
  const themeVersion = useThemeVersion()
  const fig = miniFanFigure(fan, dates, highlight)
  const { ref } = usePlotly(() => miniFanFigure(fan, dates, highlight), [fan, dates, highlight, themeVersion])
  return (
    <div className="glass" style={{ padding: 4, minWidth: 0 }} data-testid="asset-mini" aria-label={`${fan.name} fan`}>
      <PlotFrame
        plotRef={ref}
        height={height}
        hasData={fig !== null}
        emptyText={`${fan.name}: no data to draw`}
        pngName={`fan-${fan.name}`}
        csv={() => assetFansCsv([fan], dates)}
        csvName={`fan-${fan.name}.csv`}
      />
    </div>
  )
}

/** Small multiples: one mini fan per asset plus the portfolio. Max 2 columns, 1 on narrow screens. */
export function AssetFans({ assets, portfolio, futureDates, height = 220 }: AssetFansProps) {
  const all = [...assets, ...(portfolio ? [portfolio] : [])]
  if (all.length === 0) {
    return (
      <div data-testid="asset-fans-empty" style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-dim)' }}>
        No multi-asset simulation yet
      </div>
    )
  }
  return (
    <div data-testid="asset-fans">
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '2px 8px' }}>
        <IconButton icon={Download} size="sm" label="Export all CSV" tip="Download every asset fan as a CSV file" onClick={() => downloadText(assetFansCsv(all, futureDates), 'asset-fans.csv')} />
      </div>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(max(300px, calc((100% - 12px) / 2)), 1fr))' }}>
        {all.map((f, i) => (
          <MiniFan key={`${f.name}-${i}`} fan={f} dates={futureDates} height={height} highlight={!!portfolio && f === portfolio} />
        ))}
      </div>
    </div>
  )
}

