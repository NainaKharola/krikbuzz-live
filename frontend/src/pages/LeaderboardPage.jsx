import { useEffect, useState, useCallback } from 'react';
import { Trophy, Medal, RefreshCw } from 'lucide-react';
import { useMatchStream } from '../hooks/useMatchStream.jsx';
import { predictionApi } from '../services/api.js';
import { LoadingState, ErrorState, EmptyState } from '../components/States.jsx';
import { getApiErrorMessage } from '../utils/cricket.js';

export function LeaderboardPage() {
  const { matchId, lastPredictionEvent } = useMatchStream();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLeaderboard = useCallback(async () => {
    setError('');
    try {
      const data = await predictionApi.leaderboard(matchId);
      setRows(data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load leaderboard.'));
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    fetchLeaderboard();
  }, [fetchLeaderboard, lastPredictionEvent]);

  if (loading) return <LoadingState label="Loading persisted leaderboard standings..." />;
  if (error) return <ErrorState message={error} onRetry={fetchLeaderboard} />;

  const topThree = rows.slice(0, 3);
  const medalStyles = [
    'border-amber-400/50 bg-gradient-to-b from-amber-500/15 to-navy-900',
    'border-slate-300/40 bg-gradient-to-b from-slate-400/15 to-navy-900',
    'border-orange-400/40 bg-gradient-to-b from-orange-500/15 to-navy-900',
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5">
            <Trophy className="w-7 h-7 text-pitch-400" aria-hidden="true" />
            Fan Leaderboard
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Rankings update automatically from persisted PostgreSQL prediction scores.
          </p>
        </div>

        <button type="button" onClick={fetchLeaderboard} className="btn-secondary text-xs !py-2">
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Refresh
        </button>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={Trophy}
          title="No scored predictions yet"
          description="Submit an over prediction on the Predictions page. Once that over finishes, top fans will appear here."
        />
      ) : (
        <>
          {/* Highlighted Top 3 Podium */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {topThree.map((entry, idx) => (
              <div
                key={entry.user_id}
                className={`card p-5 text-center space-y-2 border ${medalStyles[idx]}`}
              >
                <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-navy-950/70 border border-white/10 mx-auto">
                  <Medal
                    className={`w-5 h-5 ${
                      idx === 0
                        ? 'text-amber-400'
                        : idx === 1
                          ? 'text-slate-300'
                          : 'text-orange-400'
                    }`}
                  />
                </div>
                <p className="text-xs font-mono uppercase tracking-wider text-slate-400">
                  Rank #{entry.rank}
                </p>
                <h2 className="font-bold text-lg text-white truncate">{entry.name}</h2>
                <p className="font-mono text-3xl font-extrabold text-pitch-400">
                  {entry.total_points}
                  <span className="text-xs text-slate-400 font-semibold ml-1">pts</span>
                </p>
                <p className="text-xs text-slate-400">
                  {entry.exact_hits} exact • {entry.adjacent_hits} adjacent
                </p>
              </div>
            ))}
          </div>

          {/* Full Standings Table */}
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-navy-950/70 text-xs uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-3 px-5">Rank</th>
                    <th className="py-3 px-3">Fan</th>
                    <th className="py-3 px-3 text-right">Scored</th>
                    <th className="py-3 px-3 text-right">Exact (10)</th>
                    <th className="py-3 px-3 text-right">Close (3)</th>
                    <th className="py-3 px-5 text-right">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {rows.map((entry) => (
                    <tr
                      key={entry.user_id}
                      className={`hover:bg-white/[0.02] ${
                        entry.rank <= 3 ? 'bg-pitch-500/[0.03]' : ''
                      }`}
                    >
                      <td className="py-3.5 px-5 font-mono font-bold text-slate-300">
                        #{entry.rank}
                      </td>
                      <td className="py-3.5 px-3 font-semibold text-white">{entry.name}</td>
                      <td className="py-3.5 px-3 text-right font-mono text-slate-400">
                        {entry.predictions_scored}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono text-pitch-400">
                        {entry.exact_hits}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono text-amber-300">
                        {entry.adjacent_hits}
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono font-bold text-white">
                        {entry.total_points}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
