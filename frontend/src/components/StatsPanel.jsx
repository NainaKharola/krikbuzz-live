export function StatsPanel({ stats }) {
  if (!stats) return null;

  const batters = stats.batters || [];
  const bowlers = stats.bowlers || [];
  const extras = stats.extras || { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  return (
    <div className="space-y-4">
      {/* Batting Card */}
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">Batting Scorecard</h3>
          <span className="text-xs font-mono text-slate-400">
            4s: {stats.fours ?? 0} • 6s: {stats.sixes ?? 0}
          </span>
        </div>
        {batters.length === 0 ? (
          <p className="p-4 text-xs text-slate-400">No batting data yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-950/60 text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Batter</th>
                  <th className="py-2.5 px-2 font-semibold text-right">R</th>
                  <th className="py-2.5 px-2 font-semibold text-right">B</th>
                  <th className="py-2.5 px-2 font-semibold text-right">4s</th>
                  <th className="py-2.5 px-2 font-semibold text-right">6s</th>
                  <th className="py-2.5 px-4 font-semibold text-right">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {batters.map((b) => (
                  <tr key={b.name} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4 font-medium text-white">
                      {b.name}
                      {!b.out && <span className="text-pitch-400 ml-1">*</span>}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-white">
                      {b.runs}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-300">{b.balls}</td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-400">{b.fours}</td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-400">{b.sixes}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-300">
                      {Number(b.strikeRate || 0).toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="px-4 py-2.5 bg-navy-950/50 border-t border-white/10 text-[11px] text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
          <span>
            <strong className="text-slate-200">Extras:</strong> {extras.total}
          </span>
          <span>wd {extras.wides}</span>
          <span>nb {extras.noBalls}</span>
          <span>b {extras.byes}</span>
          <span>lb {extras.legByes}</span>
        </div>
      </div>

      {/* Bowling Card */}
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10">
          <h3 className="text-sm font-bold text-white">Bowling Figures</h3>
        </div>
        {bowlers.length === 0 ? (
          <p className="p-4 text-xs text-slate-400">No bowling data yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-950/60 text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Bowler</th>
                  <th className="py-2.5 px-2 font-semibold text-right">O</th>
                  <th className="py-2.5 px-2 font-semibold text-right">R</th>
                  <th className="py-2.5 px-2 font-semibold text-right">W</th>
                  <th className="py-2.5 px-4 font-semibold text-right">ECON</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {bowlers.map((bw) => (
                  <tr key={bw.name} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4 font-medium text-white">{bw.name}</td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-300">{bw.overs}</td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-300">
                      {bw.runsConceded}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-pitch-400">
                      {bw.wickets}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-300">
                      {Number(bw.economy || 0).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
