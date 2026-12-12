import { Navigate, useLocation } from 'react-router-dom';
import { DECKS_PATH, JOURNAL_PATH } from '../constants/modules';
import { isPhone } from '../utils/phone';
import LegacyModuleRedirect from './LegacyModuleRedirect';

/**
 * `/home`: where the installed app opens (site.webmanifest's start_url; a
 * home-screen icon keeps the address it was added with, so this is decided
 * here rather than there). On a phone that's the Journal; on a desktop, the
 * Decks (Milestone 1, docs/decks.md; the space last chosen there). An old
 * link with a query (`/home?link=<id>`) still goes to Cards. Nothing
 * remembers the last tab: the phone bringing the app back keeps whatever
 * page it was on, and only a fresh start comes through here.
 */
const HomeRedirect = () => {
  const { search } = useLocation();
  if (search) return <LegacyModuleRedirect />;
  return <Navigate to={isPhone() ? JOURNAL_PATH : DECKS_PATH} replace />;
};

export default HomeRedirect;
