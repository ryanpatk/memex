import { lazy, Suspense } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import RootRoute from "./RootRoute.tsx";
import SignInPage from "../pages/auth/SignInPage.tsx";
import SignUpPage from "../pages/auth/SignUpPage.tsx";
import StreamPage from "../pages/StreamPage.tsx";
import TasksPage from "../pages/TasksPage.tsx";
import NotFoundPage from "../pages/404Page.tsx";
import AuthProtectedRoute from "./AuthProtectedRoute.tsx";
import HomeRedirect from "./HomeRedirect.tsx";
import LegacyModuleRedirect, { DecksRedirect, JournalRedirect, ReadRedirect, SpaceRedirect, SpacesRedirect } from "./LegacyModuleRedirect.tsx";
import OAuthLanding from "./OAuthLanding.tsx";
import MemexShell from "../components/MemexShell.tsx";
import Providers from "../Providers.tsx";
import RouteError from "./RouteError.tsx";
import InboxPage from "../pages/InboxPage.tsx";
import DecksPage from "../pages/DecksPage.tsx";
import { DECKS_PATH, EVERYTHING_PATH, INBOX_PATH, LEGACY_HOME_PATH, LEGACY_JOURNAL_PATH, LEGACY_LIBRARY_PATH, READ_PATH, SHARED_DECK_PATH, TO_READ_ALIAS_PATH, TASKS_PATH } from "../constants/modules.ts";

// The component kit: its own chunk (and stylesheet), never part of the app
const StyleguidePage = lazy(() => import("../pages/StyleguidePage.tsx"));
// A shared deck (/d/:token): public, its own small chunk, outside Providers
// (no session, no query cache, nothing signed in is read)
const SharedDeckPage = lazy(() => import("../pages/SharedDeckPage.tsx"));

// The design lab (design/explorations/): /lab and /lab/<direction>, in dev
// with made-up data only. `import.meta.env.DEV` is false in a build, so the
// routes, the pages and their styles are dropped from it.
const labRoutes: RouteObject[] =
  import.meta.env.DEV && import.meta.env.VITE_MEMEX_FIXTURES
    ? [
        { path: "/lab", lazy: async () => ({ Component: (await import("../lab/LabPages.tsx")).LabIndex }) },
        { path: "/lab/round-2/:view", lazy: async () => ({ Component: (await import("../lab/Round2Mocks.tsx")).LabRound2View }) },
        { path: "/lab/round-3/controls", lazy: async () => ({ Component: (await import("../lab/round4/ControlsBefore.tsx")).ControlsBefore }) },
        { path: "/lab/round-3/:view", lazy: async () => ({ Component: (await import("../lab/round3/Workspace.tsx")).Workspace }) },
        { path: "/lab/round-4/controls", lazy: async () => ({ Component: (await import("../lab/round4/Controls.tsx")).Controls }) },
        { path: "/lab/round-4/:view", lazy: async () => ({ Component: (await import("../lab/round4/Workspace.tsx")).Workspace }) },
        { path: "/lab/garden", lazy: async () => ({ Component: (await import("../lab/garden/GardenLab.tsx")).GardenLab }) },
        { path: "/lab/speed-instrument", lazy: async () => ({ Component: (await import("../lab/speed-instrument/LabInstrument.tsx")).LabInstrument }) },
        { path: "/lab/speed-combined", lazy: async () => ({ Component: (await import("../lab/speed-combined/LabCombined.tsx")).LabCombined }) },
        { path: "/lab/speed-combined/bg", lazy: async () => ({ Component: (await import("../lab/speed-combined/Backgrounds.tsx")).Backgrounds }) },
        { path: "/lab/:direction", lazy: async () => ({ Component: (await import("../lab/LabPages.tsx")).LabDirection }) },
      ]
    : [];

const router = createBrowserRouter([
  // I recommend you reflect the routes here in the pages folder
  {
    path: "/",
    element: <Providers />,
    // A render error anywhere shows a calm panel with Reload, not a blank page
    errorElement: <RouteError />,
    children: [
      // `/`: Everything when signed in (home), sign-in otherwise
      {
        path: "/",
        element: <RootRoute />,
        errorElement: <RouteError />,
      },
      {
        path: "/auth/sign-in",
        element: <SignInPage />,
      },
      {
        path: "/auth/sign-up",
        element: <SignUpPage />,
      },
      // Auth Protected routes: signed out → /auth/sign-in?next=<requested page>
      {
        path: "/",
        element: <AuthProtectedRoute />,
        children: [
          // The shell: the top bar (Everything, Decks, To-Read, Pinned, Inbox, account) over the page
          {
            element: <MemexShell />,
            errorElement: <RouteError />,
            children: [
              {
                // A page that fails keeps the top bar: the panel fills the main column
                errorElement: <RouteError variant="panel" />,
                children: [
                  {
                    // Everything: every card, searchable, in four layouts (the Timeline is what the Journal became)
                    path: EVERYTHING_PATH,
                    element: <StreamPage />,
                  },
                  {
                    path: TASKS_PATH,
                    element: <TasksPage />,
                  },
                  {
                    // The Inbox: agent proposals and filing suggestions
                    path: INBOX_PATH,
                    element: <InboxPage />,
                  },
                  {
                    // A deck's page (docs/decks.md); every deck is in Everything's deck strip
                    path: `${DECKS_PATH}/:deckId`,
                    element: <DecksPage />,
                  },
                ],
              },
            ],
          },
          // Former routes → Everything (src/router/redirects.ts), query carried along
          {
            // Hypergarden's one layout: the Decks page is Everything's deck strip
            path: DECKS_PATH,
            element: <DecksRedirect />,
          },
          {
            // To-Read retired (2026-12-23): its old addresses land on Everything
            path: READ_PATH,
            element: <ReadRedirect />,
          },
          {
            path: TO_READ_ALIAS_PATH,
            element: <ReadRedirect />,
          },
          {
            path: LEGACY_HOME_PATH,
            element: <HomeRedirect />,
          },
          {
            path: LEGACY_LIBRARY_PATH,
            element: <LegacyModuleRedirect />,
          },
          {
            path: LEGACY_JOURNAL_PATH,
            element: <JournalRedirect />,
          },
          {
            // Spaces folded into decks (Milestone A): a space's address goes to its deck
            path: "/spaces/:spaceId",
            element: <SpaceRedirect />,
          },
          {
            path: "/links",
            element: <LegacyModuleRedirect type="link" />,
          },
          {
            path: "/notes",
            element: <LegacyModuleRedirect type="note" />,
          },
          {
            path: "/spaces",
            element: <SpacesRedirect />,
          },
          // Design-system reference page — deliberately outside the shell
          // and not linked from in-app navigation
          {
            path: "/styleguide",
            element: (
              <Suspense fallback={null}>
                <StyleguidePage />
              </Suspense>
            ),
          },
          // GitHub OAuth returns here; continues to the page sign-in started from
          {
            path: "/dashboard",
            element: <OAuthLanding />,
          },
          // The original template's project page and test page: retired with
          // the classic look (tag classic-design-final), so old links land on
          // Everything
          {
            path: "/project/:projectId",
            element: <LegacyModuleRedirect />,
          },
          {
            path: "/protected",
            element: <LegacyModuleRedirect />,
          },
        ],
      },
    ],
  },
  {
    // Public: a deck's private read-only share link. No Providers, no auth
    path: SHARED_DECK_PATH,
    element: (
      <Suspense fallback={null}>
        <SharedDeckPage />
      </Suspense>
    ),
  },
  ...labRoutes,
  {
    path: "*",
    element: <NotFoundPage />,
  },
]);

export default router;
