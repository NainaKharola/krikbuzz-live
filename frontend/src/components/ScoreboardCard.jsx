import { Activity, Shield, Target } from 'lucide-react';
import { BallBadge } from './BallBadge.jsx';

function TeamCrest({ short, active }) {
  return (
    <div
      className={`w-11 h-11 rounded-xl flex items-center justify-center font-mono font-bold text-sm border shrink-0 ${
        active
          ? 'bg-pitch-500/20 text-pitch-400 border-pitch-500/50'
          : 'bg-navy-800 text-slate-300 border-white/10'
      }`}
    >
      {short}
    </div>
  );
}

export function ScoreboardCard({ match, balls = [] }) {
  if (!match) return null;

  const currentCycleBalls = balls.filter(
    (b) => Number(b.cycle_number) === Number(match.cycle_number)
  );
  const lastSixBalls = currentCycleBalls.slice(-6);
  const battingTeam = match.current_innings === 1 ? match.team_a : match.team_b;
  const battingShort = match.current_innings === 1 ? match.team_a_short : match.team_b_short;
  const bowlingTeam = match.current_innings === 1 ? match.team_b : match.team_a;
  const bowlingShort = match.current_innings === 1 ? match.team_b_short : match.team_a_short;

  const strikerStats = match.stats?.batters?.find((b) => b.name === match.striker);
  const nonStrikerStats = match.stats?.batters?.find((b) => b.name === match.non_striker);
  const bowlerStats = match.stats?.bowlers?.find((bw) => bw.name === match.bowler);

  const requiredRuns =
    match.current_innings === 2 && match.target
      ? Math.max(0, match.target - match.total_runs)
      : null;
  const ballsRemaining = Math.max(0, match.overs_limit * 6 - match.legal_balls);

  return (
    <section
      aria-label="Live Match Scoreboard"
      className="card overflow-hidden border-pitch-500/25"
    >
      {/* Top Broadcast Strip */}
      <div className="px-5 py-3 bg-navy-950/70 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-xs font-bold uppercase tracking-wider">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse-live" />
            Live
          </span>
          <span className="text-xs sm:text-sm text-slate-300 font-medium truncate">
            {match.title}
          </span>
        </div>
        <span className="text-xs text-slate-400 font-mono">
          Innings {match.current_innings} • {match.overs_limit} Overs
        </span>
      </div>

      {/* Main Score Grid */}
      <div className="p-5 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Batting Score */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center gap-3.5">
              <TeamCrest short={battingShort} active />
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-wider text-pitch-400 font-semibold">
                  Batting Now
                </p>
                <h1 className="text-xl sm:text-2xl font-bold text-white truncate">
                  {battingTeam}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2">
              <div className="font-mono text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
                {match.total_runs}
                <span className="text-pitch-400">/</span>
                {match.wickets}
              </div>
              <div className="font-mono text-lg sm:text-xl text-slate-300">
                ({match.overs} <span className="text-xs text-slate-400 uppercase">ov</span>)
              </div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-navy-800 border border-white/10 text-sm">
                <Activity className="w-4 h-4 text-pitch-400" aria-hidden="true" />
                <span className="text-slate-400">CRR</span>
                <span className="font-mono font-bold text-white">
                  {Number(match.run_rate || 0).toFixed(2)}
                </span>
              </div>
            </div>

            {/* Secondary Team / Target Info */}
            <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm text-slate-300">
              <div className="inline-flex items-center gap-2">
                <TeamCrest short={bowlingShort} active={false} />
                <div>
                  <span className="text-slate-400 block text-xs">Bowling</span>
                  <span className="font-semibold text-white">
                    {bowlingTeam}
                    {match.current_innings === 2 &&
                      ` (${match.innings1?.runs}/${match.innings1?.wickets} in ${match.innings1?.overs})`}
                  </span>
                </div>
              </div>
              {requiredRuns !== null && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-pitch-500/15 border border-pitch-500/40 text-pitch-300 font-medium">
                  <Target className="w-4 h-4" aria-hidden="true" />
                  Need {requiredRuns} runs in {ballsRemaining} balls (Target {match.target})
                </span>
              )}
            </div>

            {match.last_result_summary && (
              <p className="text-xs text-slate-300 bg-navy-950/60 border border-white/10 rounded-xl px-3.5 py-2">
                <Shield className="w-3.5 h-3.5 inline mr-1.5 text-pitch-400" aria-hidden="true" />
                {match.last_result_summary}
              </p>
            )}
          </div>

          {/* Active Crease & Bowler Panel */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            <div className="rounded-xl bg-navy-950/70 border border-white/10 p-4">
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-2.5">
                Current Batters
              </p>
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white truncate">
                    {match.striker || '—'}
                    <span className="text-pitch-400 ml-1" aria-label="on strike">*</span>
                  </span>
                  <span className="font-mono text-slate-300 shrink-0">
                    {strikerStats ? `${strikerStats.runs} (${strikerStats.balls})` : '0 (0)'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 truncate">{match.non_striker || '—'}</span>
                  <span className="font-mono text-slate-400 shrink-0">
                    {nonStrikerStats ? `${nonStrikerStats.runs} (${nonStrikerStats.balls})` : '0 (0)'}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-navy-950/70 border border-white/10 p-4">
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-2.5">
                Current Bowler
              </p>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-semibold text-white truncate">{match.bowler || '—'}</span>
                <span className="font-mono text-slate-300 shrink-0">
                  {bowlerStats
                    ? `${bowlerStats.wickets}-${bowlerStats.runsConceded} (${bowlerStats.overs})`
                    : '0-0 (0.0)'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Last 6 Deliveries Strip */}
        <div className="mt-6 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 overflow-x-auto pb-1">
            <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold shrink-0">
              Last 6 Balls
            </span>
            <div className="flex items-center gap-2">
              {lastSixBalls.length === 0 ? (
                <span className="text-xs text-slate-500">Waiting for first delivery...</span>
              ) : (
                lastSixBalls.map((ball) => (
                  <BallBadge key={ball.seq} ball={ball} size="sm" />
                ))
              )}
            </div>
          </div>
          <span className="text-xs text-slate-400 font-mono">
            Extras: {match.extras_total ?? 0}
          </span>
        </div>
      </div>
    </section>
  );
}
