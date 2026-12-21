"use client";

import { useEffect, useRef, useState } from "react";
import {
  CalendarDays, ChartNoAxesCombined, ClipboardList, Gift, LayoutDashboard, Leaf, LoaderCircle, LogOut,
  Menu, Plus, RefreshCw, Shapes, ShieldCheck, Truck, UserRound, UsersRound, X,
} from "lucide-react";
import AuthScreen from "./features/accounts/auth-screen.jsx";
import { Accounts } from "./features/accounts/accounts.jsx";
import { Complaints } from "./features/complaints/complaints.jsx";
import { Overview } from "./features/dashboard/overview.jsx";
import { Reports } from "./features/reports/reports.jsx";
import PickupRequest from "./features/pickups/pickup-request.jsx";
import { PickupList } from "./features/pickups/pickups.jsx";
import { Campaigns } from "./features/catalog/campaigns.jsx";
import { Directory } from "./features/reviews/directory.jsx";
import { ProgramManager } from "./features/catalog/programs.jsx";
import { Rewards } from "./features/rewards/rewards.jsx";
import Profile from "./features/accounts/profile.jsx";
import { Availability, AvailabilitySummary } from "./features/collectors/availability.jsx";
import { api, Brand } from "./shared/ui.jsx";

// Shared - Menus for the three roles
// Open the page selected from the menu.
const routes = {
  home: ["Overview", LayoutDashboard],
  pickups: ["Pickups", Truck],
  availability: ["Availability", CalendarDays],
  "availability-saved": ["Saved availability", CalendarDays],
  request: ["Request pickup", Plus],
  rewards: ["Rewards", Gift],
  campaigns: ["Campaigns", Leaf],
  collectors: ["Collectors", UsersRound],
  complaints: ["Complaints", ClipboardList],
  profile: ["Profile", UserRound],
  accounts: ["Accounts", ShieldCheck],
  categories: ["Waste categories", Shapes],
  reports: ["Reports", ChartNoAxesCombined],
};
const menus = {
  customer: ["home", "pickups", "rewards", "campaigns", "collectors", "complaints", "profile"],
  collector: ["home", "pickups", "availability", "reports", "profile"],
  admin: ["home", "pickups", "accounts", "categories", "campaigns", "rewards", "complaints", "reports"],
};
const roles = { customer: "Customer", collector: "Waste collector", admin: "Administrator" };
const trackingRefreshInterval = 15000;

export default function Workspace() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [screen, setScreen] = useState("home");
  const [initialCategory, setInitialCategory] = useState("");
  const [sidebar, setSidebar] = useState(false);
  const [notice, setNotice] = useState(null);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Stop an old request from replacing newer data.
  const requestVersion = useRef(0);
  const foregroundRefreshes = useRef(0);
  const userId = user?._id;
  const role = user?.role;
  const trackingComplaints = screen === "complaints" && (role === "customer" || role === "admin");
  const trackingPickups = role === "customer" && ["home", "pickups"].includes(screen);
  let trackedField = null;
  if (data && trackingComplaints) trackedField = "complaints";
  if (data && trackingPickups) trackedField = "pickups";

  // Check the browser's login cookie when the app first opens.
  useEffect(() => {
    let mounted = true;

    async function loadSession() {
      try {
        const { user } = await api("session");
        if (mounted) setUser(user);
      } catch (error) {
        if (mounted) setNotice({ error: true, text: error.message });
      } finally {
        if (mounted) setLoading(false);
      }
    }

    loadSession();
    return () => { mounted = false; };
  }, []);

  // Load the current user's dashboard after login.
  useEffect(() => {
    if (!userId) return;
    let mounted = true;
    const version = ++requestVersion.current;

    async function loadDashboard() {
      try {
        const result = await api("dashboard");
        if (mounted && version === requestVersion.current) setData(result);
      } catch (error) {
        if (mounted) setNotice({ error: true, text: error.message });
      }
    }

    loadDashboard();
    return () => { mounted = false; };
  }, [userId]);

  useEffect(() => {
    if (!trackedField || !userId) return;
    let active = true;
    let pending = false;

    // Member 1 (Module 3) - Refresh pickup and complaint status
    // Refresh the pickup or complaint list while it is open.
    async function refreshTrackedRecords() {
      if (pending || foregroundRefreshes.current || document.visibilityState !== "visible") return;
      const version = requestVersion.current;
      pending = true;
      try {
        let path = "dashboard";
        if (trackedField === "complaints") path = "complaints";
        const result = await api(path);
        if (!active || version !== requestVersion.current) return;
        setData((current) => {
          if (current?.user?._id !== userId) return current;
          return { ...current, [trackedField]: result[trackedField] };
        });
      } catch {
        // Keep showing the last saved data if refresh fails.
      } finally {
        pending = false;
      }
    }

    if (trackedField === "complaints") refreshTrackedRecords();
    const timer = window.setInterval(refreshTrackedRecords, trackingRefreshInterval);
    document.addEventListener("visibilitychange", refreshTrackedRecords);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshTrackedRecords);
    };
  }, [trackedField, userId]);

  function go(next) {
    setScreen(next);
    setSidebar(false);
    window.scrollTo(0, 0);
  }

  function onNew(category = "") {
    setInitialCategory(category);
    go("request");
  }

  // Member 2 (Module 1) - Open the saved schedule after a successful update.
  function showSavedAvailability(availability) {
    setData((current) => {
      if (!current) return current;
      const updatedUser = { ...current.user, availability };
      return { ...current, user: updatedUser };
    });
    go("availability-saved");
  }

  async function refresh() {
    const version = ++requestVersion.current;
    foregroundRefreshes.current++;
    try {
      const result = await api("dashboard");
      if (version === requestVersion.current) setData(result);
    } finally {
      foregroundRefreshes.current--;
    }
  }

  async function reloadDashboard() {
    setRefreshing(true);
    try {
      await refresh();
      setNotice(null);
    } catch (error) {
      setNotice({ error: true, text: error.message });
    } finally {
      setRefreshing(false);
    }
  }

  // Save the changes and refresh the dashboard.
  async function mutate(path, method, body, message) {
    setNotice(null);
    let result;
    try {
      result = await api(path, method, body);
    } catch (error) {
      setNotice({ error: true, text: error.message });
      return null;
    }

    // The save has succeeded even if refreshing the list later fails.
    try {
      await refresh();
      if (message) setNotice({ text: message });
    } catch {
      setNotice({ error: true, text: "Change saved. Refresh the dashboard to see the latest data." });
    }
    return result;
  }

  async function signOut() {
    setLogoutBusy(true);
    try {
      await api("logout", "POST");
      requestVersion.current++;
      setData(null);
      setUser(null);
      setScreen("home");
      setSidebar(false);
      setNotice(null);
    } catch (error) {
      setNotice({ error: true, text: error.message });
    } finally {
      setLogoutBusy(false);
    }
  }

  function onAuth(account) {
    setNotice(null);
    setUser(account);
  }

  if (loading) return <main className="loading-screen"><Brand /><LoaderCircle className="spin" aria-label="Opening EcoCycle" /></main>;
  if (!user) return <AuthScreen onAuth={onAuth} />;
  const account = data?.user || user;
  const admin = account.role === "admin";
  const customer = account.role === "customer";
  function renderScreen() {
    if (!data) return null;
    if (admin && ["categories", "campaigns", "rewards"].includes(screen)) {
      return <ProgramManager key={screen} type={screen} data={data} mutate={mutate} />;
    }
    switch (screen) {
      case "home":
        return <Overview data={data} mutate={mutate} go={go} onNew={onNew} />;
      case "pickups":
        return <PickupList data={data} mutate={mutate} onNew={onNew} />;
      case "availability":
        return account.role === "collector" && <Availability user={account} timeZone={data.timeZone} mutate={mutate} onSaved={showSavedAvailability} />;
      case "availability-saved":
        return account.role === "collector" && <AvailabilitySummary user={account} timeZone={data.timeZone} onEdit={() => go("availability")} />;
      case "request":
        return <PickupRequest key={initialCategory} initialCategory={initialCategory} data={data} mutate={mutate} onCreated={() => go("pickups")} />;
      case "profile":
        return <Profile data={data} mutate={mutate} onAvailabilitySaved={showSavedAvailability} />;
      case "collectors":
        return <Directory data={data} />;
      case "accounts":
        return <Accounts data={data} mutate={mutate} />;
      case "complaints":
        return <Complaints data={data} mutate={mutate} />;
      case "reports":
        return <Reports data={data} />;
      case "rewards":
        return <Rewards data={data} mutate={mutate} />;
      case "campaigns":
        return <Campaigns data={data} onRequest={onNew} />;
      default:
        return null;
    }
  }

  let sidebarClass = "sidebar";
  if (sidebar) sidebarClass = "sidebar open";
  let refreshClass;
  if (refreshing) refreshClass = "spin";
  let noticeClass = "toast";
  let noticeRole = "status";
  if (notice?.error) {
    noticeClass = "toast error";
    noticeRole = "alert";
  }

  let content = renderScreen();
  if (!content) {
    if (notice?.error) {
      content = <button className="button" disabled={refreshing} onClick={reloadDashboard}>Retry dashboard</button>;
    } else {
      content = <p className="row muted"><LoaderCircle className="spin" size={19} /> Loading dashboard…</p>;
    }
  }
  // Build the menu buttons from the current user's allowed pages.
  const menuButtons = [];
  for (const route of menus[account.role]) {
    const [label, Icon] = routes[route];
    const selected = screen === route || (route === "availability" && screen === "availability-saved");
    let linkClass = "nav-link";
    let selectedPage;
    if (selected) {
      linkClass = "nav-link selected";
      selectedPage = "page";
    }
    menuButtons.push(
      <button key={route} className={linkClass} aria-current={selectedPage} onClick={() => go(route)}>
        <Icon size={19} /> {label}
      </button>
    );
  }
  return <div className="shell">
    <aside className={sidebarClass}>
      <div className="row between"><Brand /><button className="button icon mobile-only" aria-label="Close menu" onClick={() => setSidebar(false)}><X size={21} /></button></div>
      <nav aria-label="Dashboard">{menuButtons}</nav>
      <div className="user-area">
        <div className="row"><div className="avatar">{account.name.slice(0, 1).toUpperCase()}</div>
          <div><strong>{account.name}</strong><p>{roles[account.role]}</p></div></div>
        <button className="nav-link" disabled={logoutBusy} onClick={signOut}><LogOut size={18} /> Sign out</button>
      </div>
    </aside>
    {sidebar && <button type="button" className="sidebar-overlay" aria-label="Close menu" onClick={() => setSidebar(false)} />}
    <div className="main-column">
      <header className="topbar">
        <div className="row"><button className="button icon mobile-only" aria-label="Open menu" onClick={() => setSidebar(true)}><Menu size={21} /></button>
          <h1>{routes[screen][0]}</h1></div>
        <div className="row">
          {data && <button className="button icon" type="button" aria-label="Refresh dashboard" title="Refresh dashboard" disabled={refreshing}
            onClick={reloadDashboard}><RefreshCw size={18} className={refreshClass} /></button>}
          {customer && !["home", "request"].includes(screen) && <button className="button primary top-cta" onClick={() => onNew()}><Plus size={18} /> Request pickup</button>}
        </div>
      </header>
      <main className="dashboard-content">
        {content}
      </main>
    </div>
    {notice && <div className={noticeClass} role={noticeRole}>
      <span>{notice.text}</span><button className="button small icon" aria-label="Dismiss message" onClick={() => setNotice(null)}><X size={17} /></button>
    </div>}
  </div>;
}
