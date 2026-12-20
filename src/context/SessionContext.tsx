import { createContext, useContext, useEffect, useState } from "react";
import type { AuthSession } from "@memex/core";
import { repository } from "../data/repository";
import { setChangesOwner } from "../data/linkSaves";
import { localCache } from "../data/queryClient";

/**
 * Whose copy of the lists this device shows and keeps (data/localCache.ts).
 * Called the moment a session is read, before React renders with it, so a
 * page's first read finds that account's copy already on its way in.
 */
const showCopyOf = (session: AuthSession | null) => localCache.setOwner(session?.user.id ?? null);

type SessionContextValue = {
  session: AuthSession | null;
  /** True after initial session is read from storage (avoids flash on protected routes). */
  authHydrated: boolean;
};

const SessionContext = createContext<SessionContextValue | null>(null);

// eslint-disable-next-line react-refresh/only-export-components -- hook colocated with provider for this app
export const useSession = () => {
  const context = useContext(SessionContext);
  if (context === null) {
    throw new Error("useSession must be used within a SessionProvider");
  }
  return context;
};

type Props = { children: React.ReactNode };
export const SessionProvider = ({ children }: Props) => {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authHydrated, setAuthHydrated] = useState(false);
  const userId = session?.user.id ?? null;

  // Changes made here but not sent yet belong to whoever made them
  useEffect(() => setChangesOwner(userId), [userId]);

  useEffect(() => {
    repository.auth
      .getSession()
      .then((s) => {
        showCopyOf(s);
        setSession(s);
        setAuthHydrated(true);
      })
      .catch((error: unknown) => {
        // Reading the stored session failed: carry on signed out rather than render nothing
        console.error("Couldn't read the session:", error);
        setAuthHydrated(true);
      });

    const unsubscribe = repository.auth.onAuthStateChange((s) => {
      showCopyOf(s);
      setSession(s);
      setAuthHydrated(true);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  return (
    <SessionContext.Provider value={{ session, authHydrated }}>
      {children}
    </SessionContext.Provider>
  );
};
