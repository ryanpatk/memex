import { Navigate, useLocation } from 'react-router-dom';
import { everythingTarget } from './redirects';

/**
 * `/home`: where the installed app opens (site.webmanifest's start_url; a
 * home-screen icon keeps the address it was added with, so this is decided
 * here rather than there). Everything, on every device, with any query an
 * old link carried (`/home?link=<id>`). Nothing remembers the last tab: the
 * phone bringing the app back keeps whatever page it was on, and only a
 * fresh start comes through here.
 */
const HomeRedirect = () => {
  const { search } = useLocation();
  return <Navigate to={everythingTarget(search)} replace />;
};

export default HomeRedirect;
