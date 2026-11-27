import { createContext, useContext } from 'react'
import type { ViewId } from '../views/meta'

/** The id of the view that renders the current subtree (set by the view host). Gallery capture reads it. */
export const ViewIdContext = createContext<ViewId>('home')

export const useCurrentViewId = (): ViewId => useContext(ViewIdContext)
