import { Navigate, useLocation } from 'react-router-dom';
import { JOURNAL_PATH } from '../constants/modules';
import { isPhone } from '../utils/phone';
import LegacyModuleRedirect from './LegacyModuleRedirect';

/**
 * `/home`: where the installed app opens (site.webmanifest's start_url; a
 * home-screen icon keeps the address it was added with, so this is decided
 * here rather than there). On a phone that's the Journal; on a desktop, and
 * for an old link with a query (`/home?link=<id>`), Cards. Nothing remembers
 * the last tab: the phone bringing the app back keeps whatever page it was
 * on, and only a fresh start comes through here.
 */
const HomeRedirect = () => {
  const { search } = useLocation();
  return isPhone() && !search ? <Navigate to={JOURNAL_PATH} replace /> : <LegacyModuleRedirect />;
};

export default HomeRedirect;
