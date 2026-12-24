"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, ViewTransition, useEffect, useState, useSyncExternalStore } from "react";
import { Bell, Camera, Compass, Mail, Search, WalletCards, type LucideIcon } from "lucide-react";
import { FaceOffIcon } from "@/components/face-off/icon";
import { Logo } from "@/components/logo";
import { useSocial } from "@/components/social-provider";
import { AccountDeletedToast } from "@/components/account-deleted-toast";
import { OfflineBanner } from "@/components/offline-banner";
import { GuestAccount } from "@/components/guest-account";
import { JoinBar } from "@/components/join-bar";
import { NavMotion } from "@/components/nav-motion";
import { NavPendingSkeleton } from "@/components/nav-pending-skeleton";
import { StartupError, StartupNotice } from "@/components/startup-error";
import { useOnboardingBusy } from "@/components/onboarding/use-onboarding";
import { preloadOnHint, sessionHinted } from "@/lib/auth/session-hint";
import { afterFirstIdle } from "@/lib/ui/idle";
import { keepTabsWarm, warmsTab } from "@/lib/ui/warm-tabs";
import { haptic } from "@/lib/ios/haptics";
import { isNativeApp } from "@/lib/ios/platform";
import { useKeyboardOpen } from "@/lib/ui/use-keyboard-inset";
import { lazyPart } from "@/lib/ui/lazy-part";
import {
  isAuthPage,
  isChromelessPath,
  isFullScreenPath,
  isInvitePage,
  isJoinBarPage,
  loadingShellFor,
  shouldShowJoinBar,
} from "@/lib/auth/guest-paths";
import { clearLogoutHome, logoutHomePending } from "@/lib/auth/logout-home";
import { requiresAccount, seedsViewer } from "@/lib/auth/route-access";
import { getSupabaseConfig } from "@/lib/supabase/client";
import { startupFallback } from "@/lib/startup/boot";
import { listenForInstallPrompt } from "@/lib/pwa/install-prompt";
import { loginPath, pathWithQuery } from "@/lib/auth/safe-next";
import type { TourTarget } from "@/lib/onboarding/first-run";
import type { Profile } from "@/lib/social/types";
import {
  addCardSheetOpen,
  closeAddCardSheet,
  subscribeAddCardSheet,
} from "@/lib/cards/add-card-sheet";
import { BOTTOM_NAV, SCAN_TAB_HREF, type BottomNavTab } from "@/lib/ui/bottom-nav";
import {
  activeTabAction,
  isCurrentTabScreen,
  keepsBrowserTabGesture,
  requestPageRefresh,
} from "@/lib/ui/pull-refresh";

/** The skeleton for an account page before the session loads. Its own chunk: no page waits on it. */
const PendingRouteSkeleton = lazyPart<{ pathname: string }>(() =>
  import("@/components/pending-route-skeleton").then((mod) => mod.PendingRouteSkeleton),
);


/*
 * The signed-in chrome loads in its own chunks. Signed-out Home renders none
 * of it, so it never downloads it. A visitor's header slot (Log in) is the
 * small static GuestAccount, so public pages draw the same on the server.
 */
const AccountMenu = lazyPart(() => import("@/components/side-menu").then((mod) => mod.AccountMenu), AccountSlot);
const CreateMenu = lazyPart(() => import("@/components/create-menu").then((mod) => mod.CreateMenu));
const AddCardSheet = lazyPart(() => import("@/components/add-card/add-card-sheet").then((mod) => mod.AddCardSheet), null, {
  name: "add-card-sheet",
});
const FirstRunSetup = lazyPart(() => import("@/components/onboarding/first-run-setup").then((mod) => mod.FirstRunSetup));
const YoureIn = lazyPart(() => import("@/components/onboarding/youre-in").then((mod) => mod.YoureIn));
const CoachTour = lazyPart(() => import("@/components/onboarding/coach-tour").then((mod) => mod.CoachTour));
const BadgeRevealGate = lazyPart(() => import("@/components/badges/badge-reveal").then((mod) => mod.BadgeRevealGate));
const PushManager = lazyPart(() => import("@/components/push/push-manager").then((mod) => mod.PushManager));
const NativePushManager = lazyPart(() =>
  import("@/components/native/native-push-manager").then((mod) => mod.NativePushManager),
);

/**
 * Push (worker, soft-ask, badge, notification taps) for a signed-in reader.
 * Its chunk loads only after the first idle moment, never for visitors.
 * Never in the iOS app: WKWebView has no web push, and app push is its own task.
 */
function PushAfterIdle({ user }: { user: Profile }) {
  const [idle, setIdle] = useState(false);
  useEffect(() => (isNativeApp() ? undefined : afterFirstIdle(() => setIdle(true))), []);
  return idle ? <PushManager user={user} /> : null;
}

/**
 * The iPhone app's push (APNs soft-ask, token refresh, flush after actions).
 * Only inside the app, signed in, after the first idle moment. Web visitors
 * never load its chunk.
 */
function NativePushAfterIdle({ user }: { user: Profile }) {
  const [idle, setIdle] = useState(false);
  useEffect(() => (isNativeApp() ? afterFirstIdle(() => setIdle(true)) : undefined), []);
  return idle ? <NativePushManager user={user} /> : null;
}

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The avatar's room while the menu's chunk loads. */
function AccountSlot() {
  return <span aria-hidden className="h-11 w-11" />;
}

// A session cookie means the chrome is coming: fetch what the first signed-in
// frame draws now, while the page hydrates and the snapshot loads. The
// onboarding overlays wait for the first idle moment so they don't compete
// with the feed for the main thread.
if (sessionHinted()) {
  // A screen the server drew already has its first frame. Its menus wait for
  // the first idle moment, so they don't compete with that paint.
  const preloadMenus = () => {
    for (const part of [AccountMenu, CreateMenu]) void part.preload().catch(() => {});
  };
  if (preloadOnHint()) preloadMenus();
  else afterFirstIdle(preloadMenus);
  afterFirstIdle(() => {
    for (const part of [FirstRunSetup, YoureIn, CoachTour, BadgeRevealGate]) void part.preload().catch(() => {});
    // The Add card sheet draws on the first tap of Add card, with no wait for its chunk.
    void AddCardSheet.preload().catch(() => {});
  });
}

const TAB_ICONS = {
  "/": Compass,
  "/face-off": FaceOffIcon,
  "/scan": Camera,
  "/collection": WalletCards,
  "/messages": Mail,
} as Record<BottomNavTab["href"], LucideIcon>;

/** Coach-mark anchors for the quick tour. Home has none. */
const TAB_TOUR: Partial<Record<BottomNavTab["href"], TourTarget>> = {
  "/face-off": "face-off",
  "/scan": "add-card",
  "/collection": "collection",
  "/messages": "messages",
};

function withIcons(tabs: readonly BottomNavTab[]) {
  return tabs.map((tab) => ({
    href: tab.href,
    label: tab.label,
    icon: TAB_ICONS[tab.href],
    tour: TAB_TOUR[tab.href],
  }));
}

const TABS = withIcons(BOTTOM_NAV);

function profileUsernameFromPath(pathname: string): string | null {
  if (!pathname.startsWith("/u/")) return null;
  const segment = pathname.split("/")[2];
  return segment ? decodeURIComponent(segment) : null;
}

function isActive(pathname: string, href: string, user: Profile | null) {
  if (href === "/") return pathname === "/";
  if (href === "/profile") {
    if (pathname.startsWith("/profile")) return true;
    const routeUsername = profileUsernameFromPath(pathname);
    if (!routeUsername || !user) return false;
    return routeUsername.toLowerCase() === user.username.toLowerCase();
  }
  if (href === "/collection") {
    const addingCard = pathname === "/cards/new" || pathname.startsWith("/cards/new/");
    return (
      !addingCard &&
      (pathname.startsWith("/collection") ||
        pathname.startsWith("/portfolio") ||
        pathname.startsWith("/cards"))
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The Add card sheet, drawn while open. Mounted for the whole app, so every Add card button opens it. */
function AddCardSheetSlot() {
  const open = useSyncExternalStore(subscribeAddCardSheet, addCardSheetOpen, () => false);
  return open ? <AddCardSheet onClose={closeAddCardSheet} /> : null;
}

/**
 * The page column. Keyed by route so each page change slides or fades
 * (see globals.css). The keyed transition is this component's only child.
 */
function PageFrame({
  pathname,
  className,
  children,
}: {
  pathname: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <ViewTransition key={pathname} enter="page-in" exit="page-out" default="none">
      <main
        data-page=""
        className={`relative mx-auto min-h-[calc(100dvh-3.5rem-env(safe-area-inset-top))] w-full px-4 py-5 ${className}`}
      >
        {children}
      </main>
    </ViewTransition>
  );
}

/** The header's bottom hairline. A shadow, so it never adds to the 52px row. */
const HEADER_HAIRLINE = "shadow-[inset_0_-1px_0_rgba(228,228,231,0.8)] dark:shadow-[inset_0_-1px_0_rgba(255,255,255,0.1)]";

function Shell({
  children,
  unreadCount,
  unreadMessageCount,
  status,
  user,
  showNav,
  showJoin,
  showLogin,
  reserveJoin = false,
  attachedTabs = false,
  chromeless = false,
  pending = false,
  notice = null,
}: {
  children: React.ReactNode;
  unreadCount: number;
  unreadMessageCount: number;
  status: string | null;
  user: Profile | null;
  showNav: boolean;
  showJoin: boolean;
  /** Signed-out visitors get Log in at the top left once the session is known. */
  showLogin: boolean;
  /** Keep the join bar's room while the session loads, so its arrival moves nothing. */
  reserveJoin?: boolean;
  /** Home: the For You / Following tabs sit flush under the header and carry its hairline. */
  attachedTabs?: boolean;
  /** The composer: a full-screen sheet with no header, tabs, create menu or join bar. */
  chromeless?: boolean;
  /**
   * Drawn before the snapshot: CSS keeps it hidden unless the page read its
   * viewer on the server ([data-seeded-viewer], see globals.css).
   */
  pending?: boolean;
  /** Shown under the header in place of the status line: start-up failed, with Try again. */
  notice?: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { mode } = useSocial();
  const onboardingBusy = useOnboardingBusy();
  /** Typing: the tab bar and the Post button step aside so the field sits on the keys. */
  const keyboardOpen = useKeyboardOpen();
  const tabs = TABS;
  /** Collection and Face-off need a wider desktop column; feed/timeline stay max-w-lg. */
  const wideMain =
    pathname.startsWith("/collection") || pathname.startsWith("/portfolio") || pathname.startsWith("/face-off");
  const mainMax = wideMain ? "max-w-5xl" : "max-w-lg";
  /** The Catalog feed fills the screen: nothing of the app's own sits over it. */
  const fullScreen = isFullScreenPath(pathname);
  const mainPad = chromeless
    ? ""
    : showNav
      ? "pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-[calc(10rem+env(safe-area-inset-bottom))]"
      : showJoin || reserveJoin
        ? "pb-[calc(5.25rem+env(safe-area-inset-bottom))]"
        : "pb-[max(1.5rem,env(safe-area-inset-bottom))]";

  /*
   * The current tab is brighter. A tap brightens it at once, before the new
   * page arrives; the tap is forgotten as soon as the path changes.
   */
  const [tapped, setTapped] = useState<{ href: BottomNavTab["href"]; from: string } | null>(null);
  if (tapped && tapped.from !== pathname) setTapped(null);
  const brightHref = tapped?.href ?? tabs.find((tab) => isActive(pathname, tab.href, user))?.href ?? null;

  /** A tap on the tab (or the logo) for the screen you are on: scroll to the top, or refresh when already there. */
  const onTabClick = (event: React.MouseEvent<HTMLAnchorElement>, href: BottomNavTab["href"]) => {
    if (
      keepsBrowserTabGesture({
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
      })
    ) {
      return;
    }
    if (!isCurrentTabScreen(pathname, href, user?.username ?? null)) {
      haptic("select");
      if (tabs.some((tab) => tab.href === href)) setTapped({ href, from: pathname });
      return;
    }
    event.preventDefault();
    const top = window.scrollY || document.documentElement.scrollTop || 0;
    const action = activeTabAction({ onThisScreen: true, scrollTop: top });
    if (action === "scroll-top") {
      window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
      return;
    }
    if (!requestPageRefresh()) router.refresh();
  };

  return (
    <div
      data-pending-shell={pending ? "" : undefined}
      className="min-h-full bg-[var(--background)] text-[var(--foreground)]"
    >
      {!chromeless ? (
        <header
          style={{ viewTransitionName: "app-header" }}
          data-app-chrome=""
          data-attached-tabs={attachedTabs ? "" : undefined}
          className={`glass sticky top-0 z-20 bg-[var(--chrome-bg)] pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150 ${
            attachedTabs ? "" : HEADER_HAIRLINE
          }`}>
          <div className="mx-auto grid h-[3.25rem] max-w-lg grid-cols-[1fr_auto_1fr] items-center px-4">
            <div className="flex items-center justify-self-start">
              {user ? <AccountMenu user={user} showLogin={showLogin} /> : <GuestAccount showLogin={showLogin} />}
            </div>
            <Link
              href="/"
              aria-label="Slabhold home"
              onClick={(event) => onTabClick(event, "/")}
              className="grid h-11 w-11 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-violet-600 focus-visible:outline-none"
            >
              <Logo className="h-8 w-8" />
            </Link>
            {showNav ? (
              <div className="flex items-center gap-1 justify-self-end">
                <Link
                  href="/notifications"
                  aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
                  aria-current={pathname === "/notifications" ? "page" : undefined}
                  className={`hit-44 tap relative grid h-9 w-9 place-items-center rounded-full ${
                    pathname === "/notifications"
                      ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                      : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/10"
                  }`}
                >
                  <Bell className="h-5 w-5" />
                  {unreadCount > 0 ? (
                    <span className="absolute top-0 right-0 grid h-4 min-w-4 place-items-center rounded-full bg-violet-600 px-1 text-11 font-semibold leading-none text-white">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  ) : null}
                </Link>
                <Link
                  href="/search"
                  aria-label="Search"
                  aria-current={pathname === "/search" ? "page" : undefined}
                  className={`hit-44 tap grid h-9 w-9 place-items-center rounded-full ${
                    pathname === "/search"
                      ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                      : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/10"
                  }`}
                >
                  <Search className="h-5 w-5" />
                </Link>
              </div>
            ) : (
              <span aria-hidden />
            )}
          </div>
          <OfflineBanner />
        </header>
      ) : null}
      {notice}
      {!notice && status ? (
        <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-950 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100">
          {status}
        </p>
      ) : null}
      <PageFrame pathname={pathname} className={`${mainMax} ${mainPad}`}>
        {children}
      </PageFrame>
      <NavMotion ownUsername={user?.username ?? null} />
      <NavPendingSkeleton />
      {showNav && !chromeless && !fullScreen ? (
        <nav
          style={{ viewTransitionName: "app-nav" }}
          data-app-chrome=""
          data-keyboard-hides=""
          data-keyboard-open={keyboardOpen ? "" : undefined}
          aria-hidden={keyboardOpen ? true : undefined}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-[var(--background)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] dark:border-zinc-800 dark:bg-black">
          <div className="mx-auto flex h-[var(--tabbar-h)] max-w-lg items-stretch px-1">
            {tabs.map((tab) => {
              const active = isActive(pathname, tab.href, user);
              const Icon = tab.icon;
              if (tab.href === SCAN_TAB_HREF) {
                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    prefetch={warmsTab(tab.href) ? false : undefined}
                    onClick={(event) => onTabClick(event, tab.href)}
                    data-tour={tab.tour}
                    aria-label="Scan"
                    aria-current={active ? "page" : undefined}
                    className="hit-44 tap relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 text-[min(0.6875rem,13px)] font-medium leading-none text-[#5B21B6] dark:text-violet-200"
                  >
                    <span className="-mt-4 grid h-12 w-12 place-items-center rounded-full bg-violet-600 text-white shadow-[0_1px_3px_rgba(0,0,0,0.3)] ring-1 ring-white/20">
                      <Camera className="h-[22px] w-[22px]" />
                    </span>
                    Scan
                  </Link>
                );
              }
              const bright = tab.href === brightHref;
              const messageBadge = tab.href === "/messages" ? unreadMessageCount : 0;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  prefetch={warmsTab(tab.href) ? false : undefined}
                  onClick={(event) => onTabClick(event, tab.href)}
                  data-tour={tab.tour}
                  aria-label={
                    messageBadge > 0 ? `Messages, ${messageBadge} unread` : tab.label
                  }
                  aria-current={active ? "page" : undefined}
                  className={`hit-44 tap relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-0.5 text-[min(0.6875rem,13px)] font-medium leading-none ${
                    bright ? "text-zinc-950 dark:text-white" : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  <span className="relative">
                    <Icon className="h-5 w-5" />
                    {messageBadge > 0 ? (
                      <span className="absolute -top-1.5 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#7C3AED] px-1 text-11 font-semibold leading-none text-white">
                        {messageBadge > 9 ? "9+" : messageBadge}
                      </span>
                    ) : null}
                  </span>
                  {tab.label}
                </Link>
              );
            })}
          </div>
        </nav>
      ) : null}
      {showJoin && !chromeless && !fullScreen ? <JoinBar /> : null}
      {showNav && !chromeless && !fullScreen ? (
        <div data-keyboard-hides="" data-keyboard-open={keyboardOpen ? "" : undefined} aria-hidden={keyboardOpen ? true : undefined}>
          <CreateMenu key={pathname} />
        </div>
      ) : null}
      <AddCardSheetSlot />
      {user ? <FirstRunSetup /> : null}
      {user ? <YoureIn username={user.username} /> : null}
      {user ? <CoachTour userId={user.id} /> : null}
      {user && mode === "supabase" && !onboardingBusy ? (
        <BadgeRevealGate userId={user.id} username={user.username} />
      ) : null}
      {user ? <PushAfterIdle key={user.id} user={user} /> : null}
      {user && mode === "supabase" ? <NativePushAfterIdle key={user.id} user={user} /> : null}
    </div>
  );
}

function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[var(--background)] text-[var(--foreground)]">
      <main className="relative mx-auto w-full max-w-lg px-6 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
        {children}
      </main>
    </div>
  );
}

function GuestGate() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[var(--background)]" />}>
      <GuestRedirect />
    </Suspense>
  );
}

function GuestRedirect() {
  const pathname = usePathname() || "/";
  const search = useSearchParams().toString();
  const path = pathWithQuery(pathname, search);
  const router = useRouter();

  useEffect(() => {
    if (logoutHomePending()) {
      router.replace("/");
      return;
    }
    router.replace(loginPath(path));
  }, [path, router]);

  return <div className="min-h-dvh bg-[var(--background)]" />;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const { unreadCount, unreadMessageCount, ready, user, status, startupFailed, retryStartup } = useSocial();
  const chromeless = isChromelessPath(pathname);
  const router = useRouter();

  // The tabs a tap would wait on are fetched once the start-up reads are done.
  // Asked again on each new screen: the router leaves out the page you are on.
  const showsTabs = ready && Boolean(user);
  useEffect(() => (showsTabs ? keepTabsWarm(router) : undefined), [pathname, router, showsTabs]);

  useEffect(() => {
    if (!user && pathname === "/") clearLogoutHome();
  }, [user, pathname]);

  // The snapshot says nobody is signed in: drop a stale session hint.
  useEffect(() => {
    if (ready && !user) delete document.documentElement.dataset.session;
  }, [ready, user]);

  // Chrome can offer its install prompt before the Add to Home Screen step is up.
  useEffect(() => {
    listenForInstallPrompt();
  }, []);

  if (!ready) {
    const loading = loadingShellFor(pathname);
    const seeded = getSupabaseConfig().configured && seedsViewer(pathname);
    // Start-up failed or ran out of time: never leave a blank screen.
    const fallback = startupFailed ? startupFallback({ loading, seeded, signedIn: Boolean(user) }) : null;
    if (fallback === "screen") {
      return (
        <>
          <AccountDeletedToast />
          <StartupError onRetry={retryStartup} />
        </>
      );
    }
    const notice = fallback === "notice" ? <StartupNotice onRetry={retryStartup} /> : null;
    const plainShell = (
      <>
        <AccountDeletedToast />
        <Shell
          unreadCount={0}
          unreadMessageCount={0}
          status={null}
          user={null}
          showNav={false}
          showJoin={false}
          showLogin={false}
          reserveJoin={loading === "shell" && isJoinBarPage(pathname)}
          chromeless={chromeless}
          notice={notice}
        >
          {children}
        </Shell>
      </>
    );
    if (loading === "plain" || loading === "chromeless") return plainShell;
    // Leaving a cold post page reloads the site snapshot. Keep the header and
    // tabs up, with the page's own loading state in the main column. Checked
    // before the signed-out paths so a known reader never sees guest chrome.
    if (user) {
      return (
        <>
          <AccountDeletedToast />
          <Shell
            unreadCount={unreadCount}
            unreadMessageCount={unreadMessageCount}
            status={status}
            user={user}
            showNav
            showJoin={false}
            showLogin={false}
            attachedTabs={pathname === "/"}
            chromeless={chromeless}
            notice={notice}
          >
            {children}
          </Shell>
        </>
      );
    }
    // Home, Collection and a card page read their viewer on the server, so
    // they draw signed in from the server HTML: the same shell the snapshot
    // brings, so the page under it never remounts. Without that read (a
    // visitor, a stale cookie) CSS hides it and these stay blank as before.
    if (seeded) {
      return (
        <>
          <AccountDeletedToast />
          <Shell
            unreadCount={0}
            unreadMessageCount={0}
            status={null}
            user={null}
            showNav
            showJoin={false}
            showLogin={false}
            attachedTabs={pathname === "/"}
            chromeless={chromeless}
            pending
          >
            {children}
          </Shell>
        </>
      );
    }
    // Public pages draw at once: the server HTML and each page's own
    // skeleton. Nav or the join bar and Log in follow with the snapshot.
    if (loading === "shell") return plainShell;
    // Home draws its landing page itself, hidden by CSS while a session
    // cookie says someone is signed in (see lib/auth/session-hint.ts).
    if (loading === "bare") {
      return (
        <>
          <AccountDeletedToast />
          {children}
        </>
      );
    }
    return (
      <>
        <AccountDeletedToast />
        {requiresAccount(pathname) ? <PendingRouteSkeleton pathname={pathname} /> : null}
        <div data-pending-blank="" className="min-h-dvh bg-[var(--background)]" />
      </>
    );
  }

  // Home renders the landing page itself (HomeGate), with the founder showcase
  // the server already loaded. No header or tabs around it.
  if (!user && pathname === "/") {
    return (
      <>
        <AccountDeletedToast />
        {children}
      </>
    );
  }

  if (!user && isInvitePage(pathname)) {
    return (
      <>
        <AccountDeletedToast />
        {children}
      </>
    );
  }

  if (!user && isAuthPage(pathname)) {
    return (
      <>
        <AccountDeletedToast />
        <AuthLayout>{children}</AuthLayout>
      </>
    );
  }

  if (!user && requiresAccount(pathname)) {
    return (
      <>
        <AccountDeletedToast />
        <GuestGate />
      </>
    );
  }

  const showNav = Boolean(user);
  const showJoin = shouldShowJoinBar(showNav, pathname);

  return (
    <>
      <AccountDeletedToast />
      <Shell
        unreadCount={unreadCount}
        unreadMessageCount={unreadMessageCount}
        status={status}
        user={user}
        showNav={showNav}
        showJoin={showJoin}
        showLogin={!user}
        attachedTabs={pathname === "/"}
        chromeless={chromeless}
      >
        {children}
      </Shell>
    </>
  );
}
