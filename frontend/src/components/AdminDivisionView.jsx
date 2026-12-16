import React, { useMemo } from "react";

export default function AdminDivisionView({
  riskPolygons,
  reports,
  queueItems,
  onVerifyReport,
  onEscalateToQueue,
}) {
  const divisionSummary = useMemo(() => {
    const map = {};
    (riskPolygons?.features || []).forEach((f) => {
      const p = f.properties || {};
      const state = p.state || "Other";
      if (!map[state]) {
        map[state] = {
          state,
          districts: 0,
          highRiskCount: 0,
          avgScore: 0,
          totalScore: 0,
        };
      }
      map[state].districts += 1;
      map[state].totalScore += Number(p.risk_score || 0);
      if (p.risk_level === "High") map[state].highRiskCount += 1;
    });

    return Object.values(map)
      .map((row) => ({
        ...row,
        avgScore: row.districts ? Math.round(row.totalScore / row.districts) : 0,
      }))
      .sort((a, b) => b.avgScore - a.avgScore);
  }, [riskPolygons]);

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 p-6 text-slate-100">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Admin KPI Strip */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs uppercase tracking-wide text-slate-400">Monitored NER States</div>
            <div className="mt-1 text-2xl font-bold text-sky-400">{divisionSummary.length}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs uppercase tracking-wide text-slate-400">YOLOv8 Verified Reports</div>
            <div className="mt-1 text-2xl font-bold text-emerald-400">
              {reports.filter((r) => r.verified).length} / {reports.length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs uppercase tracking-wide text-slate-400">Pending Verification</div>
            <div className="mt-1 text-2xl font-bold text-amber-400">
              {reports.filter((r) => !r.verified).length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs uppercase tracking-wide text-slate-400">Active Dispatches</div>
            <div className="mt-1 text-2xl font-bold text-rose-400">
              {queueItems.filter((q) => q.status === "Dispatched").length}
            </div>
          </div>
        </div>

        {/* State & Admin Division Matrix */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="border-b border-slate-800 px-5 py-3">
            <h2 className="text-sm font-semibold text-slate-100">
              State &amp; Admin Division Readiness Overview
            </h2>
            <p className="text-xs text-slate-400">
              Aggregated district risk scores and SDMA / BRO division status across North East India
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-900 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-5 py-3">State / Division</th>
                  <th className="px-5 py-3">Monitored Districts</th>
                  <th className="px-5 py-3">High-Risk Districts</th>
                  <th className="px-5 py-3">Mean AI Risk Score</th>
                  <th className="px-5 py-3">Gateway Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {divisionSummary.map((div) => (
                  <tr key={div.state} className="hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-medium text-slate-100">{div.state} SDMA Division</td>
                    <td className="px-5 py-3 text-slate-300">{div.districts}</td>
                    <td className="px-5 py-3">
                      <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-xs font-semibold text-red-300">
                        {div.highRiskCount} High Risk
                      </span>
                    </td>
                    <td className="px-5 py-3 font-mono font-semibold text-sky-300">{div.avgScore} / 100</td>
                    <td className="px-5 py-3 text-xs text-emerald-400">● PostGIS + USSD Ready</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Citizen Field Report Triage & Verification */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="border-b border-slate-800 px-5 py-3">
            <h2 className="text-sm font-semibold text-slate-100">
              Citizen Field Report Moderation &amp; Escalation
            </h2>
            <p className="text-xs text-slate-400">
              Review incoming citizen uploads, verify YOLOv8 tags, and escalate critical corridors to Priority Dispatch
            </p>
          </div>
          <div className="divide-y divide-slate-800">
            {reports.map((rpt) => (
              <div
                key={rpt.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 hover:bg-slate-800/30"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-slate-400">{rpt.id}</span>
                    <span className="font-medium text-slate-100">{rpt.description}</span>
                    {rpt.verified ? (
                      <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300">
                        ✓ Verified
                      </span>
                    ) : (
                      <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-xs text-amber-300">
                        Needs Review
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400">
                    {rpt.reporter} &middot; Coordinates: {Number(rpt.lat).toFixed(4)}, {Number(rpt.lng).toFixed(4)}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {!rpt.verified && (
                    <button
                      type="button"
                      onClick={() => onVerifyReport(rpt.id)}
                      className="rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/30"
                    >
                      Approve &amp; Verify
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onEscalateToQueue(rpt)}
                    className="rounded-lg border border-rose-500/50 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/30"
                  >
                    Escalate to Priority Queue
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}