declare module 'plotly.js-dist-min' {
  // Minimal, deliberately loose typings: the figure objects are built in plain TS
  // and Plotly validates them at runtime.
  export type PlotlyHTMLElement = HTMLElement
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Figure = any
  export function react(
    root: HTMLElement,
    data: Figure[],
    layout?: Figure,
    config?: Figure,
  ): Promise<HTMLElement>
  export function restyle(
    root: HTMLElement,
    update: Figure,
    traces?: number | number[],
  ): Promise<HTMLElement>
  export function relayout(root: HTMLElement, update: Figure): Promise<HTMLElement>
  export function purge(root: HTMLElement): void
  export function downloadImage(root: HTMLElement, opts: Figure): Promise<string>
  export const Plots: { resize(root: HTMLElement): Promise<unknown> | void }
  const Plotly: {
    react: typeof react
    restyle: typeof restyle
    relayout: typeof relayout
    purge: typeof purge
    downloadImage: typeof downloadImage
    Plots: typeof Plots
  }
  export default Plotly
}
