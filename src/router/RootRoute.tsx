import { Navigate, useLocation } from "react-router-dom";
import { useSession } from "../context/SessionContext";
import { SIGN_IN_PATH } from "../utils/authRedirect";
import { rootTarget } from "./redirects";

/** `/`: Everything for a signed-in user (memex's home), sign-in otherwise. The Journal that lived here is Everything's Timeline. */
const RootRoute = () => {
  const { session, authHydrated } = useSession();
  const { search } = useLocation();
  if (!authHydrated) return null;
  if (!session) return <Navigate to={SIGN_IN_PATH} replace />;
  return <Navigate to={rootTarget(search)} replace />;
};

export default RootRoute;
