import { Segmented } from '../../components'

export type MobileTab = 'inputs' | 'results'

/** Phone only: switches the page between the inputs and the results so the results can sit above the fold. */
export function MobileSwitch({ value, onChange }: { value: MobileTab; onChange: (v: MobileTab) => void }) {
  return (
    <div data-testid="mobile-switch" className="min-w-0">
      <Segmented<MobileTab>
        label="Page section"
        value={value}
        onChange={onChange}
        options={[
          { value: 'inputs', label: 'Inputs' },
          { value: 'results', label: 'Results' },
        ]}
      />
    </div>
  )
}
