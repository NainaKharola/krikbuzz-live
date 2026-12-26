import { NavLink, Link, Outlet, useNavigate } from 'react-router-dom';
import {
  Radio,
  Target,
  Trophy,
  MessageSquare,
  Sparkles,
  LogOut,
  LogIn,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useMatchStream } from '../hooks/useMatchStream.jsx';
import { ConnectionStatus } from '../components/ConnectionStatus.jsx';

const NAV_ITEMS = [
  { to: '/live', label: 'Match Centre', icon: Radio },
  { to: '/predictions', label: 'Predictions', icon: Target },
  { to: '/leaderboard', label: 'Leaderboard', icon: Trophy },
  { to: '/chat', label: 'Fan Chat', icon: MessageSquare },
  { to: '/ask', label: 'Ask AI', icon: Sparkles },
];

export function AppLayout() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const { connectionStatus, lastSeq } = useMatchStream();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-navy-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 shrink-0 group">
            <div className="w-9 h-9 rounded-xl bg-pitch-500 flex items-center justify-center shadow-lg shadow-pitch-500/20 group-hover:scale-105 transition-transform">
              <Radio className="w-5 h-5 text-navy-950 stroke-[2.5]" aria-hidden="true" />
            </div>
            <div className="leading-none">
              <span className="font-extrabold tracking-tight text-lg text-white">
                Krikbuzz<span className="text-pitch-400">Live</span>
              </span>
              <span className="hidden sm:block text-[10px] uppercase tracking-widest text-slate-400 font-semibold mt-0.5">
                Real-Time Cricket
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav aria-label="Main navigation" className="hidden md:flex items-center gap-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-pitch-500/15 text-pitch-400 border border-pitch-500/30'
                      : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
                  }`
                }
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                {label}
              </NavLink>
            ))}
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2.5">
            <ConnectionStatus status={connectionStatus} lastSeq={lastSeq} />

            {isAuthenticated ? (
              <div className="flex items-center gap-2">
                <div className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-navy-900 border border-white/10 text-xs">
                  {isAdmin && (
                    <ShieldCheck className="w-3.5 h-3.5 text-pitch-400" title="Admin account" />
                  )}
                  <span className="text-slate-200 font-medium max-w-[110px] truncate">
                    {user?.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Log out"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-navy-800 hover:bg-navy-700 border border-white/10 text-xs font-medium text-slate-200 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </div>
            ) : (
              <Link
                to="/auth"
                className="btn-primary !py-1.5 !px-3.5 text-xs"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10">
        <Outlet />
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-navy-950/95 backdrop-blur-md"
      >
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition-colors ${
                  isActive ? 'text-pitch-400' : 'text-slate-400 hover:text-slate-200'
                }`
              }
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span className="truncate max-w-full px-1">{label.split(' ')[0]}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
