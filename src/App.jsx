import { groupBrands, unlockedSlots } from './models/brands.js';
import { useState, useEffect, useRef, useCallback, Fragment } from 'react';
import { lazyPage, preloadPagesWhenIdle } from './utils/lazyPage.jsx';
import AutoAdvancePicker, { AutoAdvanceDialog } from './components/AutoAdvancePicker.jsx';
import { loadAutoAdvanceMin, saveAutoAdvanceMin, normalizeAutoAdvanceMin, nextDueAt, autoAdvanceLabel } from './utils/autoAdvance.js';
import WeekCountdown from './components/WeekCountdown.jsx';
import { createPortal } from 'react-dom';
import { useGame } from './store/GameContext.jsx';
import { ToastProvider, useToast } from './components/ToastSystem.jsx';
import { ConfirmProvider } from './components/ConfirmModal.jsx';
import WeeklyDebrief from './components/WeeklyDebrief.jsx';
import AwayDigest from './components/AwayDigest.jsx';
import HistoryCard from './components/HistoryCard.jsx';
import SaveLoadModal from './components/SaveLoadModal.jsx';
import { useCloudSignInReturn } from './cloud/useCloudSignInReturn.js';
import { formatMoney, formatGameDate, weekToGameDate } from './utils/simulation.js';
import SetupScreen from './components/SetupScreen.jsx';
import Dashboard from './components/Dashboard.jsx';
import SupportCard, { KOFI_URL } from './components/SupportCard.jsx';
const Fleet = lazyPage(() => import('./components/Fleet.jsx'), 'Fleet');
const Routes = lazyPage(() => import('./components/Routes.jsx'), 'Routes');
const Marketplace = lazyPage(() => import('./components/Marketplace.jsx'), 'Marketplace');
const Finance = lazyPage(() => import('./components/Finance.jsx'), 'Finance');
import { ArrowLeftIcon, BellIcon, ClockIcon, DashboardIcon, RoutesIcon, FleetIcon, MarketIcon, FinanceIcon, CompetitionIcon, PlannerIcon, GateIcon, OperationsIcon, RepIcon, HubIcon, LoyaltyIcon, HandshakeIcon, PlaneIcon, SaveIcon, FolderOpenIcon, AlertIcon, SkullIcon, TrophyIcon, NewsIcon, WrenchIcon, SearchIcon, GlobeIcon, BulbIcon } from './components/Icons.jsx';
import MapShell, { readLayout, writeLayout, MAP_TAB, MAP_PAGES, readInviteOpen, closeInvite, resolveMapPage } from './components/MapShell.jsx';
const HubManagement = lazyPage(() => import('./components/HubManagement.jsx'), 'HubManagement');
const Reputation = lazyPage(() => import('./components/Reputation.jsx'), 'Reputation');
const Competition = lazyPage(() => import('./components/Competition.jsx'), 'Competition');
const Group = lazyPage(() => import('./components/Group.jsx'), 'Group');
const RoutePlanner = lazyPage(() => import('./components/RoutePlanner.jsx'), 'RoutePlanner');
const RouteFinderScreen = lazyPage(() => import('./components/RouteFinderScreen.jsx'), 'RouteFinderScreen');
const Airports = lazyPage(() => import('./components/Airports.jsx'), 'Airports');
import RouteMap from './components/RouteMap.jsx';
const Operations = lazyPage(() => import('./components/Operations.jsx'), 'Operations');
const Charters = lazyPage(() => import('./components/Charters.jsx'), 'Charters');
const Maintenance = lazyPage(() => import('./components/Maintenance.jsx'), 'Maintenance');
const Ancillaries = lazyPage(() => import('./components/Ancillaries.jsx'), 'Ancillaries');
const Loyalty = lazyPage(() => import('./components/Loyalty.jsx'), 'Loyalty');
const Partnerships = lazyPage(() => import('./components/Partnerships.jsx'), 'Partnerships');
const Alliances = lazyPage(() => import('./components/Alliances.jsx'), 'Alliances');
const Wiki = lazyPage(() => import('./components/Wiki.jsx'), 'Wiki');
const Advisor = lazyPage(() => import('./components/Advisor.jsx'), 'Advisor');
const News = lazyPage(() => import('./components/News.jsx'), 'News');
import AirlineLogo from './components/AirlineLogo.jsx';
import OnboardingTour, { TOUR_KEY } from './components/OnboardingTour.jsx';
import BrandingModal from './components/BrandingModal.jsx';
import { BRANDING_OPEN_EVENT } from './utils/openBranding.js';
import { openAlertSettings, tagWeeklyBatch } from './utils/alertPrefs.js';
import { toggleUnits } from './utils/units.js';
import { useUnits } from './hooks/useUnits.js';
import { useNavKeys, reachable, cyclePage, keyHint, classicKey, CLASSIC_KEY_SETTINGS } from './utils/navKeys.js';
import { usePageHistory, useBackKey, BACK_KEY_LABEL } from './utils/pageHistory.js';
import { gameAdBreak } from './utils/ads.js';
import useIsMobile from './hooks/useIsMobile.js';
import useNavFavourites from './hooks/useNavFavourites.js';
import { toggleNavFavourite, NAV_FAVOURITES_LIMIT } from './utils/navFavourites.js';
import HeadwindsPitch from './components/HeadwindsPitch.jsx';
import SandboxBadge from './components/SandboxBadge.jsx';
import TapTips from './components/TapTips.jsx';

// Build stamp — injected by vite.config.js `define`. Guarded so non-Vite contexts
// (e.g. node test harnesses that don't import App) never trip over the globals.
const BUILD_ID = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev';
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
const BUILD_TIME = typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '';

// Show a full-screen interstitial every Nth week advance (never on the first).
const AD_EVERY_N_WEEKS = 3;

// Tailwinds logo (wordmark: tail fin and name; Frederik B., Dec 2026).
// 700×272 artwork.
function TailwindsMark({ size = 22 }) {
  return (
    <img
      src="/tailwinds-wordmark.svg"
      alt="Tailwinds"
      width={Math.round(size * 700 / 272)}
      height={size}
      style={{ flexShrink: 0, display: 'block', objectFit: 'contain' }}
    />
  );
}

// Maturity chip in the top bar. Both games are in open beta by default; a
// Headwinds world can be set to alpha (a testbed — says ALPHA) or live (a
// settled production world — shows NO chip at all) from the admin panel.
export function StageTag({ stage = 'beta' }) {
  if (stage === 'live') return null;
  const alpha = stage === 'alpha';
  return (
    <span
      className="topbar-stage"
      title={alpha
        ? "Alpha world — a testbed for features that aren't finished. Expect rough edges, balance changes and the odd reset."
        : 'Open beta — the game is playable and live, but still changing week to week.'}
      style={{
        fontSize: 9,
        fontWeight: 800,
        letterSpacing: 0.8,
        lineHeight: 1,
        padding: '3px 5px',
        borderRadius: 3,
        textTransform: 'uppercase',
        flexShrink: 0,
        background: alpha ? 'rgba(255,92,92,0.15)' : 'rgba(255,255,255,0.08)',
        color: alpha ? '#ff5c5c' : 'var(--text-dim)',
        border: `1px solid ${alpha ? 'rgba(255,92,92,0.4)' : 'rgba(255,255,255,0.18)'}`,
      }}
    >
      {alpha ? 'Alpha' : 'Beta'}
    </span>
  );
}

function MapIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
      <line x1="8" y1="2" x2="8" y2="18" />
      <line x1="16" y1="6" x2="16" y2="22" />
    </svg>
  );
}

function AllianceIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  );
}

function AncillaryIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <line x1="12" y1="11" x2="12" y2="16" />
    </svg>
  );
}

function HelpIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

const TABS = [
  { id: 'dashboard',   label: 'Dashboard',     Icon: DashboardIcon   },
  { id: 'map',         label: 'Map',           Icon: MapIcon         },
  { id: 'finder',      label: 'Route Finder',  Icon: SearchIcon      },
  { id: 'planner',     label: 'Route Planner', Icon: PlannerIcon     },
  { id: 'routes',      label: 'Routes',        Icon: RoutesIcon      },
  { id: 'fleet',       label: 'Fleet',         Icon: FleetIcon       },
  { id: 'market',      label: 'Market',        Icon: MarketIcon      },
  { id: 'airports',    label: 'Gates',         Icon: GateIcon          },
  { id: 'hubs',        label: 'Hubs',          Icon: HubIcon           },
  { id: 'advisor',     label: 'Advisor',      Icon: BulbIcon          },
  { id: 'charters',    label: 'Charters',     Icon: RoutesIcon        },
  { id: 'operations',  label: 'Operations',   Icon: OperationsIcon    },
  { id: 'maintenance', label: 'Maintenance',  Icon: WrenchIcon       },
  { id: 'ancillaries', label: 'Ancillaries',  Icon: AncillaryIcon     },
  { id: 'reputation',  label: 'Brand',         Icon: RepIcon         },
  { id: 'loyalty',     label: 'Loyalty',       Icon: LoyaltyIcon     },
  { id: 'partners',    label: 'Partnerships',  Icon: HandshakeIcon   },
  { id: 'alliances',   label: 'Alliances',    Icon: AllianceIcon    },
  { id: 'competition', label: 'Competition',  Icon: CompetitionIcon   },
  { id: 'group',       label: 'Group',         Icon: OperationsIcon  },
  { id: 'finance',     label: 'Finance',       Icon: FinanceIcon     },
  { id: 'news',        label: 'News',          Icon: NewsIcon        },
  { id: 'wiki',        label: 'Help',          Icon: HelpIcon        },
];

// Look up a tab's label/Icon by id.
const TABS_BY_ID = Object.fromEntries(TABS.map(t => [t.id, t]));

// Grouped navigation: Dashboard, Finance and Help stay one click away; the rest
// fold into four dropdown groups so the bar fits without cutting anything off.
const NAV_GROUPS = [
  { id: 'dashboard' },
  { id: 'news' },
  { label: 'Network',  Icon: MapIcon,        children: ['map', 'finder', 'planner', 'routes'] },
  { label: 'Fleet',    Icon: FleetIcon,      children: ['fleet', 'market'] },
  { label: 'Airports', Icon: GateIcon,       children: ['airports', 'hubs'] },
  { label: 'Company',  Icon: OperationsIcon, children: ['advisor', 'operations', 'charters', 'maintenance', 'ancillaries', 'reputation', 'loyalty', 'partners', 'alliances', 'competition', 'group'] },
  { id: 'finance' },
  { id: 'wiki' },
];

// Pages that can be pinned to the shortcuts bar (utils/navFavourites.js): the
// ones behind a dropdown. Dashboard, News, Finance and Help are already one
// click away — a shortcut to them would save nothing.
const PINNABLE = new Set(NAV_GROUPS.flatMap(g => g.children ?? []));

// A cargo airline has no passengers: the passenger-only pages are hidden
// (subsidiaries design §3). Passenger and mixed airlines see everything.
const CARGO_HIDDEN_TABS = new Set(['ancillaries', 'loyalty']);
const NO_HIDDEN_TABS = new Set();
const CARGO_HIDDEN_WITH_GROUP = new Set(['ancillaries', 'loyalty', 'group']);
const GROUP_HIDDEN = new Set(['group']);
// The Group page appears once a second airline is unlocked (subsidiaries §4).
// Passenger-only pages stay hidden only while no airline in the group flies
// passengers.
function kindHiddenTabs(state) {
  const groupOpen = unlockedSlots(state) > 1 || groupBrands(state).length > 1;
  const anyPax = groupBrands(state).some(b => b.kind !== 'cargo');
  if (!anyPax) return groupOpen ? CARGO_HIDDEN_TABS : CARGO_HIDDEN_WITH_GROUP;
  return groupOpen ? NO_HIDDEN_TABS : GROUP_HIDDEN;
}

// Scroll a section of the tab just switched to into view and flash it. The tab
// mounts on the next frames, so retry briefly until the element exists.
function focusSection(id, tries = 0) {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => {
    const el = document.getElementById(id);
    if (!el) {
      if (tries < 12) focusSection(id, tries + 1);
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.add('focus-flash');
    setTimeout(() => el.classList.remove('focus-flash'), 1800);
  });
}

export default function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AppInner />
        <TapTips />
      </ConfirmProvider>
    </ToastProvider>
  );
}

function AppInner() {
  // `remote` is set only by Headwinds' RemoteGameProvider (multiplayer): the
  // server owns time and persistence there, so solo-only chrome (Next Week,
  // Save/Load, New Game) is hidden. Always falsy in the solo game.
  const { state, dispatch, remote, hydrated } = useGame();
  // Pages load on first open (utils/lazyPage.jsx); fetch the rest in the
  // background once the first screen is up, so a first click rarely waits.
  useEffect(() => { preloadPagesWhenIdle(); }, []);
  // Classic (top bar + tabs) or map-first (components/MapShell.jsx), per
  // browser. In map-first the 'map' tab means "no panel open". The map-first
  // layout is opt-in: classic invites the player to try it until they have, or
  // have said no thanks.
  // Display units (metric / imperial). Re-keying the page below on a switch
  // redraws every figure on it through the units formatters.
  const units = useUnits();
  const [layout, setLayout] = useState(readLayout);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [layoutInvite, setLayoutInvite] = useState(readInviteOpen);
  const [activeTab, setActiveTab] = useState(() => (readLayout() === 'map' ? MAP_TAB : 'dashboard'));
  const [openGroup, setOpenGroup] = useState(null);
  const [menuPos, setMenuPos] = useState(null);
  const [showTour, setShowTour] = useState(false);
  const [saveLoadMode, setSaveLoadMode] = useState(null); // 'save' | 'load' | null
  // An error carried back from a cloud-save sign-in, shown in the Save / Load window.
  const [cloudNotice, setCloudNotice] = useState(null);
  const [showNewGameConfirm, setShowNewGameConfirm] = useState(false);
  const [showBranding, setShowBranding] = useState(false);
  const [brandingTab,  setBrandingTab]  = useState('identity');
  // "Edit livery" on the Fleet page (utils/openBranding.js) opens this modal
  // on the Livery tab without threading a callback through every screen.
  useEffect(() => {
    const open = (e) => { setBrandingTab(e.detail?.tab === 'livery' ? 'livery' : 'identity'); setShowBranding(true); };
    window.addEventListener(BRANDING_OPEN_EVENT, open);
    return () => window.removeEventListener(BRANDING_OPEN_EVENT, open);
  }, []);
  const isMobile = useIsMobile();
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  // The shortcuts bar under the menus — pinned with the ☆ beside each page in a
  // dropdown. A pin for a page that no longer exists is simply not drawn.
  const favourites = useNavFavourites().filter(id => PINNABLE.has(id));
  const favouritesFull = favourites.length >= NAV_FAVOURITES_LIMIT;
  const addToast = useToast();

  // Show tour automatically the first time a game starts
  useEffect(() => {
    if (state.phase === 'playing' && !localStorage.getItem(TOUR_KEY)) {
      setShowTour(true);
    }
  }, [state.phase]);

  // Fire pending toasts from the reducer.
  // A batch that arrives WITH a new game week came from the weekly tick: it is
  // tagged `alert` so the player's pop-up settings can hide it (ToastSystem /
  // utils/alertPrefs.js). A batch in the same week answers something the player
  // just did ("Not enough cash") and always shows. The first batch after the
  // screen mounts counts as weekly — it is what piled up while they were away.
  const toastWeekRef = useRef(null);
  const toastWeekKey = `${state.year}:${state.week}`;
  useEffect(() => {
    const prevWeekKey = toastWeekRef.current;
    toastWeekRef.current = toastWeekKey;
    if (!state.pendingToasts?.length) return;
    tagWeeklyBatch(prevWeekKey, toastWeekKey, state.pendingToasts).forEach(t => addToast(t));
    dispatch({ type: 'CLEAR_TOASTS' });
  }, [state.pendingToasts, toastWeekKey]);

  // How often the week advances on its own: the player's choice, 60 min by
  // default, 0 = off (utils/autoAdvance.js). Kept in a ref too so the timer
  // and resetTimer always read the current setting without re-subscribing.
  const LS_KEY = 'airline_next_week_at';
  const [autoAdvanceMin, setAutoAdvanceMinState] = useState(() => loadAutoAdvanceMin());
  const autoAdvanceMinRef = useRef(autoAdvanceMin);
  const [showAutoAdvance, setShowAutoAdvance] = useState(false);

  function loadNextWeekAt() {
    return nextDueAt(Date.now(), autoAdvanceMinRef.current, localStorage.getItem(LS_KEY));
  }

  const nextWeekAt = useRef(loadNextWeekAt());
  // Bumped when nextWeekAt is reset, so the countdown display jumps at once.
  // The countdown itself ticks inside WeekCountdown, never in App — a
  // once-a-second App state re-rendered the whole game every second.
  const [countdownVersion, setCountdownVersion] = useState(0);

  function resetTimer() {
    const ts = nextDueAt(Date.now(), autoAdvanceMinRef.current);
    nextWeekAt.current = ts;
    if (Number.isFinite(ts)) localStorage.setItem(LS_KEY, String(ts));
    else localStorage.removeItem(LS_KEY);
    setCountdownVersion((v) => v + 1);
  }

  // A new interval restarts the countdown from now.
  function setAutoAdvanceMin(min) {
    const m = normalizeAutoAdvanceMin(min);
    saveAutoAdvanceMin(m);
    autoAdvanceMinRef.current = m;
    setAutoAdvanceMinState(m);
    resetTimer();
  }

  // Shared week-advance, used by both the manual button and the hourly timer so
  // the ad cadence is identical regardless of how the week advances. Kept in a
  // ref so the interval's closure always calls the latest version.
  const weeksSinceAd = useRef(0);
  const advanceWeek = useRef(() => {});
  advanceWeek.current = () => {
    // The horizon is a hard stop: 2050 week 52 is the last week flown.
    if (state.phase === 'ended') return;
    // A request: the week runs in a worker where there is one (GameContext).
    dispatch({ type: 'REQUEST_ADVANCE_WEEK' });
    // Classic jumps to the Dashboard; map-first leaves the player where they
    // are (the weekly debrief still opens over either).
    if (layoutRef.current !== 'map') setActiveTab('dashboard');
    resetTimer();

    weeksSinceAd.current += 1;
    if (weeksSinceAd.current >= AD_EVERY_N_WEEKS) {
      weeksSinceAd.current = 0;
      gameAdBreak('weekly_debrief');
    }
  };

  // Auto-advance on the player's interval (never, when it is off)
  useEffect(() => {
    if (state.phase !== 'playing') return;

    const tick = setInterval(() => {
      // Only acts when the week is due; the display ticks in WeekCountdown.
      if (nextWeekAt.current - Date.now() <= 0) advanceWeek.current();
    }, 1000);

    return () => clearInterval(tick);
  }, [state.phase]);

  // Clear saved timer on reset/new game
  useEffect(() => {
    if (state.phase === 'setup') {
      localStorage.removeItem(LS_KEY);
    }
  }, [state.phase]);

  // Deep links. Headwinds' shell has listened for this since the news feed
  // shipped; solo never needed it until the Dashboard's alerts became links,
  // and an alert that fires an event nobody listens for is worse than an alert
  // that is plainly inert. detail is a tab id, or { tab, focus }.
  //
  // THIS MUST STAY ABOVE the `state.phase === 'setup'` early return below, and
  // so must any hook added later. A hook placed after that return is only
  // called while the game is playing, so the first render after setup finishes
  // has one more hook than the render before it — React throws "Rendered more
  // hooks than during the previous render", unmounts the whole tree, and the
  // player gets a black screen. Only a NEW game crosses that boundary; loading
  // a save goes straight to 'playing' and the count never changes, which is why
  // this survived every test we had. tools/conditional-hooks-check.mjs now
  // fails the build if a hook drifts below a component's early return.
  //
  // It also sets the tab state directly rather than calling navigate(), which
  // is declared after the early return and would be in its temporal dead zone
  // during setup.
  useEffect(() => {
    const onNavigate = (e) => {
      const d = e?.detail;
      const id = typeof d === 'string' ? d : d?.tab;
      if (typeof id !== 'string' || !TABS.some(t => t.id === id)) return;
      // Map view: a classic tab id lands on its map page (MapShell).
      setActiveTab(layoutRef.current === 'map' ? resolveMapPage(id) : id);
      setOpenGroup(null);
      // { tab, focus } also scrolls a named section of that tab into view.
      const focus = typeof d === 'object' && d ? d.focus : null;
      if (focus) focusSection(focus);
    };
    window.addEventListener('hw:navigate', onNavigate);
    return () => window.removeEventListener('hw:navigate', onNavigate);
  }, []);

  // Saves live in IndexedDB, which cannot be read synchronously, so the first
  // render happens on a fresh state that is about to be replaced. Painting it
  // would flash the setup screen at every returning player on every reload.
  // Cheap to hold: index.html keeps #root hidden behind the landing page until
  // "Play Free Now" is clicked, so for most visits nothing is on screen yet
  // anyway. `hydrated` is false server-side, where no effect runs — nothing
  // server-renders App.
  // Back from a cloud-save sign-in: reopen Save / Load where the player left it.
  // On the new-game screen SetupScreen does the same; exactly one is mounted.
  // Above the early returns, like every hook here.
  const openFromCloudSignIn = useCallback((mode, error) => {
    setCloudNotice(error);
    setSaveLoadMode(mode);
  }, []);
  useCloudSignInReturn(hydrated && !remote && state.phase !== 'setup', openFromCloudSignIn);

  // Number keys for the classic nav bar (utils/navKeys.js). The handler is
  // filled in below, once the bar is known; the hook has to sit above the
  // early returns. The map view's keys live in MapShell.
  const classicNavKeys = useRef(null);
  useNavKeys((d) => classicNavKeys.current?.(d) === true);

  // ← Back to the previous screen (utils/pageHistory.js): the button in the
  // classic nav bar and the map-view panel header, and the B key. Records every
  // page change; switching layout or leaving the game clears it. Above the
  // early returns, like every hook here.
  const pageStillThere = (id) => {
    if (layout === 'map') {
      if (id === MAP_TAB) return true;
      const p = MAP_PAGES[id];
      return !!p && (!p.remoteOnly || remote) && (!p.when || p.when(state));
    }
    if (!TABS_BY_ID[id]) return false;
    if (id === 'partners' && state.partnershipsWorld !== true) return false;
    return true;
  };
  const pageHistory = usePageHistory(activeTab, setActiveTab, {
    resetKey: `${layout}|${state.phase}`,
    isValid: pageStillThere,
    onBack: () => setOpenGroup(null),
  });
  useBackKey(() => {
    if (state.phase === 'setup' || !pageHistory.canGoBack || typeof document === 'undefined') return false;
    if (!reachable(document.querySelector('[data-nav-back]'))) return false;
    return pageHistory.goBack();
  });

  if (!hydrated) return null;

  if (state.phase === 'setup') { classicNavKeys.current = null; return <SetupScreen />; }

  function handleAdvanceWeek() {
    advanceWeek.current();
  }


  function handleReset() {
    setShowNewGameConfirm(true);
  }

  function confirmNewGame() {
    setShowNewGameConfirm(false);
    dispatch({ type: 'RESET' });
  }

  const navigate = (id) => { setActiveTab(layout === 'map' ? resolveMapPage(id) : id); setOpenGroup(null); };
  // 1, 2, 3 … the bar left to right; a group's key again moves to its next
  // page; 0 opens the pop-up alert settings.
  classicNavKeys.current = layout === 'map' ? null : (d) => {
    if (typeof document === 'undefined') return false;
    if (d === CLASSIC_KEY_SETTINGS) {
      if (!reachable(document.querySelector('.nav-tabs'))) return false;
      openAlertSettings();
      return true;
    }
    const grp = NAV_GROUPS.find((_, i) => classicKey(i) === d);
    if (!grp || !reachable(document.querySelector(`[data-nav-key="${d}"]`))) return false;
    // Partnerships only in games started with them, as in the bar below.
    const children = grp.children?.filter((c) => (c !== 'partners' || state.partnershipsWorld === true) && !kindHiddenTabs(state).has(c));
    navigate(children ? cyclePage(children, activeTab) : grp.id);
    return true;
  };
  const switchLayout = (next) => {
    const l = writeLayout(next);
    setLayout(l);
    if (l === 'map') setLayoutInvite(false);
    setActiveTab(l === 'map' ? MAP_TAB : 'dashboard');
    setOpenGroup(null);
    setShowMobileMenu(false);
  };

  const tabContent = {
    dashboard:   <Dashboard />,
    map:         <RouteMap />,
    finder:      <RouteFinderScreen />,
    planner:     <RoutePlanner />,
    routes:      <Routes />,
    fleet:       <Fleet />,
    market:      <Marketplace />,
    airports:    <Airports />,
    hubs:        <HubManagement />,
    charters:    <Charters />,
    advisor:     <Advisor />,
    operations:  <Operations />,
    maintenance: <Maintenance />,
    ancillaries: <Ancillaries />,
    reputation:  <Reputation />,
    loyalty:     <Loyalty />,
    partners:    <Partnerships />,
    alliances:   <Alliances />,
    competition: <Competition />,
    group:       <Group />,
    finance:     <Finance />,
    news:        <News />,
    wiki:        <Wiki />,
  };

  // Map view pages: the classic pages, plus the parts of Operations and Finance
  // the map view gives tabs of their own (see MapShell's MAP_GROUPS).
  const mapPages = layout === 'map' ? {
    ...tabContent,
    dashboard:        <>{tabContent.dashboard}<SupportCard /></>,
    operations:       <Operations section="crew" />,
    departures:       <Operations section="board" />,
    catering:         <Operations section="catering" />,
    fuel:             <Finance group="fuel" />,
    'fin-statements': <Finance group="statements" />,
    'fin-planning':   <Finance group="planning" />,
    'fin-analysis':   <Finance group="analysis" />,
    'fin-breakdown':  <Finance group="breakdown" />,
  } : null;

  // The footer closes every page (classic) or panel (map-first).
  const footer = (
    <footer className="app-footer app-footer-inline">
      <div style={{ marginBottom: 8 }}>
        {!remote && (
          <a href="/?home" style={{ color: 'var(--accent)', textDecoration: 'none', marginRight: 16, fontSize: 12, fontWeight: 600 }}>← Home</a>
        )}
        {[
          ['How to Play', '/how-to-play.html'],
          ['Strategy Guide', '/strategy.html'],
          ['Glossary', '/glossary.html'],
          ['Devlog', '/devlog.html'],
          ['About', '/about.html'],
          ['♥ Support', '/support.html'],
          ['Privacy', '/privacy.html'],
        ].map(([label, href]) => (
          <a
            key={href}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: href === '/support.html' ? 'var(--accent-bright)' : 'var(--accent)',
              textDecoration: 'none', marginRight: 16, fontSize: 12,
              fontWeight: href === '/support.html' ? 700 : 500,
            }}
          >
            {label}
          </a>
        ))}
      </div>
      AI was used in the development of this game. While core mechanics were designed by humans,
      much of the coding and scaling of designs were done through the use of LLMs.
      <div
        title={BUILD_TIME ? `Built ${BUILD_TIME}` : undefined}
        style={{ marginTop: 8, fontSize: 11, color: 'var(--text-dim)', letterSpacing: '.02em' }}
      >
        Tailwinds v{APP_VERSION} · build {BUILD_ID}
      </div>
      <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-dim)' }}>
        Logo Designs and UI Design support by Frederik B.
      </div>
    </footer>
  );

  // Modals and overlays — the same in both layouts.
  const overlays = (
    <>
      {/* Weekly debrief modal — suppressed while an away digest is showing */}
      <WeeklyDebrief />

      {/* "While you were away" — the world does not stop when the tab closes */}
      <AwayDigest />

      {/* Aviation history milestones (era games) — waits for the debrief */}
      <HistoryCard />

      {/* Advance-week error overlay — shows if reducer threw */}
      {state.advanceWeekError && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,.8)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999,
        }}>
          <div style={{
            background: 'var(--surface)', border: '1px solid var(--red)',
            borderRadius: 12, padding: 32, maxWidth: 500, width: '90%',
          }}>
            <div style={{ fontSize: 24, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8 }}><AlertIcon size={24} /> Advance Week Error</div>
            <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 16 }}>
              An error occurred while advancing the week. Please copy this message and report it:
            </p>
            <pre style={{
              background: 'var(--surface2)', padding: 12, borderRadius: 6,
              fontSize: 11, overflowX: 'auto', color: 'var(--red)', whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
            }}>
              {state.advanceWeekError}
            </pre>
            <button
              className="btn btn-primary"
              style={{ marginTop: 16, width: '100%' }}
              onClick={() => dispatch({ type: 'CLEAR_ERROR' })}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Bankrupt overlay */}
      {state.phase === 'bankrupt' && (
        <div className="bankrupt-overlay">
          <div className="bankrupt-card">
            <div style={{ marginBottom: 16, color: 'var(--red)' }}><SkullIcon size={48} /></div>
            <h2 style={{ fontSize: 24, marginBottom: 8 }}>Bankruptcy</h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: 8 }}>
              {state.airlineName} has been declared bankrupt.
            </p>
            <p style={{ color: 'var(--text-dim)', fontSize: 13, marginBottom: 24, lineHeight: 1.6 }}>
              {state.bankruptcyReason === 'missed_loans'
                ? '3 loan payments were missed. The bank has called in your debt and seized operations.'
                : state.bankruptcyReason === 'consecutive_negative'
                ? 'Your cash was negative for 6 consecutive weeks. Unable to sustain operations.'
                : 'Your airline ran out of cash.'}
            </p>
            <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 24, padding: '10px 14px', background: 'var(--surface2)', borderRadius: 8 }}>
              Weeks survived: <strong style={{ color: 'var(--text)' }}>{((state.year - 1) * 52 + state.week)}</strong>
              {state.missedLoanPayments > 0 && <> · Missed payments: <strong style={{ color: 'var(--red)' }}>{state.missedLoanPayments}</strong></>}
            </div>
            <button
              className="btn btn-primary"
              style={{ width: '100%', padding: 12 }}
              onClick={handleReset}
            >
              Start New Airline
            </button>
          </div>
        </div>
      )}

      {/* Victory overlay — all competitors acquired */}
      {state.gameWon && !state.victoryAcknowledged && (
        <VictoryOverlay
          stats={state.victoryStats}
          airlineName={state.airlineName}
          logoId={state.logoId}
          logoColor={state.logoColor}
          logoBg={state.logoBg}
          customLogo={state.customLogo}
          onContinue={() => dispatch({ type: 'ACKNOWLEDGE_VICTORY' })}
          onNewGame={handleReset}
        />
      )}

      {/* Final call — the horizon closed on an era run */}
      {state.runEnded && !state.runEndAcknowledged && (
        <FinalCallOverlay
          stats={state.finalStats}
          airlineName={state.airlineName}
          logoId={state.logoId}
          logoColor={state.logoColor}
          logoBg={state.logoBg}
          customLogo={state.customLogo}
          onReview={() => dispatch({ type: 'ACKNOWLEDGE_RUN_END' })}
          onNewGame={handleReset}
        />
      )}

      {/* How often the week advances on its own */}
      {showAutoAdvance && (
        <AutoAdvanceDialog value={autoAdvanceMin} onChange={setAutoAdvanceMin} onClose={() => setShowAutoAdvance(false)} />
      )}

      {/* Onboarding tour */}
      {showTour && <OnboardingTour onClose={() => setShowTour(false)} />}

      {/* Save / Load modal */}
      {saveLoadMode && (
        <SaveLoadModal
          mode={saveLoadMode} cloudNotice={cloudNotice}
          onClose={() => { setSaveLoadMode(null); setCloudNotice(null); }}
        />
      )}

      {/* Edit branding modal */}
      {showBranding && <BrandingModal initialTab={brandingTab} onClose={() => { setShowBranding(false); setBrandingTab('identity'); }} />}

      {/* New Game confirmation */}
      {showNewGameConfirm && (
        <div className="saveload-overlay" onClick={e => { if (e.target === e.currentTarget) setShowNewGameConfirm(false); }}>
          <div className="confirm-modal">
            <h2 className="confirm-modal-title">Start a New Game?</h2>
            <p className="confirm-modal-body">
              Your current game is auto-saved and can be recovered via <strong>Load Game</strong> if you save it to a slot first.
              Starting a new game will reset everything.
            </p>
            <div className="confirm-modal-actions">
              <button className="btn btn-ghost" onClick={() => setShowNewGameConfirm(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={confirmNewGame}>Start New Game</button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  const DISCORD_HREF = 'https://discord.com/invite/B7zP8X3YGm';
  const tabLabel = (id) => TABS_BY_ID[id]?.label;

  if (layout === 'map') {
    return (
      <div className="app-layout app-layout-map">
        <MapShell
          state={state}
          remote={remote}
          tabs={TABS_BY_ID}
          tabLabel={tabLabel}
          activeTab={activeTab}
          navigate={navigate}
          canGoBack={pageHistory.canGoBack}
          backTarget={pageHistory.backTarget}
          onBack={pageHistory.goBack}
          pages={mapPages}
          footer={footer}
          onAdvance={handleAdvanceWeek}
          countdown={<WeekCountdown atRef={nextWeekAt} version={countdownVersion} />}
          autoAdvance={remote ? null : <AutoAdvancePicker value={autoAdvanceMin} onChange={setAutoAdvanceMin} compact />}
          onBranding={() => setShowBranding(true)}
          onTour={() => setShowTour(true)}
          onSave={() => setSaveLoadMode('save')}
          onLoad={() => setSaveLoadMode('load')}
          onNewGame={handleReset}
          onClassic={() => switchLayout('classic')}
          discordHref={DISCORD_HREF}
          supportHref={KOFI_URL}
        />
        {overlays}
      </div>
    );
  }

  return (
    <div className="app-layout">
      {/* Top bar */}
      <div className="topbar">
        <div className="topbar-logo">
          <span className="topbar-logo-icon"><TailwindsMark size={30} /></span>
          <StageTag />
        </div>
        <div className="topbar-sep" />
        <button
          type="button"
          onClick={() => setShowBranding(true)}
          title="Edit airline branding"
          style={{
            display: 'flex', alignItems: 'center', gap: 8,
            background: 'none', border: 'none', padding: 0, margin: 0,
            cursor: 'pointer', color: 'inherit', minWidth: 28, flexShrink: 4,   /* the badge never gets covered; the name gives way before the date box does */
          }}
        >
          <AirlineLogo id={state.logoId} customSrc={state.customLogo} size={28} radius={6} accentColor={state.logoColor} bgColor={state.logoBg} />
          <div className="topbar-airline">{state.airlineName}</div>
          {state.sandbox === true && <span className="topbar-sandbox"><SandboxBadge /></span>}
        </button>
        <div className="topbar-spacer" />
        <div className="topbar-kpis">
          <div className="topbar-kpi">
            <span className="topbar-kpi-label">DATE</span>
            <span className="topbar-kpi-value" style={{ fontSize: 13 }}>{formatGameDate(state)}</span>
          </div>
          <div className="topbar-kpi-divider" />
          <div className="topbar-kpi">
            <span className="topbar-kpi-label">CASH</span>
            <span className={`topbar-cash ${state.cash < 0 ? 'negative' : ''}`}>
              {formatMoney(state.cash)}
            </span>
          </div>
        </div>
        {!remote && (
        <button className="btn-advance" onClick={handleAdvanceWeek} title="Advance now (auto-advances in the shown time)"
          disabled={state.tickPending != null} aria-busy={state.tickPending != null}>
          {state.tickPending != null
            ? 'Flying the week…'
            : <>Next Week › <span className="topbar-advance-countdown" style={{ fontSize: 11, opacity: 0.7, marginLeft: 4 }}><WeekCountdown atRef={nextWeekAt} version={countdownVersion} /></span></>}
        </button>
        )}
        {!isMobile && (<>
        {!remote && (<>
        <button
          className="btn btn-ghost"
          style={{ fontSize: 12, padding: '5px 10px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          onClick={() => setSaveLoadMode('save')}
          title="Save game to a slot"
        >
          <SaveIcon size={13} /><span className="topbar-btn-label">Save</span>
        </button>
        <button
          className="btn btn-ghost"
          style={{ fontSize: 12, padding: '5px 10px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          onClick={() => setSaveLoadMode('load')}
          title="Load a saved game"
        >
          <FolderOpenIcon size={13} /><span className="topbar-btn-label">Load</span>
        </button>
        </>)}
        <button
          className="btn btn-ghost"
          data-layout-switch="map"
          style={{ fontSize: 12, padding: '5px 10px', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', position: 'relative' }}
          onClick={() => switchLayout('map')}
          title="Try the map-first layout (beta) — the world map fills the screen and pages open over it. Switch back any time."
          aria-label="Map view (beta)"
        >
          <GlobeIcon size={13} /><span className="topbar-mapview-label">Map view</span>
          {layoutInvite && <span className="new-dot new-dot-corner" aria-label="new" />}
        </button>
        {!remote && (
        <button
          className="btn btn-ghost"
          data-auto-advance-open
          style={{ fontSize: 12, padding: '5px 9px', display: 'inline-flex', alignItems: 'center' }}
          onClick={() => setShowAutoAdvance(true)}
          title={`Auto-advance: ${autoAdvanceMin ? 'every ' + autoAdvanceLabel(autoAdvanceMin) : 'off'} — change how often the week advances on its own`}
          aria-label="Auto-advance settings"
        >
          <ClockIcon size={13} />
        </button>
        )}
        <button
          className="btn btn-ghost"
          data-units-toggle
          style={{ fontSize: 11, padding: '5px 8px', fontWeight: 600 }}
          onClick={toggleUnits}
          title={units === 'imperial' ? 'Showing miles, feet, pounds and tons. Click for kilometres, metres, kilograms and tonnes' : 'Showing kilometres, metres, kilograms and tonnes. Click for miles, feet, pounds and tons'}
          aria-label={`Units: ${units}. Switch to ${units === 'imperial' ? 'metric' : 'imperial'}`}
        >
          {units === 'imperial' ? 'mi' : 'km'}
        </button>
        <button
          className="btn btn-ghost"
          data-alert-settings
          style={{ fontSize: 12, padding: '5px 9px', display: 'inline-flex', alignItems: 'center' }}
          onClick={openAlertSettings}
          title="Pop-up alerts — choose which weekly pop-ups show (key 0; Delete clears them all)"
          aria-label="Pop-up alerts"
        >
          <BellIcon size={13} />
        </button>
        <button
          className="btn btn-ghost"
          style={{ fontSize: 12, padding: '5px 10px' }}
          onClick={() => setShowTour(true)}
          title="How to play"
        >
          ?
        </button>
        <a
          className="btn btn-ghost"
          style={{ fontSize: 12, padding: '5px 10px', display: 'inline-flex', alignItems: 'center', gap: 5, textDecoration: 'none' }}
          href="https://discord.com/invite/B7zP8X3YGm"
          target="_blank"
          rel="noopener noreferrer"
          title="Join the Tailwinds community on Discord"
          aria-label="Discord"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="#5865F2" aria-hidden="true"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg>
          <span className="topbar-btn-label">Discord</span>
        </a>
        {/* Always-visible ask: one quiet button in the top bar, never a popup. */}
        <a
          className="btn btn-ghost"
          style={{
            fontSize: 12, padding: '5px 10px', display: 'inline-flex', alignItems: 'center', gap: 5,
            textDecoration: 'none', color: 'var(--accent-bright)', borderColor: 'var(--accent)', fontWeight: 600,
          }}
          href={KOFI_URL}
          target="_blank"
          rel="noopener noreferrer"
          title="Tailwinds is free and built by one person. Chip in on Ko-fi to help cover the servers."
          aria-label="Support Tailwinds on Ko-fi"
        >
          <span aria-hidden="true" style={{ color: '#ff5e5b' }}>♥</span><span className="topbar-btn-label">Support</span>
        </a>
        {!remote && (
        <button
          className="btn btn-ghost"
          style={{ fontSize: 12, padding: '5px 10px', whiteSpace: 'nowrap' }}
          onClick={handleReset}
        >
          New Game
        </button>
        )}
        </>)}
        {isMobile && (
          <div className="topbar-menu-wrap">
            <button
              className="btn btn-ghost topbar-menu-btn"
              onClick={() => setShowMobileMenu(v => !v)}
              aria-label="More actions"
              aria-expanded={showMobileMenu}
            >
              ⋯
            </button>
            {showMobileMenu && (
              <>
                <div className="topbar-menu-backdrop" onClick={() => setShowMobileMenu(false)} />
                <div className="topbar-menu" role="menu">
                  <div className="topbar-menu-date" aria-hidden="true">
                    <span>{formatGameDate(state)}</span>
                  </div>
                  {!remote && (<>
                  <button role="menuitem" onClick={() => { setSaveLoadMode('save'); setShowMobileMenu(false); }}>
                    <SaveIcon size={14} /> Save game
                  </button>
                  <button role="menuitem" onClick={() => { setSaveLoadMode('load'); setShowMobileMenu(false); }}>
                    <FolderOpenIcon size={14} /> Load game
                  </button>
                  </>)}
                  <button role="menuitem" data-layout-switch="map" onClick={() => switchLayout('map')}>
                    <GlobeIcon size={14} /> Try map view <span className="beta-chip">Beta</span>
                  </button>
                  {!remote && (
                  <button role="menuitem" data-auto-advance-open onClick={() => { setShowMobileMenu(false); setShowAutoAdvance(true); }}>
                    <ClockIcon size={14} /> Auto-advance: {autoAdvanceLabel(autoAdvanceMin)}
                  </button>
                  )}
                  <button role="menuitem" data-units-toggle onClick={() => { toggleUnits(); }}>
                    <span style={{ width: 14, textAlign: 'center', fontWeight: 700, fontSize: 10 }}>{units === 'imperial' ? 'mi' : 'km'}</span> Units: {units === 'imperial' ? 'Imperial (mi, ft, lb)' : 'Metric (km, m, kg)'}
                  </button>
                  <button role="menuitem" data-alert-settings onClick={() => { setShowMobileMenu(false); openAlertSettings(); }}>
                    <BellIcon size={14} /> Pop-up alerts
                  </button>
                  <button role="menuitem" onClick={() => { setShowTour(true); setShowMobileMenu(false); }}>
                    <span style={{ width: 14, textAlign: 'center', fontWeight: 700 }}>?</span> How to play
                  </button>
                  <a
                    role="menuitem"
                    href="https://discord.com/invite/B7zP8X3YGm"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setShowMobileMenu(false)}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="#5865F2" aria-hidden="true"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg>
                    Discord
                  </a>
                  <a
                    role="menuitem"
                    href={KOFI_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setShowMobileMenu(false)}
                    style={{ color: 'var(--accent-bright)', fontWeight: 600 }}
                  >
                    <span aria-hidden="true" style={{ width: 14, textAlign: 'center', color: '#ff5e5b' }}>♥</span> Support Tailwinds
                  </a>
                  {!remote && (
                  <button role="menuitem" className="topbar-menu-danger" onClick={() => { setShowMobileMenu(false); handleReset(); }}>
                    New Game
                  </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Nav tabs (grouped) */}
      <div className="nav-tabs">
        <button
          type="button"
          data-nav-back
          className="nav-tab nav-back"
          onClick={pageHistory.goBack}
          disabled={!pageHistory.canGoBack}
          aria-label="Back to the previous screen"
          title={pageHistory.canGoBack
            ? `Back to ${tabLabel(pageHistory.backTarget) ?? 'the previous screen'}${keyHint(BACK_KEY_LABEL)}`
            : 'Back (nothing to go back to yet)'}
        >
          <ArrowLeftIcon size={14} />
          <span>Back</span>
        </button>
        {NAV_GROUPS.map((g0, gi) => {
          const navKey = classicKey(gi);
          // Travel partnerships exist only in games started with them; older
          // saves hide the page rather than show it empty.
          const _hidden = kindHiddenTabs(state);
          const grp = g0.children && (state.partnershipsWorld !== true || _hidden.size > 0)
            ? { ...g0, children: g0.children.filter((c) => (c !== 'partners' || state.partnershipsWorld === true) && !_hidden.has(c)) } : g0;
          if (!grp.children) {
            const t = TABS_BY_ID[grp.id];
            const Icon = t.Icon;
            return (
              <button
                key={grp.id}
                data-nav-key={navKey ?? undefined}
                title={navKey ? `${t.label}${keyHint(navKey)}` : undefined}
                className={`nav-tab ${activeTab === grp.id ? 'active' : ''}`}
                onClick={() => navigate(grp.id)}
              >
                <Icon size={14} />
                <span>{t.label}</span>
              </button>
            );
          }
          const GroupIcon = grp.Icon;
          const activeChild = grp.children.includes(activeTab);
          const open = openGroup === grp.label;
          return (
            <div key={grp.label} className="nav-group">
              <button
                data-nav-key={navKey ?? undefined}
                title={navKey ? `${grp.label}: ${grp.children.map(tabLabel).join(' · ')}${keyHint(navKey)}, again for the next page` : undefined}
                className={`nav-tab ${activeChild ? 'active' : ''} ${open ? 'open' : ''}`}
                onClick={(e) => {
                  if (open) { setOpenGroup(null); return; }
                  const r = e.currentTarget.getBoundingClientRect();
                  // Clamp inside the viewport: a partially-scrolled nav tab can
                  // have r.left < 0 (menu clipped off the left edge on phones),
                  // and a right-edge tab can push the 190px menu off the right.
                  const menuW = 200;
                  const left = Math.max(8, Math.min(r.left, window.innerWidth - menuW - 8));
                  setMenuPos({ top: r.bottom + 4, left });
                  setOpenGroup(grp.label);
                }}
                aria-expanded={open}
              >
                <GroupIcon size={14} />
                <span>{grp.label}</span>
                <span className="nav-caret" aria-hidden="true">▾</span>
              </button>
              {open && menuPos && createPortal(
                <>
                  <div className="nav-group-backdrop" onClick={() => setOpenGroup(null)} />
                  <div
                    className="nav-group-menu"
                    role="menu"
                    style={{ top: menuPos.top, left: menuPos.left }}
                    // The 200px guess above is short once the pin stars are in
                    // (~280px): measure the real menu and pull it back inside.
                    ref={(el) => {
                      if (!el) return;
                      const over = el.getBoundingClientRect().right - (window.innerWidth - 8);
                      if (over > 0) el.style.left = `${Math.max(8, menuPos.left - over)}px`;
                    }}
                  >
                    {grp.children.map((cid) => {
                      const ct = TABS_BY_ID[cid];
                      const CIcon = ct.Icon;
                      const pinned = favourites.includes(cid);
                      return (
                        <div key={cid} className="nav-menu-row">
                          <button
                            role="menuitem"
                            className={activeTab === cid ? 'active' : ''}
                            onClick={() => navigate(cid)}
                          >
                            <CIcon size={14} />
                            <span>{ct.label}</span>
                          </button>
                          <button
                            type="button"
                            data-nav-pin={cid}
                            className={`nav-fav-star${pinned ? ' on' : ''}`}
                            aria-pressed={pinned}
                            aria-label={pinned ? `Unpin ${ct.label} from the shortcuts bar` : `Pin ${ct.label} to the shortcuts bar`}
                            title={pinned
                              ? 'Unpin from the shortcuts bar'
                              : favouritesFull
                                ? `The shortcuts bar holds ${NAV_FAVOURITES_LIMIT} — unpin one first`
                                : 'Pin to the shortcuts bar under the menus'}
                            disabled={!pinned && favouritesFull}
                            onClick={(e) => { e.stopPropagation(); toggleNavFavourite(cid); }}
                          >
                            {pinned ? '★' : '☆'}
                          </button>
                        </div>
                      );
                    })}
                    {favourites.length === 0 && (
                      <div className="nav-fav-hint">☆ pins a page to a shortcuts bar under the menus</div>
                    )}
                  </div>
                </>,
                document.body
              )}
            </div>
          );
        })}
      </div>

      {/* Invitation to try the map-first layout (opt-in beta) */}
      {layoutInvite && (
        <div className="layout-invite" role="note">
          <GlobeIcon size={15} />
          <span className="layout-invite-text">
            <strong>New: Map view</strong> <span className="beta-chip">Beta</span>
            <span className="layout-invite-more"> — the world map fills the screen and every page opens over it. Switch back any time.</span>
          </span>
          <button type="button" className="btn btn-primary layout-invite-try" data-layout-switch="map" onClick={() => switchLayout('map')}>
            Try it
          </button>
          <button
            type="button"
            className="layout-invite-x"
            aria-label="No thanks — hide this"
            title="No thanks — you can still try it from the Map view button"
            onClick={() => { closeInvite('dismissed'); setLayoutInvite(false); }}
          >×</button>
        </div>
      )}

      {/* Shortcuts bar — the pages pinned with ☆ in the menus above */}
      {favourites.length > 0 && (
        <div className="nav-favs" role="toolbar" aria-label="Shortcuts">
          {favourites.map((id) => {
            const t = TABS_BY_ID[id];
            const Icon = t.Icon;
            return (
              <div key={id} className="nav-fav-wrap">
                <button
                  type="button"
                  data-nav-fav={id}
                  className={`nav-fav ${activeTab === id ? 'active' : ''}`}
                  onClick={() => navigate(id)}
                >
                  <Icon size={12} />
                  <span>{t.label}</span>
                </button>
                <button
                  type="button"
                  className="nav-fav-x"
                  aria-label={`Unpin ${t.label}`}
                  title={`Unpin ${t.label}`}
                  onClick={() => toggleNavFavourite(id)}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Page content */}
      <div className="main-content">
        <Fragment key={units}>{tabContent[activeTab]}</Fragment>
        {/* The ask, on the Dashboard only — not on every tab, and never over
            the game or at a moment the player has just lost money. */}
        {activeTab === 'dashboard' && <SupportCard />}
        {/* Disclaimer lives at the end of the scrollable content (desktop +
            mobile) so it's reachable on scroll without permanently occupying
            screen space. */}
        {footer}
      </div>

      {overlays}
    </div>
  );
}

// ─── Final call ───────────────────────────────────────────────────────────────
// The horizon ending (data/era.js). Distinct from the victory screen above:
// that one fires when the player has eaten the entire field, this one when the
// clock runs out and the answer might be "fourth". It is a verdict, so it
// reports a placing before it reports a number, and it does not offer to keep
// playing — the run is the unit, and "Review the board" leaves the final week
// on screen with the clock stopped.

export function FinalCallOverlay({ stats, airlineName, logoId, logoColor, logoBg, customLogo, onReview, onNewGame }) {
  const s = stats ?? {};
  const rank  = s.rank ?? 1;
  const field = s.fieldSize ?? 1;
  const won   = rank === 1;
  const ordinal = (n) => {
    const t = n % 100;
    if (t >= 11 && t <= 13) return `${n}th`;
    return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] ?? 'th'}`;
  };
  const accent = won ? 'var(--green)' : 'var(--text)';
  const leader = (s.rivals ?? [])[0] ?? null;

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9998,
      background: won
        ? 'radial-gradient(circle at 50% 30%, rgba(16,185,129,0.18), rgba(0,0,0,0.88))'
        : 'radial-gradient(circle at 50% 30%, rgba(120,140,170,0.16), rgba(0,0,0,0.88))',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div className="card" style={{
        width: '100%', maxWidth: 480, padding: '30px 28px 24px', textAlign: 'center',
        border: `1px solid ${won ? 'rgba(16,185,129,0.5)' : 'var(--border)'}`,
      }}>
        <div style={{
          fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase',
          color: 'var(--text-muted)', marginBottom: 10,
        }}>
          Final call · December {s.year ?? 2050}
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
          <AirlineLogo id={logoId} customSrc={customLogo} size={44} radius={8} accentColor={logoColor} bgColor={logoBg} />
        </div>

        <h2 style={{ fontSize: 25, marginBottom: 8, color: accent, lineHeight: 1.25 }}>
          {won
            ? 'The most valuable carrier in the sky'
            : `${airlineName} finishes ${ordinal(rank)} of ${field}`}
        </h2>

        <p style={{ color: 'var(--text-muted)', fontSize: 14, marginBottom: 4, lineHeight: 1.55 }}>
          {won
            ? <>The horizon closes with {airlineName} worth more than anyone still flying{leader ? <> — {leader.name} finished second</> : null}.</>
            : <>The horizon closes.{leader ? <> {leader.name} finishes on top.</> : null} Your airline is still in the air, which is more than most manage.</>}
        </p>

        <div style={{
          display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '18px 24px',
          margin: '22px 0 16px', padding: '18px 12px', background: 'var(--surface2)', borderRadius: 10,
        }}>
          <VictoryStat label="Market cap" value={formatMoney(s.marketCap ?? 0)} />
          <VictoryStat label="Cash" value={formatMoney(s.cash ?? 0)} />
          <VictoryStat label="Aircraft" value={s.fleetCount ?? 0} />
          <VictoryStat label="Routes" value={s.routeCount ?? 0} />
          <VictoryStat label="Airports" value={s.airports ?? 0} />
        </div>

        {(s.rivals ?? []).length > 0 && (
          <div style={{ textAlign: 'left', marginBottom: 18 }}>
            <div style={{
              fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase',
              color: 'var(--text-muted)', marginBottom: 6,
            }}>
              Still flying at the bell
            </div>
            {s.rivals.map(r => (
              <div key={r.name} style={{
                display: 'flex', justifyContent: 'space-between', gap: 12,
                fontSize: 13, padding: '4px 0', borderBottom: '1px solid var(--border)',
                color: 'var(--text-muted)',
              }}>
                <span>{r.name}</span>
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(r.marketCap ?? 0)}</span>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={onNewGame}
            style={{
              flex: 1, padding: '11px 0', borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: 'pointer',
              background: won ? 'var(--green)' : 'var(--accent)', border: 'none', color: '#fff',
            }}
          >
            Fly It Again
          </button>
          <button
            onClick={onReview}
            style={{
              flex: 1, padding: '11px 0', borderRadius: 8, fontWeight: 600, fontSize: 14, cursor: 'pointer',
              background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)',
            }}
          >
            Review the Board
          </button>
        </div>

        <HeadwindsPitch campaign="final-call" lead="Play the next era against people" />
      </div>
    </div>
  );
}

// ─── Victory screen ───────────────────────────────────────────────────────────

function VictoryStat({ label, value }) {
  return (
    <div style={{ textAlign: 'center', minWidth: 90 }}>
      <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text)' }}>{value}</div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 2 }}>
        {label}
      </div>
    </div>
  );
}

export function VictoryOverlay({ stats, airlineName, logoId, logoColor, logoBg, customLogo, onContinue, onNewGame }) {
  const s = stats ?? {};
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9998,
      background: 'radial-gradient(circle at 50% 30%, rgba(16,185,129,0.18), rgba(0,0,0,0.85))',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div className="card" style={{
        width: '100%', maxWidth: 460, padding: '32px 28px 24px', textAlign: 'center',
        border: '1px solid rgba(16,185,129,0.5)',
      }}>
        <div style={{ marginBottom: 8, color: 'var(--accent)' }}><TrophyIcon size={52} /></div>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
          <AirlineLogo id={logoId} customSrc={customLogo} size={44} radius={8} accentColor={logoColor} bgColor={logoBg} />
        </div>
        <h2 style={{ fontSize: 26, marginBottom: 6, color: 'var(--green)' }}>You Control the Skies</h2>
        <p style={{ color: 'var(--text-muted)', fontSize: 14, marginBottom: 4, lineHeight: 1.5 }}>
          {airlineName} has acquired every competitor{s.lastRival ? <> — {s.lastRival} was the last to fall</> : null}.
          The industry is yours.
        </p>

        <div style={{
          display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '18px 24px',
          margin: '22px 0', padding: '18px 12px', background: 'var(--surface2)', borderRadius: 10,
        }}>
          {s.marketCap != null && <VictoryStat label="Market cap" value={formatMoney(s.marketCap)} />}
          <VictoryStat label="Cash" value={formatMoney(s.cash ?? 0)} />
          <VictoryStat label="Aircraft" value={s.fleetCount ?? 0} />
          <VictoryStat label="Routes" value={s.routeCount ?? 0} />
          <VictoryStat label="Airports" value={s.airports ?? 0} />
          <VictoryStat label="Years played" value={s.year ?? '–'} />
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={onContinue}
            style={{
              flex: 1, padding: '11px 0', borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: 'pointer',
              background: 'var(--green)', border: 'none', color: '#fff',
            }}
          >
            Keep Playing
          </button>
          <button
            onClick={onNewGame}
            style={{
              flex: 1, padding: '11px 0', borderRadius: 8, fontWeight: 600, fontSize: 14, cursor: 'pointer',
              background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)',
            }}
          >
            New Game
          </button>
        </div>

        <HeadwindsPitch campaign="victory" lead="Out of AI rivals?" />
      </div>
    </div>
  );
}
