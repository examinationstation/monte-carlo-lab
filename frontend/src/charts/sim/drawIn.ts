let drawInInTest = false

/** Tests only: play the draw in although MODE is "test" (it is skipped there so snapshots stay exact). */
export function setDrawInInTest(on: boolean): void {
  drawInInTest = on
}

export const drawInEnabledInTest = (): boolean => drawInInTest
