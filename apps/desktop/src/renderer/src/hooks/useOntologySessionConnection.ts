import { useEffect } from 'react'
import type { OntologySession } from '../ontology/mainline-session'

/** Connects an OntologySession for OntologyMainlinePage and detaches on teardown. */
export function useOntologySessionConnection(session: OntologySession): void {
  useEffect(() => session.connectForPage(), [session])
}
