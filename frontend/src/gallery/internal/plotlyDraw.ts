/** The Plotly calls the gallery needs (the shared typings only declare `react`). */
export interface PlotlyDraw {
  newPlot(el: HTMLElement, data: unknown[], layout: Record<string, unknown>, config: Record<string, unknown>): Promise<HTMLElement>
  toImage(el: HTMLElement, opts: Record<string, unknown>): Promise<string>
  downloadImage(el: HTMLElement, opts: Record<string, unknown>): Promise<string>
  purge(el: HTMLElement): void
}

export const asDraw = (P: unknown): PlotlyDraw => P as PlotlyDraw
