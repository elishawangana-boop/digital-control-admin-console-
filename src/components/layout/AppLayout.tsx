import { useMemo, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  MessageSquare,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import { useAuth } from '@/src/context/AuthContext';
import { APP_IDENTITY, NAV_ITEMS, ROLE_LABELS } from '@/src/config/constants';
import { cn } from '@/src/lib/utils';
import { StatusLabel } from '@/src/components/ui/Primitives';

const ICON_MAP: Record<string, ReactNode> = {
  '/': <LayoutDashboard className="h-4 w-4 shrink-0" />,
  '/users': <Users className="h-4 w-4 shrink-0" />,
  '/analytics': <BarChart3 className="h-4 w-4 shrink-0" />,
  '/diagnostics': <Activity className="h-4 w-4 shrink-0" />,
  '/support': <LifeBuoy className="h-4 w-4 shrink-0" />,
  '/community': <MessageSquare className="h-4 w-4 shrink-0" />,
  '/subscriptions': <CreditCard className="h-4 w-4 shrink-0" />,
  '/configuration': <SlidersHorizontal className="h-4 w-4 shrink-0" />,
  '/notifications': <Bell className="h-4 w-4 shrink-0" />,
  '/administrators': <ShieldCheck className="h-4 w-4 shrink-0" />,
  '/audit-logs': <ScrollText className="h-4 w-4 shrink-0" />,
  '/settings': <Settings className="h-4 w-4 shrink-0" />,
};

export function AppLayout({ children }: { children: ReactNode }) {
  const { adminProfile, hasPermission, isPreviewMode, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');

  const allowedItems = useMemo(
    () => NAV_ITEMS.filter((item) => hasPermission(item.permission)),
    [hasPermission]
  );

  const groupedItems = useMemo(
    () => ({
      primary: allowedItems.filter((i) => i.group === 'primary'),
      operations: allowedItems.filter((i) => i.group === 'operations'),
      governance: allowedItems.filter((i) => i.group === 'governance'),
    }),
    [allowedItems]
  );

  const currentNav =
    NAV_ITEMS.find((item) =>
      item.path === '/' ? location.pathname === '/' : location.pathname.startsWith(item.path)
    ) ?? NAV_ITEMS[0];

  const searchMatches = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return [];
    return allowedItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.path.toLowerCase().includes(q)
    );
  }, [allowedItems, quickQuery]);

  const handleSignOut = async () => {
    setMenuOpen(false);
    await signOut();
    navigate('/');
  };

  const renderNavGroup = (label: string, items: typeof allowedItems, isMobile: boolean) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-1">
        {(!collapsed || isMobile) && (
          <p className="px-3 pb-1.5 pt-3 text-[11px] font-medium text-[#6F768C]">
            {label}
          </p>
        )}
        {items.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === '/'}
            onClick={() => isMobile && setMobileOpen(false)}
            title={collapsed && !isMobile ? item.label : undefined}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors duration-150 min-h-[42px]',
                collapsed && !isMobile && 'justify-center px-2',
                isActive
                  ? 'bg-[#1F2333] text-[#F1F3F9] border border-[#323852]'
                  : 'text-[#A5AAB9] border border-transparent hover:bg-[#171A27] hover:text-[#F1F3F9]'
              )
            }
          >
            {ICON_MAP[item.path]}
            {(!collapsed || isMobile) && (
              <span className="truncate">{item.label}</span>
            )}
          </NavLink>
        ))}
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-[#0C0E17] text-[#F1F3F9]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen shrink-0 border-r border-[#1F2333] bg-[#0F121D] transition-[width] duration-200',
          collapsed ? 'w-[76px]' : 'w-[256px]'
        )}
      >
        <div
          className={cn(
            'flex h-16 items-center border-b border-[#1F2333] px-4',
            collapsed ? 'justify-center' : 'justify-between gap-2'
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size={30} />
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#F1F3F9]">
                  {APP_IDENTITY.name}
                </p>
                <p className="truncate text-[11px] text-[#80879E]">
                  {APP_IDENTITY.developer}
                </p>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="rounded-lg p-1.5 text-[#80879E] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
              aria-label="Collapse sidebar"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Primary navigation">
          {renderNavGroup('Core', groupedItems.primary, false)}
          {renderNavGroup('Operations', groupedItems.operations, false)}
          {renderNavGroup('Governance', groupedItems.governance, false)}
        </nav>

        <div className="border-t border-[#1F2333] p-3">
          {collapsed ? (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="flex w-full items-center justify-center rounded-lg p-2.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
              aria-label="Expand sidebar"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <div className="rounded-lg bg-[#171A27] border border-[#272C40] px-3 py-2.5">
              <p className="truncate text-xs font-medium text-[#F1F3F9]">
                {adminProfile?.displayName}
              </p>
              <p className="truncate text-[11px] text-[#80879E]">
                {isPreviewMode
                  ? 'Preview Shell · Read-Only'
                  : adminProfile
                    ? ROLE_LABELS[adminProfile.role]
                    : ''}
              </p>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            className="fixed inset-0 bg-[#06070D]/75 backdrop-blur-sm"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-[280px] max-w-[85vw] flex-col bg-[#0F121D] border-r border-[#272C40]">
            <div className="flex h-16 items-center justify-between border-b border-[#1F2333] px-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo size={28} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#F1F3F9]">
                    {APP_IDENTITY.name}
                  </p>
                  <p className="truncate text-[11px] text-[#80879E]">
                    {APP_IDENTITY.developer}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Mobile navigation">
              {renderNavGroup('Core', groupedItems.primary, true)}
              {renderNavGroup('Operations', groupedItems.operations, true)}
              {renderNavGroup('Governance', groupedItems.governance, true)}
            </nav>

            <div className="border-t border-[#1F2333] p-4">
              <p className="truncate text-xs font-medium text-[#F1F3F9]">
                {adminProfile?.displayName}
              </p>
              <p className="truncate text-[11px] text-[#80879E]">
                {adminProfile?.email}
              </p>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="mt-3 flex w-full min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#2F354D] bg-[#1F2333] px-3 py-2 text-xs font-medium text-[#F1F3F9] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{isPreviewMode ? 'Exit preview' : 'Sign out'}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#1F2333] bg-[#0C0E17]/95 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#272C40] bg-[#171A27] text-[#F1F3F9] lg:hidden cursor-pointer shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#F1F3F9]">
                {currentNav.label}
              </p>
              <p className="hidden sm:block truncate text-[11px] text-[#80879E]">
                {APP_IDENTITY.consoleName} · {APP_IDENTITY.firebaseProjectId}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {/* Quick jump search (desktop) */}
            <div className="relative hidden md:block w-56 lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F768C]" />
              <input
                type="search"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchMatches.length > 0) {
                    navigate(searchMatches[0].path);
                    setQuickQuery('');
                  } else if (e.key === 'Escape') {
                    setQuickQuery('');
                  }
                }}
                placeholder="Jump to section…"
                aria-label="Jump to console section"
                className="h-9 w-full rounded-lg border border-[#272C40] bg-[#171A27] pl-9 pr-3 text-xs text-[#F1F3F9] placeholder-[#6F768C] focus:border-[#9164FF] focus:outline-none"
              />
              {searchMatches.length > 0 && (
                <div className="absolute right-0 top-11 z-40 w-full rounded-lg border border-[#2F354D] bg-[#171A27] py-1">
                  {searchMatches.map((match) => (
                    <button
                      key={match.path}
                      type="button"
                      onClick={() => {
                        navigate(match.path);
                        setQuickQuery('');
                      }}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs text-[#F1F3F9] hover:bg-[#1F2333] cursor-pointer"
                    >
                      {ICON_MAP[match.path]}
                      <span>{match.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {hasPermission('notifications.manage') && (
              <button
                type="button"
                onClick={() => navigate('/notifications')}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#272C40] bg-[#171A27] text-[#A5AAB9] hover:text-[#F1F3F9] hover:bg-[#1F2333] cursor-pointer"
                aria-label="Open notifications"
                title="Notifications"
              >
                <Bell className="h-4 w-4" />
              </button>
            )}

            {/* Account dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="flex h-9 items-center gap-2.5 rounded-lg border border-[#272C40] bg-[#171A27] px-3 text-xs font-medium text-[#F1F3F9] hover:bg-[#1F2333] cursor-pointer whitespace-nowrap"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
              >
                <span className="max-w-[110px] sm:max-w-[160px] truncate">
                  {adminProfile?.displayName ?? 'Admin'}
                </span>
              </button>
              {menuOpen && (
                <>
                  <button
                    type="button"
                    aria-label="Close account menu"
                    className="fixed inset-0 z-30 cursor-default"
                    onClick={() => setMenuOpen(false)}
                  />
                  <div
                    role="menu"
                    className="absolute right-0 top-11 z-40 w-60 rounded-xl border border-[#2F354D] bg-[#171A27] p-2"
                  >
                    <div className="border-b border-[#272C40] px-3 py-2.5">
                      <p className="truncate text-xs font-semibold text-[#F1F3F9]">
                        {adminProfile?.displayName}
                      </p>
                      <p className="truncate text-[11px] text-[#80879E]">
                        {adminProfile?.email}
                      </p>
                      <p className="mt-1.5 text-[11px] font-medium text-[#B599FF]">
                        {isPreviewMode
                          ? 'Interface preview (unverified)'
                          : adminProfile
                            ? ROLE_LABELS[adminProfile.role]
                            : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        navigate('/settings');
                      }}
                      className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-[#F1F3F9] hover:bg-[#1F2333] cursor-pointer"
                    >
                      <Settings className="h-3.5 w-3.5 text-[#A5AAB9]" />
                      <span>Settings &amp; Profile</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleSignOut()}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-[#F56473] hover:bg-[#F56473]/10 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>{isPreviewMode ? 'Exit preview' : 'Sign out'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Honest Preview Notice */}
        {isPreviewMode && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#FFAF50]/25 bg-[#FFAF50]/8 px-4 py-2.5 sm:px-6 lg:px-8">
            <StatusLabel
              tone="warning"
              label="Interface preview mode — displaying zero fabricated data; live writes disabled until backend admin verification is configured"
              className="whitespace-normal"
            />
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="text-xs font-semibold text-[#FFAF50] underline underline-offset-4 hover:text-[#FFD091] cursor-pointer whitespace-nowrap"
            >
              Return to sign in
            </button>
          </div>
        )}

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>

        <footer className="mt-auto border-t border-[#1F2333] px-4 py-4 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-[1440px] flex-col gap-1 text-xs text-[#6F768C] sm:flex-row sm:items-center sm:justify-between">
            <span>
              {APP_IDENTITY.name} · {APP_IDENTITY.developer} — {APP_IDENTITY.developerTagline}
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              {APP_IDENTITY.androidApplicationId} · {APP_IDENTITY.functionsRegion}
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
