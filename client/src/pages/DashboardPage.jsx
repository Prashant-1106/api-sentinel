import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import './dashboardAnalytics.css';

const fmtDate = value => value ? new Date(value).toLocaleString() : '—';
const fmtMs = value => value == null ? '—' : `${value} ms`;
const fmtPct = value => value == null ? '—' : `${value.toFixed(2)}%`;
const colors = { up: '#34d399', down: '#fb7185', unknown: '#94a3b8' };

function StatusChart({ counts }) {
  const total = counts.total;
  let offset = 0;
  return <div className="analytics-donut">
    <svg viewBox="0 0 160 160" role="img" aria-label={`${counts.up} up, ${counts.down} down, ${counts.unknown} unknown`}>
      <circle cx="80" cy="80" r="58" fill="none" stroke="#26354b" strokeWidth="17" />
      {total > 0 && Object.entries(colors).map(([status, color]) => {
        const length = counts[status] / total * 100;
        const start = offset; offset += length;
        return <circle key={status} cx="80" cy="80" r="58" fill="none" stroke={color} strokeWidth="17" pathLength="100" strokeDasharray={`${length} ${100-length}`} strokeDashoffset={-start} transform="rotate(-90 80 80)" />;
      })}
      <text x="80" y="77" textAnchor="middle" fill="currentColor" fontSize="31" fontWeight="700">{total}</text>
      <text x="80" y="98" textAnchor="middle" fill="#94a3b8" fontSize="12">Monitors</text>
    </svg>
    <div className="analytics-legend">{Object.entries(colors).map(([status, color]) => <div key={status}><span style={{background:color}} className="analytics-dot" /> <span>{status}</span><strong>{counts[status]}</strong></div>)}</div>
  </div>;
}

function LatencyChart({ trend }) {
  if (!trend.length) return <p className="analytics-empty">No measured response times in the last 24 hours.</p>;
  const max = Math.max(100, ...trend.map(item => item.latencyMs));
  const x = i => trend.length === 1 ? 313 : 48 + i * 540 / (trend.length - 1);
  const y = value => 160 - value / max * 136;
  return <>
    <svg className="analytics-line" viewBox="0 0 620 194" role="img" aria-label="Response time for recent measured checks, in milliseconds">
      {[0, .25, .5, .75, 1].map(ratio => <g key={ratio}><line x1="48" x2="588" y1={y(max*ratio)} y2={y(max*ratio)} stroke="#29384f" strokeDasharray="4 5" /><text x="40" y={y(max*ratio)+4} textAnchor="end" fill="#94a3b8" fontSize="11">{Math.round(max*ratio)}</text></g>)}
      <polyline points={trend.map((p,i) => `${x(i)},${y(p.latencyMs)}`).join(' ')} fill="none" stroke="#60a5fa" strokeWidth="2.5" strokeLinejoin="round" />
      {trend.map((p,i) => <circle key={p.id} cx={x(i)} cy={y(p.latencyMs)} r="4" fill="#60a5fa" tabIndex="0"><title>{p.endpointName}: {p.latencyMs} ms — {fmtDate(p.checkedAt)}</title></circle>)}
      <text x="48" y="183" fill="#94a3b8" fontSize="11">Oldest</text><text x="588" y="183" textAnchor="end" fill="#94a3b8" fontSize="11">Newest</text>
    </svg>
    <p className="analytics-caption">Latest {trend.length} measured checks, evenly spaced in check order. Hover over points for details.</p>
  </>;
}

function Status({ value }) { return <span className={`analytics-status analytics-${value}`}>{value}</span>; }

export default function DashboardPage() {
  const { handleUnauthorized } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const busy = useRef(false);
  const mounted = useRef(false);
  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const result = await api.get('/api/dashboard');
      if (mounted.current) { setData(result.dashboard); setError(''); }
    } catch (err) {
      if (mounted.current) {
        if (err.status === 401) handleUnauthorized();
        else setError(err.message || 'Dashboard unavailable.');
      }
    } finally {
      busy.current = false;
      if (mounted.current) setLoading(false);
    }
  }, [handleUnauthorized]);
  useEffect(() => {
    mounted.current = true;
    void load();
    // One aggregate request per minute avoids the API-wide rate limit.
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 60000);
    return () => { mounted.current = false; clearInterval(timer); };
  }, [load]);
  useEffect(() => {
    if (data && window.location.hash === '#incidents') document.getElementById('incidents')?.scrollIntoView();
  }, [Boolean(data)]);
  const c = data?.counts;
  const cards = c ? [
    ['Total monitors', c.total, `${c.active} enabled · ${c.paused} paused`],
    ['Healthy', c.up, 'Last recorded status'], ['Down', c.down, 'Last recorded status'],
    ['Check success rate', fmtPct(data.uptimePercent), `${data.successfulChecks}/${data.totalChecks} checks · 24h`],
    ['Avg. response time', fmtMs(data.averageLatencyMs), 'Measured checks · 24h'],
    ['Open incidents', data.incidentCounts.open, `${data.incidentCounts.resolved} resolved · all time`],
  ] : [];
  const incidents = (data?.recentIncidents || []).filter(item => filter === 'all' || item.status === filter);
  return <DashboardLayout>
    <div className="analytics-page">
      <header className="analytics-header">
        <div><p className="analytics-eyebrow">API SENTINEL / OVERVIEW</p><h1>Monitoring overview</h1><p>Live health, performance and incident history.</p></div>
        <div className="analytics-actions"><button type="button" className="submit-button ghost small" onClick={load} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh'}</button><Link className="submit-button primary small" to="/endpoints">Manage endpoints</Link></div>
      </header>
      {error && <div className="form-error" role="alert">{error}{data ? ' Showing last loaded results.' : ''}</div>}
      {!data && !error && <p role="status">Loading analytics…</p>}
      {data && <>
        <p className="analytics-caption">Updated {fmtDate(data.generatedAt)} · refreshes every minute while visible</p>
        <section className="analytics-stats" aria-label="Monitoring summary">{cards.map(([label,value,hint]) => <article className="analytics-panel analytics-stat" key={label}><p>{label}</p><strong>{value}</strong><small>{hint}</small></article>)}</section>
        <div className="analytics-charts">
          <section className="analytics-panel"><h2>Endpoint health</h2><p className="analytics-caption">Last recorded status, including paused monitors.</p><StatusChart counts={c} /></section>
          <section className="analytics-panel"><h2>Response time trend</h2><p className="analytics-caption">Milliseconds · last 24 hours</p><LatencyChart trend={data.trend}/></section>
        </div>
        <section className="analytics-panel"><h2>Recent monitors</h2><div className="analytics-table-wrap"><table><thead><tr><th>Monitor</th><th>Method</th><th>Health</th><th>Monitoring</th></tr></thead><tbody>{data.endpoints.map(e => <tr key={e.id}><td>{e.name}</td><td>{e.method}</td><td><Status value={e.currentStatus || 'unknown'}/></td><td>{e.isActive ? 'Enabled' : 'Paused'}</td></tr>)}</tbody></table></div>{!data.endpoints.length && <p className="analytics-empty">Add an endpoint to get started.</p>}<Link to="/endpoints" className="analytics-link">View all endpoints</Link></section>
        <section className="analytics-panel"><h2>Recent checks</h2><p className="analytics-caption">Latest 20 checks in the last 24 hours</p><div className="analytics-table-wrap"><table><thead><tr><th>Monitor</th><th>Outcome</th><th>HTTP</th><th>Latency</th><th>Source</th><th>Checked at</th></tr></thead><tbody>{data.recentChecks.map(row => <tr key={row.id}><td>{row.endpointName}</td><td><Status value={row.outcome}/></td><td>{row.statusCode ?? '—'}</td><td>{fmtMs(row.latencyMs)}</td><td>{row.source}</td><td>{fmtDate(row.checkedAt)}</td></tr>)}</tbody></table></div>{!data.recentChecks.length && <p className="analytics-empty">No checks recorded in this period.</p>}</section>
        <section className="analytics-panel" id="incidents"><div className="analytics-section-head"><div><h2>Incidents</h2><p className="analytics-caption">Latest 50 incidents · all time</p></div><label>Filter <select value={filter} onChange={e => setFilter(e.target.value)}><option value="all">All</option><option value="open">Open</option><option value="resolved">Resolved</option></select></label></div><div className="analytics-table-wrap"><table><thead><tr><th>Monitor</th><th>Status</th><th>Reason</th><th>Started</th><th>Resolved</th></tr></thead><tbody>{incidents.map(row => <tr key={row.id}><td>{row.endpointName}</td><td><Status value={row.status}/></td><td>{row.reason}</td><td>{fmtDate(row.startedAt)}</td><td>{fmtDate(row.resolvedAt)}</td></tr>)}</tbody></table></div>{!incidents.length && <p className="analytics-empty">No matching incidents in the loaded history.</p>}</section>
        <p className="analytics-caption">Success rate is successful checks divided by all recorded checks, not a time-weighted SLA. Response time excludes checks with no recorded latency.</p>
      </>}
    </div>
  </DashboardLayout>;
}
