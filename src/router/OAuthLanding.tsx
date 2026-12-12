import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { clearRememberedNextPath, readRememberedNextPath } from "../utils/authRedirect";
import { landingPath } from "./landing";

/**
 * `/dashboard`: where GitHub OAuth returns (the URL allow-listed in Supabase
 * Auth). Continues to the page the sign-in started from, else the landing
 * page (the Journal on a phone, the Decks on a desktop; landing.ts).
 */
const OAuthLanding = () => {
  const next = landingPath(readRememberedNextPath());
  useEffect(() => clearRememberedNextPath(), []);
  return <Navigate to={next} replace />;
};

export default OAuthLanding;
