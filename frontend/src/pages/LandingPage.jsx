import { Link } from 'react-router-dom';
import {
  Radio,
  ArrowRight,
  Target,
  Trophy,
  MessageSquare,
  Sparkles,
  Zap,
  ShieldCheck,
} from 'lucide-react';
import { useMatchStream } from '../hooks/useMatchStream.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const FEATURES = [
  {
    icon: Zap,
    title: 'Zero-Drop WebSocket Stream',
    desc: 'Every ball is persisted to PostgreSQL before broadcast, with sequence-based replay on reconnect.',
  },
  {
    icon: Target,
    title: 'Next-Over Predictions',
    desc: 'Predict 0-5, 6-10, or 11+ runs before each over begins. Score 10 pts exact or 3 pts adjacent.',
  },
  {
    icon: MessageSquare,
    title: 'Moderated Fan Chat',
    desc: 'Real-time match chat protected by per-user rate limiting and transparent AI safety moderation.',
  },
  {
    icon: Sparkles,
    title: 'SQL-Grounded Ask AI',
    desc: 'Ask natural-language match questions answered strictly from live PostgreSQL stats—zero hallucination.',
  },
];

export function LandingPage() {
  const { match } = useMatchStream();
  const { isAuthenticated } = useAuth();

  return (
    <div className="min-h-screen flex flex-col">
      {/* Minimal Landing Nav */}
      <header className="max-w-7xl w-full mx-auto px-4 sm:px-6 h-20 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-pitch-500 flex items-center justify-center shadow-lg shadow-pitch-500/20">
            <Radio className="w-5 h-5 text-navy-950 stroke-[2.5]" aria-hidden="true" />
          </div>
          <span className="font-extrabold tracking-tight text-xl text-white">
            Krikbuzz<span className="text-pitch-400">Live</span>
          </span>
        </Link>

        <div className="flex items-center gap-3">
          {isAuthenticated ? (
            <Link to="/live" className="btn-primary text-sm">
              Enter Match Centre
              <ArrowRight className="w-4 h-4" />
            </Link>
          ) : (
            <>
              <Link to="/auth?mode=login" className="btn-secondary text-sm !py-2">
                Log in
              </Link>
              <Link to="/auth?mode=signup" className="btn-primary text-sm !py-2">
                Sign up
              </Link>
            </>
          )}
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-8 pb-16 sm:pt-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-pitch-500/10 border border-pitch-500/30 text-pitch-400 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-pitch-400 animate-pulse-live" />
              Always-Live Match Simulator Running Every 3s
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.08] text-white">
              Cricket broadcasting,{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-pitch-400 to-emerald-300">
                rebuilt in real time.
              </span>
            </h1>

            <p className="text-base sm:text-lg text-slate-300 max-w-2xl leading-relaxed">
              Experience ball-by-ball WebSocket commentary with guaranteed sequence ordering,
              predict every upcoming over for leaderboard glory, chat with fans live, and query
              verified match stats with AI.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link to="/live" className="btn-primary text-base !px-6 !py-3">
                Watch Live Match
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to="/auth?mode=signup" className="btn-secondary text-base !px-6 !py-3">
                Create Free Fan Account
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-2 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-pitch-400" />
                JWT + bcrypt secured
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-pitch-400" />
                Live PostgreSQL leaderboard
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-pitch-400" />
                Auto-reconnect replay
              </span>
            </div>
          </div>

          {/* Live Demo Match Card */}
          <div className="lg:col-span-5">
            <Link
              to="/live"
              className="block card-hover p-6 space-y-5 relative overflow-hidden group"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse-live" />
                  Live Demo Match
                </span>
                <span className="font-mono text-xs text-slate-400">ID: demo</span>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-pitch-500/20 border border-pitch-500/40 flex items-center justify-center font-mono font-bold text-sm text-pitch-400">
                      {match?.team_a_short || 'MUM'}
                    </div>
                    <div>
                      <p className="font-bold text-white">{match?.team_a || 'Mumbai Strikers'}</p>
                      <p className="text-xs text-slate-400">Innings 1</p>
                    </div>
                  </div>
                  <span className="font-mono text-xl font-bold text-white">
                    {match
                      ? match.current_innings === 1
                        ? `${match.total_runs}/${match.wickets}`
                        : `${match.innings1?.runs ?? 0}/${match.innings1?.wickets ?? 0}`
                      : '--/--'}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-navy-800 border border-white/10 flex items-center justify-center font-mono font-bold text-sm text-slate-300">
                      {match?.team_b_short || 'BLR'}
                    </div>
                    <div>
                      <p className="font-bold text-white">{match?.team_b || 'Bengaluru Blazers'}</p>
                      <p className="text-xs text-slate-400">Innings 2</p>
                    </div>
                  </div>
                  <span className="font-mono text-xl font-bold text-slate-300">
                    {match && match.current_innings === 2
                      ? `${match.total_runs}/${match.wickets}`
                      : 'Yet to bat'}
                  </span>
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 flex items-center justify-between text-sm">
                <span className="text-slate-400 font-mono">
                  {match ? `OV ${match.overs} • RR ${Number(match.run_rate || 0).toFixed(2)}` : 'Streaming live...'}
                </span>
                <span className="inline-flex items-center gap-1 text-pitch-400 font-semibold group-hover:translate-x-1 transition-transform">
                  Open Centre
                  <ArrowRight className="w-4 h-4" />
                </span>
              </div>
            </Link>
          </div>
        </div>

        {/* Feature Grid */}
        <section aria-label="Platform capabilities" className="mt-16 sm:mt-24 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {FEATURES.map(({ icon: Icon, title, desc }) => (
            <div key={title} className="card p-5 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-pitch-500/15 border border-pitch-500/30 flex items-center justify-center">
                <Icon className="w-5 h-5 text-pitch-400" aria-hidden="true" />
              </div>
              <h2 className="font-bold text-white text-base">{title}</h2>
              <p className="text-sm text-slate-400 leading-relaxed">{desc}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
