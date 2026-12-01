"use client";

import { useEffect, useState } from "react";
import { motion, useMotionValueEvent, useScroll, AnimatePresence } from "framer-motion";
import { Menu, X, Moon, Sun, User, LogOut, Search, Globe, BookOpen, ListChecks, CreditCard } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import MagneticButton from "./MagneticButton";
import BrandMark from "./BrandMark";
import { usePatientContext } from "@/contexts/PatientContext";
import { useLanguage, useUiStrings } from "@/contexts/LanguageContext";
import { APP_LANGS } from "@/lib/i18n/uiStrings";
import { useRoleUi } from "@/lib/i18n/roleStrings";
import { useRoleTheme } from "@/contexts/RoleThemeContext";
import { useQuizUi } from "@/lib/i18n/quizStrings";
import { useDashboardUi } from "@/lib/i18n/dashboardStrings";
import SearchModal from "./SearchModal";
import LibraryNavMenu, { libraryLinkHrefs } from "./LibraryNavMenu";
import { lazy } from "@/lib/lazy";
const supabase = lazy(() => createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
));

const linksBeforeLibrary = [
  { label: "Live demo", href: "/#demo" },
  { label: "Platform", href: "/#features" },
  { label: "Library", href: "/library/condition" },
  { label: "Trust", href: "/#trust" },
  { label: "Pricing", href: "/#pricing" },
];

const faqLink = { label: "FAQ", href: "/#faq" };

// The Library dropdown's own 16-section list + category grouping now lives
// in components/LibraryNavMenu.tsx (it grew too long to scroll as a flat
// list — see that file). Hrefs/labels are otherwise unchanged.

// Phygo World groups the broader ecosystem (research, events, shop) apart
// from the clinical/professional Library dropdown above.
const worldLinkHrefs = [
  { key: "science", href: "/dashboard/science" },
  { key: "events", href: "/dashboard/world/events" },
  { key: "shop", href: "/dashboard/shop" },
] as const;

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};


// One look for every navbar dropdown (Library, PHYGO World, language,
// profile): an opaque panel, so the page behind never shows through the text.
const MENU_PANEL =
  "rounded-2xl border border-black/[0.08] bg-white shadow-[0_24px_60px_-18px_rgba(15,23,42,0.35)] dark:border-white/10 dark:bg-[#15171e] dark:shadow-[0_24px_60px_-18px_rgba(0,0,0,0.7)]";
export default function Navbar() {
  const { scrollY } = useScroll();
  const router = useRouter();
  const [hidden, setHidden] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
    const [libraryOpen, setLibraryOpen] = useState(false);
  const [worldOpen, setWorldOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { currentPatient, setCurrentPatient } = usePatientContext();
  const pathname = usePathname();
  const isDashboard = pathname?.startsWith("/dashboard");
  // Falls back to Italian defaults when rendered outside /dashboard (no
  // LanguageProvider there) — usePatientContext's own defaultValue fallback
  // is the precedent for this pattern in this file.
  const { lang, setLang } = useLanguage();
  const ui = useUiStrings();
  const roleUi = useRoleUi();
  const quizUi = useQuizUi();
  const t = useDashboardUi();
  const [initials, setInitials] = useState("··");
  // Profile photo chosen on the Profile page (profiles.avatar_url, a public
  // Supabase Storage URL — see app/dashboard/profile/page.tsx). Falls back to
  // the existing gradient-initials button whenever no photo has been set.
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  // Role-aware primary navigation (PHYGO Student/Professional modes — see
  // sql/2026-09_role_aware.sql). practiceStage now comes from
  // RoleThemeProvider (contexts/RoleThemeContext.tsx), which also drives the
  // role-aware brand color (--brand-from/--brand-to, see app/globals.css) —
  // one shared fetch instead of Navbar keeping its own copy.
  const { practiceStage } = useRoleTheme();
  const isStudent = isDashboard && practiceStage === "student";

  // ACTIVE NAV STATE (Student navbar audit — "verifica active state della
  // voce selezionata"): none of the primary nav items previously reflected
  // the current route at all, desktop or mobile. Workspace/Quiz are single
  // routes so a simple startsWith check is enough; Library and World are
  // dropdown triggers whose "active" state means the current page is one of
  // the pages *inside* that dropdown, checked against each menu's own real
  // href list so this never drifts out of sync with what's actually in the
  // dropdown.
  const isWorkspaceNavActive = pathname?.startsWith("/dashboard/workspace") ?? false;
  const isQuizNavActive = pathname?.startsWith("/dashboard/quiz") ?? false;
  const isLibraryNavActive = libraryLinkHrefs.some((l) => pathname?.startsWith(l.href));
  const isWorldNavActive = worldLinkHrefs.some((l) => pathname?.startsWith(l.href));
  const isScheduleNavActive = pathname?.startsWith("/dashboard/agenda") ?? false;
  const isPatientsNavActive = pathname === "/dashboard";
  // Desktop underlined-link style: shared by Workspace/Quiz/Patients/Schedule
  // — the underline is permanently drawn in for the active route instead of
  // only appearing on hover.
  const desktopLinkClass = (active: boolean) =>
    `relative text-sm font-medium transition-colors group ${
      active ? "text-ink dark:text-white" : "text-ink/65 hover:text-ink dark:text-white/65 dark:hover:text-white"
    }`;
  const desktopUnderlineClass = (active: boolean) =>
    `absolute -bottom-1 left-0 h-px bg-ink/60 dark:bg-white/90 transition-all duration-300 ${
      active ? "w-full" : "w-0 group-hover:w-full"
    }`;
  // Same idea for the Library/World dropdown trigger buttons, which don't
  // use the underline treatment (they have a chevron instead).
  const desktopDropdownTriggerClass = (active: boolean) =>
    `relative text-sm font-medium transition-colors flex items-center gap-1 ${
      active ? "text-ink dark:text-white" : "text-ink/65 hover:text-ink dark:text-white/65 dark:hover:text-white"
    }`;
  // Mobile menu rows: no underline space, so active is a filled dot + full
  // opacity/weight instead.
  const mobileLinkClass = (active: boolean) =>
    `flex items-center gap-2 text-sm min-h-[44px] transition-colors ${
      active ? "font-semibold text-ink dark:text-white" : "font-medium text-ink/80 dark:text-white/80"
    }`;
  // Hover menus (Library, World, language, account) also open on click/tap and
  // from the keyboard: Enter/Space opens, Escape closes and focus leaving the
  // menu closes it. Before, they only reacted to mouse hover, so keyboard and
  // touch users could not reach Profile, Workspace or Sign out on tablets.
  const menuProps = (setter: (v: boolean) => void) => ({
    onMouseEnter: () => setter(true),
    onMouseLeave: () => setter(false),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        setter(false);
        (e.currentTarget.querySelector("button") as HTMLButtonElement | null)?.focus();
      }
    },
    onBlur: (e: React.FocusEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setter(false);
    },
  });
  const iconButtonClass =
    "flex h-10 w-10 items-center justify-center rounded-full text-ink/60 hover:text-ink hover:bg-ink/5 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/10 transition-colors";

  const [dark, setDark] = useState(() => {
    if (typeof window === "undefined") return true;
    const stored = window.localStorage.getItem("phygo-theme");
    if (stored) return stored === "dark";
    return true;
  });

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isDashboard) return;
    supabase.auth.getUser().then(({ data: { user } }) => {
      const displayName = user?.user_metadata?.display_name || user?.email || "";
      if (displayName) setInitials(getInitials(displayName));
      if (!user) return;
      supabase
        .from("profiles")
        .select("avatar_url")
        .eq("id", user.id)
        .maybeSingle()
        .then(({ data }) => {
          if (data?.avatar_url) setAvatarUrl(data.avatar_url);
        });
    });
  }, [isDashboard]);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push("/");
  };

  useMotionValueEvent(scrollY, "change", (latest) => {
    const previous = scrollY.getPrevious() ?? 0;
    setScrolled(latest > 8);
    if (latest > previous && latest > 160) setHidden(true);
    else setHidden(false);
  });

  useEffect(() => {
    if (open) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    const stored = window.localStorage.getItem("phygo-theme");
    setDark(stored ? stored === "dark" : true);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    window.localStorage.setItem("phygo-theme", dark ? "dark" : "light");
  }, [dark]);

  return (
    <motion.header
      animate={{ y: hidden ? -110 : 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="fixed top-0 inset-x-0 z-50 flex justify-center px-4 pt-4"
    >
      <nav
        className={`w-full max-w-5xl flex items-center justify-between rounded-xl2 px-4 sm:px-6 py-3 transition-all duration-500 ${
          scrolled ? "glass-strong shadow-soft" : "bg-transparent"
        }`}
      >
        <a
          href={isDashboard ? (isStudent ? "/dashboard/workspace" : "/dashboard") : "/"}
          className="shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C83FF]"
        >
          <BrandMark />
        </a>

        {/* From lg up only: between md and lg the logo, these links and the
            right-hand controls (with a current patient) did not fit and
            overlapped, so there they live in the menu below like on phones. */}
        <div className="hidden lg:flex min-w-0 items-center gap-6 whitespace-nowrap xl:gap-8">
          {!isDashboard &&
            linksBeforeLibrary.map((l) => (
              <a
                key={l.href}
                href={l.href}
                className="relative text-sm font-medium text-ink/65 hover:text-ink dark:text-white/65 dark:hover:text-white transition-colors group"
              >
                {l.label}
                <span className="absolute -bottom-1 left-0 h-px w-0 bg-ink/60 dark:bg-white/90 transition-all duration-300 group-hover:w-full" />
              </a>
            ))}

          {isDashboard && isStudent && (
            <a href="/dashboard/workspace" aria-current={isWorkspaceNavActive ? "page" : undefined} className={desktopLinkClass(isWorkspaceNavActive)}>
              {roleUi.nav.workspace}
              <span className={desktopUnderlineClass(isWorkspaceNavActive)} />
            </a>
          )}

          {isDashboard && !isStudent && (
            <a href="/dashboard" aria-current={isPatientsNavActive ? "page" : undefined} className={desktopLinkClass(isPatientsNavActive)}>
              {ui.nav.patients}
              <span className={desktopUnderlineClass(isPatientsNavActive)} />
            </a>
          )}

          {isDashboard && (
            <div className="relative" {...menuProps(setLibraryOpen)}>
              <button
                type="button"
                aria-current={isLibraryNavActive ? "page" : undefined}
                aria-expanded={libraryOpen}
                aria-haspopup="true"
                onClick={() => setLibraryOpen(true)}
                className={desktopDropdownTriggerClass(isLibraryNavActive)}
              >
                {ui.nav.library}
                <svg
                  aria-hidden="true"
                  width="10"
                  height="6"
                  viewBox="0 0 10 6"
                  fill="none"
                  className={`transition-transform ${libraryOpen ? "rotate-180" : ""}`}
                >
                  <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
              <AnimatePresence>
                {libraryOpen && (
                  // Centering (left-1/2 -translate-x-1/2) must live on a plain div, not on
                  // the motion.div: framer-motion writes its own `transform` inline style for
                  // the y animation, which clobbers Tailwind's translate-x entirely and left
                  // this menu offset to the right by half its width. The motion.div below only
                  // animates opacity/y; it is not what centers the panel.
                  <div className="absolute top-full left-1/2 -translate-x-1/2 pt-3 w-72 whitespace-normal">
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                    >
                      <div className={`${MENU_PANEL} p-2`}>
                        <LibraryNavMenu variant="desktop" />
                      </div>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Quiz sits AFTER Library per user request (Library first, then
              Quiz) — moved here rather than reordered via CSS so the
              Professional nav's Patients → Library → Schedule → World order
              (untouched on purpose) never depends on this block's position. */}
          {isDashboard && isStudent && (
            <a href="/dashboard/quiz" aria-current={isQuizNavActive ? "page" : undefined} className={desktopLinkClass(isQuizNavActive)}>
              {quizUi.navLabel}
              <span className={desktopUnderlineClass(isQuizNavActive)} />
            </a>
          )}

          {isDashboard && !isStudent && (
            <a href="/dashboard/agenda" aria-current={isScheduleNavActive ? "page" : undefined} className={desktopLinkClass(isScheduleNavActive)}>
              {ui.nav.schedule}
              <span className={desktopUnderlineClass(isScheduleNavActive)} />
            </a>
          )}

          {isDashboard && (
            <div className="relative" {...menuProps(setWorldOpen)}>
              <button
                type="button"
                aria-current={isWorldNavActive ? "page" : undefined}
                aria-expanded={worldOpen}
                aria-haspopup="true"
                onClick={() => setWorldOpen(true)}
                className={desktopDropdownTriggerClass(isWorldNavActive)}
              >
                {ui.nav.world}
                <svg
                  aria-hidden="true"
                  width="10"
                  height="6"
                  viewBox="0 0 10 6"
                  fill="none"
                  className={`transition-transform ${worldOpen ? "rotate-180" : ""}`}
                >
                  <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
              <AnimatePresence>
                {worldOpen && (
                  // Same centering fix as the Libreria menu above: keep left-1/2
                  // -translate-x-1/2 off the motion.div so framer-motion's own
                  // transform (for the y animation) doesn't override it.
                  // whitespace-normal: the desktop nav row is nowrap, which the
                  // descriptions inherited and ran out of the panel.
                  <div className="absolute top-full left-1/2 -translate-x-1/2 pt-3 w-72 whitespace-normal">
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                    >
                      <div className={`${MENU_PANEL} p-2`}>
                        {worldLinkHrefs.map((l) => (
                          <a
                            key={l.href}
                            href={l.href}
                            className="block rounded-xl px-3 py-2.5 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
                          >
                            <p className="text-sm font-semibold text-ink dark:text-white">{ui.worldLinks[l.key].label}</p>
                            <p className="text-xs text-ink/60 dark:text-white/50 mt-0.5">{ui.worldLinks[l.key].description}</p>
                          </a>
                        ))}
                      </div>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </div>
          )}

          {!isDashboard && (
            <a
              key={faqLink.href}
              href={faqLink.href}
              className="relative text-sm font-medium text-ink/65 hover:text-ink dark:text-white/65 dark:hover:text-white transition-colors group"
            >
              {faqLink.label}
              <span className="absolute -bottom-1 left-0 h-px w-0 bg-ink/60 dark:bg-white/90 transition-all duration-300 group-hover:w-full" />
            </a>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {currentPatient && (
            <div className="hidden sm:flex items-center gap-1.5 rounded-full pl-1 pr-2 py-1 bg-[#7C83FF]/10 text-[#7C83FF]">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#7C83FF] text-white">
                <User size={12} />
              </span>
              <span className="text-xs font-semibold max-w-[100px] truncate">
                {currentPatient.name}
              </span>
              <button
                type="button"
                aria-label={t.nav.clearPatient}
                onClick={() => setCurrentPatient(null)}
                className="-my-1 flex h-7 w-7 items-center justify-center rounded-full hover:bg-[#7C83FF]/20 transition-colors"
              >
                <X size={11} />
              </button>
            </div>
          )}

                   {isDashboard && (
            <button
              type="button"
              aria-label={t.nav.search}
              onClick={() => setSearchOpen(true)}
              data-cursor-hover
              className={iconButtonClass}
            >
              <Search size={17} />
            </button>
          )}

          {isDashboard && (
            <div className="relative hidden sm:block" {...menuProps(setLangOpen)}>
              <button
                type="button"
                aria-label={t.nav.changeLanguage}
                aria-expanded={langOpen}
                aria-haspopup="true"
                onClick={() => setLangOpen(true)}
                data-cursor-hover
                className="flex items-center gap-1 h-10 px-2.5 rounded-full text-ink/60 hover:text-ink hover:bg-ink/5 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/10 transition-colors text-[11px] font-bold uppercase tracking-wide"
              >
                <Globe size={15} />
                {lang}
              </button>
              <AnimatePresence>
                {langOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="absolute top-full right-0 pt-3 w-40"
                  >
                    <div className={`${MENU_PANEL} p-1.5 flex items-center gap-1`}>
                      {APP_LANGS.map((l) => (
                        <button
                          key={l}
                          type="button"
                          onClick={() => setLang(l)}
                          aria-current={l === lang ? "true" : undefined}
                          className={`flex-1 rounded-lg py-2 text-[11px] font-bold uppercase tracking-wide transition-colors ${
                            l === lang
                              ? "bg-gradient-to-r from-[var(--brand-from)] to-[var(--brand-to)] text-white brand-glow"
                              : "text-ink/55 dark:text-white/40 hover:text-ink dark:hover:text-white"
                          }`}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          <button
            type="button"
            aria-label={t.nav.toggleTheme}
            onClick={() => setDark((d) => !d)}
            data-cursor-hover
            className={iconButtonClass}
          >
            {mounted ? (dark ? <Sun size={17} /> : <Moon size={17} />) : <span className="block h-[17px] w-[17px]" />}
          </button>

          {isDashboard ? (
            <div className="relative hidden sm:block" {...menuProps(setAccountOpen)}>
              <button
                type="button"
                aria-label={t.nav.account}
                aria-expanded={accountOpen}
                aria-haspopup="true"
                onClick={() => setAccountOpen(true)}
                className={`flex h-10 w-10 items-center justify-center overflow-hidden rounded-full text-white text-xs font-bold brand-glow ${avatarUrl ? "ring-2 ring-white/70 dark:ring-white/10" : ""}`}
                style={avatarUrl ? undefined : { background: "linear-gradient(135deg, color-mix(in srgb, var(--brand-from) 100%, white 20%) 0%, var(--brand-from) 45%, var(--brand-to) 100%)" }}
              >
                {avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </button>
              <AnimatePresence>
                {accountOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="absolute top-full right-0 pt-3 w-44"
                  >
                    <div className={`${MENU_PANEL} p-1.5`}>
                      <a
                        href="/dashboard/profile"
                        className="w-full flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-ink/70 dark:text-white/70 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
                      >
                        <User size={14} />
                        {ui.nav.profile}
                      </a>
                      <a
                        href="/dashboard/billing"
                        className="w-full flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-ink/70 dark:text-white/70 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
                      >
                        <CreditCard size={14} />
                        {ui.nav.billing}
                      </a>
                      {!isStudent && (
                        <a
                          href="/dashboard/workspace"
                          className="w-full flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-ink/70 dark:text-white/70 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
                        >
                          <BookOpen size={14} />
                          {roleUi.nav.workspace}
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="w-full flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-ink/70 dark:text-white/70 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
                      >
                        <LogOut size={14} />
                        {ui.nav.signOut}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <MagneticButton
              href={`/login?mode=signup&lang=${lang}`}
              strength={10}
              className="hidden sm:inline-flex items-center rounded-full bg-ink dark:bg-white text-white dark:text-ink text-sm font-semibold px-4 py-2 shadow-soft hover:shadow-lift transition-shadow"
            >
              Start Free
            </MagneticButton>
          )}

          <button
            type="button"
            aria-label={open ? t.nav.closeMenu : t.nav.openMenu}
            aria-expanded={open}
            aria-controls="mobile-nav-menu"
            onClick={() => setOpen((o) => !o)}
            className="lg:hidden flex h-10 w-10 items-center justify-center rounded-full text-ink dark:text-white"
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </nav>

      {currentPatient && (
        <div className="sm:hidden absolute top-16 left-4 right-4 flex items-center justify-center gap-1.5 rounded-full pl-3 pr-1 py-1.5 bg-[#7C83FF]/10 text-[#7C83FF]">
          <User size={12} />
          <span className="min-w-0 truncate text-xs font-semibold">{ui.nav.currentPatient}: {currentPatient.name}</span>
          <button
            type="button"
            aria-label={t.nav.clearPatient}
            onClick={() => setCurrentPatient(null)}
            className="-my-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-[#7C83FF]/20 transition-colors"
          >
            <X size={11} />
          </button>
        </div>
      )}

      {open && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          id="mobile-nav-menu"
          className="absolute top-16 left-4 right-4 max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain rounded-xl2 border border-black/10 dark:border-white/10 bg-white/[0.97] dark:bg-[#14161c]/[0.97] backdrop-blur-2xl shadow-soft p-4 flex flex-col gap-1 lg:hidden"
        >
          {!isDashboard &&
            linksBeforeLibrary.map((l) => (
              <a
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="text-sm font-medium text-ink/80 dark:text-white/80 py-1.5"
              >
                {l.label}
              </a>
            ))}

          {isDashboard && isStudent && (
            <a
              href="/dashboard/workspace"
              onClick={() => setOpen(false)}
              aria-current={isWorkspaceNavActive ? "page" : undefined}
              className={mobileLinkClass(isWorkspaceNavActive)}
            >
              {roleUi.nav.workspace}
            </a>
          )}

          {isDashboard && !isStudent && (
            <a
              href="/dashboard"
              onClick={() => setOpen(false)}
              aria-current={isPatientsNavActive ? "page" : undefined}
              className={mobileLinkClass(isPatientsNavActive)}
            >
              {ui.nav.patients}
            </a>
          )}

          {isDashboard && <div className="h-px bg-ink/10 dark:bg-white/10 my-1" />}

          {isDashboard && <LibraryNavMenu variant="mobile" onNavigate={() => setOpen(false)} />}

          {/* Quiz sits AFTER Library per user request — see the matching
              comment in the desktop nav above. */}
          {isDashboard && isStudent && (
            <a
              href="/dashboard/quiz"
              onClick={() => setOpen(false)}
              aria-current={isQuizNavActive ? "page" : undefined}
              className={mobileLinkClass(isQuizNavActive)}
            >
              <ListChecks size={14} />
              {quizUi.navLabel}
            </a>
          )}

          {isDashboard && <div className="h-px bg-ink/10 dark:bg-white/10 my-1" />}

          {isDashboard &&
            worldLinkHrefs.map((l) => {
              const active = pathname?.startsWith(l.href) ?? false;
              return (
                <a
                  key={l.href}
                  href={l.href}
                  onClick={() => setOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={mobileLinkClass(active)}
                >
                  {ui.worldLinks[l.key].label}
                </a>
              );
            })}

          {isDashboard && !isStudent && (
            <>
              <div className="h-px bg-ink/10 dark:bg-white/10 my-1" />
              <a
                href="/dashboard/agenda"
                onClick={() => setOpen(false)}
                aria-current={isScheduleNavActive ? "page" : undefined}
                className={mobileLinkClass(isScheduleNavActive)}
              >
                {ui.nav.schedule}
              </a>
            </>
          )}

          {isDashboard && !isStudent && (
            <>
              <div className="h-px bg-ink/10 dark:bg-white/10 my-1" />
              <a
                href="/dashboard/workspace"
                onClick={() => setOpen(false)}
                aria-current={isWorkspaceNavActive ? "page" : undefined}
                className={mobileLinkClass(isWorkspaceNavActive)}
              >
                <BookOpen size={14} />
                {roleUi.nav.workspace}
              </a>
            </>
          )}

          {isDashboard && (
            <>
              <div className="h-px bg-ink/10 dark:bg-white/10 my-1" />
              <div className="flex items-center gap-1">
                {APP_LANGS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLang(l)}
                    aria-current={l === lang ? "true" : undefined}
                    className={`flex-1 rounded-lg min-h-[40px] text-xs font-bold uppercase tracking-wide transition-colors ${
                      l === lang
                        ? "bg-gradient-to-r from-[var(--brand-from)] to-[var(--brand-to)] text-white brand-glow"
                        : "text-ink/55 dark:text-white/40"
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </>
          )}

          {!isDashboard && (
            <>
              <div className="h-px bg-ink/10 dark:bg-white/10 my-1" />
              <a
                href={faqLink.href}
                onClick={() => setOpen(false)}
                className="text-sm font-medium text-ink/80 dark:text-white/80 py-1.5"
              >
                {faqLink.label}
              </a>
            </>
          )}

          {isDashboard && (
            <a
              href="/dashboard/profile"
              onClick={() => setOpen(false)}
              aria-current={pathname?.startsWith("/dashboard/profile") ? "page" : undefined}
              className={mobileLinkClass(pathname?.startsWith("/dashboard/profile") ?? false)}
            >
              <User size={14} />
              {ui.nav.profile}
            </a>
          )}

          {isDashboard && (
            <a
              href="/dashboard/billing"
              onClick={() => setOpen(false)}
              aria-current={pathname?.startsWith("/dashboard/billing") ? "page" : undefined}
              className={mobileLinkClass(pathname?.startsWith("/dashboard/billing") ?? false)}
            >
              <CreditCard size={14} />
              {ui.nav.billing}
            </a>
          )}

          {isDashboard ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                handleSignOut();
              }}
              className="flex items-center justify-center gap-2 rounded-full bg-ink dark:bg-white text-white dark:text-ink text-sm font-semibold px-4 min-h-[44px] mt-2"
            >
              <LogOut size={14} />
              {ui.nav.signOut}
            </button>
          ) : (
            <a
              href={`/login?mode=signup&lang=${lang}`}
              onClick={() => setOpen(false)}
              className="inline-flex items-center justify-center rounded-full bg-ink dark:bg-white text-white dark:text-ink text-sm font-semibold px-4 py-2 mt-1"
            >
              Start Free
            </a>
          )}
                </motion.div>
      )}

      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </motion.header>
  );
}
