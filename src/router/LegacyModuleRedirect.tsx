import { Navigate, useLocation, useParams } from 'react-router-dom';
import type { ItemType } from '@memex/core';
import { deckSpaceId } from '@memex/core';
import { DECKS_PANE_PATH } from '../constants/modules';
import { useDecks } from '../hooks/useDecks';
import { everythingTarget, journalTarget, paneTarget, spaceTarget } from './redirects';

interface LegacyModuleRedirectProps {
  /** Type to preselect in Everything (omit to land on all of it). */
  type?: ItemType;
}

/**
 * Old routes (/library, /home, /links, /notes, /project/:id, /protected)
 * land on Everything, with the type preselected for the per-type ones.
 * Query parameters (a `?note=<id>` or `?link=<id>` deep link, filters, the
 * layout) are carried along.
 */
const LegacyModuleRedirect = ({ type }: LegacyModuleRedirectProps) => {
  const location = useLocation();
  return <Navigate to={everythingTarget(location.search, type)} replace />;
};

/** `/journal`: Everything's Timeline. */
export const JournalRedirect = () => {
  const { search } = useLocation();
  return <Navigate to={journalTarget(search)} replace />;
};

/** `/spaces`: spaces folded into decks. */
export const SpacesRedirect = () => <Navigate to={DECKS_PANE_PATH} replace />;

/** `/decks`: the Decks page became the deck strip in Everything. */
export const DecksRedirect = () => {
  const { search } = useLocation();
  return <Navigate to={paneTarget(search, 'decks')} replace />;
};

/** `/read`: the To-Read reading list, in Everything. */
export const ReadRedirect = () => {
  const { search } = useLocation();
  return <Navigate to={paneTarget(search, 'read')} replace />;
};

/** `/spaces/:id`: the deck made from that space (once decks have loaded), else what's filed there. */
export const SpaceRedirect = () => {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const { search } = useLocation();
  const { data: decks } = useDecks();
  if (!decks) return null;
  const deck = decks.find((candidate) => deckSpaceId(candidate) === spaceId);
  return <Navigate to={spaceTarget(spaceId, search, deck?.id ?? null)} replace />;
};

export default LegacyModuleRedirect;
