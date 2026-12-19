import React, { useState } from 'react';
import { Activity } from 'lucide-react';
import type { TelemetryPoint } from '../types/solar';

interface TelemetryChartsProps {
  history: TelemetryPoint[];
  capacityWh: number;
}

/**
 * Generates a smooth monotone cubic Bézier SVG path (no overshoot, no jagged corners).
 */
function buildSmoothPath(coords: Array<[number, number]>): string {
  const n = coords.length;
  if (n === 0) return '';
  if (n === 1) return `M ${coords[0][0].toFixed(1)} ${coords[0][1].toFixed(1)}`;
  if (n === 2) {
    return `M ${coords[0][0].toFixed(1)} ${coords[0][1].toFixed(1)} L ${coords[1][0].toFixed(1)} ${coords[1][1].toFixed(1)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(coords[i + 1][0] - coords[i][0]);
    dy.push(coords[i + 1][1] - coords[i][1]);
    m.push(dx[i] !== 0 ? dy[i] / dx[i] : 0);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        tangents[i] = t * a * m[i];
        tangents[i + 1] = t * b * m[i];
      }
    }
  }

  let d = `M ${coords[0][0].toFixed(1)} ${coords[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const cp1x = coords[i][0] + h;
    const cp1y = coords[i][1] + tangents[i] * h;
    const cp2x = coords[i + 1][0] - h;
    const cp2y = coords[i + 1][1] - tangents[i + 1] * h;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${coords[i + 1][0].toFixed(1)} ${coords[i + 1][1].toFixed(1)}`;
  }
  return d;
}

export const TelemetryCharts: React.FC<TelemetryChartsProps> = ({ history, capacityWh }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverChart, setHoverChart] = useState<'energy' | 'power' | null>(null);

  const width = 660;
  const height = 212;
  const padLeft = 50;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const points = history.length > 0 ? history : [];
  const maxPowerW = Math.max(
    500,
    ...points.map((p) => Math.max(p.solarPowerW, p.applianceLoadW)),
  );
  const safeCap = Math.max(100, capacityWh);

  const getX = (idx: number) => {
    if (points.length <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (points.length - 1)) * plotW;
  };

  const getYEnergy = (wh: number) =>
    padTop + plotH - (Math.max(0, Math.min(safeCap, wh)) / safeCap) * plotH;

  const getYPower = (w: number) =>
    padTop + plotH - (Math.max(0, Math.min(maxPowerW, w)) / maxPowerW) * plotH;

  const energyCoords: Array<[number, number]> = points.map((p, i) => [
    getX(i),
    getYEnergy(p.storedEnergyWh),
  ]);
  const solarCoords: Array<[number, number]> = points.map((p, i) => [
    getX(i),
    getYPower(p.solarPowerW),
  ]);
  const loadCoords: Array<[number, number]> = points.map((p, i) => [
    getX(i),
    getYPower(p.applianceLoadW),
  ]);

  const energyLine = buildSmoothPath(energyCoords);
  const solarLine = buildSmoothPath(solarCoords);
  const loadLine = buildSmoothPath(loadCoords);

  const energyArea =
    energyCoords.length > 1
      ? `${energyLine} L ${energyCoords[energyCoords.length - 1][0].toFixed(1)} ${(
          padTop + plotH
        ).toFixed(1)} L ${energyCoords[0][0].toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const activePoint =
    hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : points[points.length - 1];

  const lastIdx = points.length - 1;
  const tooltipLeftPct =
    hoverIdx !== null ? Math.min(82, Math.max(12, (getX(hoverIdx) / width) * 100)) : 80;

  return (
    <div className="card card-hover stagger-in stagger-5">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <h2 className="card-title">
          <span
            className="kpi-icon-bubble kpi-icon-amber"
            style={{ width: 34, height: 34 }}
          >
            <Activity size={16} />
          </span>
          Energy &amp; Power Telemetry
        </h2>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: '0.78rem', fontWeight: 500 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--amber)' }}>
            <span style={{ width: 9, height: 9, background: 'var(--amber)', borderRadius: 9999, boxShadow: '0 0 8px rgba(255,181,71,0.7)' }} />
            Battery (Wh)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--blue)' }}>
            <span style={{ width: 9, height: 9, background: 'var(--blue)', borderRadius: 9999, boxShadow: '0 0 8px rgba(77,163,255,0.65)' }} />
            Solar (W)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--teal)' }}>
            <span style={{ width: 9, height: 9, background: 'var(--teal)', borderRadius: 9999, boxShadow: '0 0 8px rgba(45,226,195,0.65)' }} />
            Load (W)
          </span>
        </div>
      </div>

      {/* Live readout in pill-shaped light-grey mono strip with teal text */}
      {activePoint && (
        <div className="telemetry-readout-strip font-mono">
          <span>{activePoint.label}</span>
          <span>
            Battery <strong>{Math.round(activePoint.storedEnergyWh)} Wh</strong> ({activePoint.batteryPct.toFixed(1)}%)
          </span>
          <span>
            Solar <strong>{Math.round(activePoint.solarPowerW)} W</strong>
          </span>
          <span>
            Load <strong>{Math.round(activePoint.applianceLoadW)} W</strong>
          </span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 18 }}>
        {/* Chart 1: Battery Energy (Wh) — Smooth Amber with 35% -> 0% Area */}
        <div style={{ position: 'relative' }}>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: 6, fontWeight: 500 }}>
            Battery Stored Energy (Wh) — Capacity {capacityWh} Wh
          </div>

          {hoverChart === 'energy' && hoverIdx !== null && points[hoverIdx] && (
            <div
              className="chart-tooltip font-mono"
              style={{
                left: `${tooltipLeftPct}%`,
                top: 22,
                transform: 'translateX(-50%)',
              }}
            >
              <div style={{ color: 'var(--text-muted)', marginBottom: 2 }}>{points[hoverIdx].label}</div>
              <div style={{ color: 'var(--amber)', fontWeight: 600 }}>
                {Math.round(points[hoverIdx].storedEnergyWh)} Wh ({points[hoverIdx].batteryPct.toFixed(1)}%)
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
            onMouseLeave={() => {
              setHoverIdx(null);
              setHoverChart(null);
            }}
          >
            <defs>
              <linearGradient id="amberBatteryFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.3" />
                <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
              </linearGradient>
              <filter id="amberLineGlow" x="-10%" y="-20%" width="120%" height="140%">
                <feGaussianBlur stdDeviation="2.4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Faint horizontal grid lines only */}
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = padTop + plotH * (1 - frac);
              const val = Math.round(safeCap * frac);
              return (
                <g key={frac}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="rgba(20,33,61,0.08)"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 10}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    fill="#6b7a99"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {energyArea && <path d={energyArea} fill="url(#amberBatteryFill)" />}
            {energyCoords.length > 1 && (
              <path
                d={energyLine}
                fill="none"
                stroke="#F59E0B"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                filter="url(#amberLineGlow)"
              />
            )}

            {points.map((p, i) => {
              const cx = getX(i);
              const cy = getYEnergy(p.storedEnergyWh);
              const isLatest = i === lastIdx;
              const isHovered = hoverChart === 'energy' && hoverIdx === i;
              return (
                <g key={p.timestamp + '-' + i}>
                  <rect
                    x={cx - Math.max(8, plotW / Math.max(1, points.length) / 2)}
                    y={padTop}
                    width={Math.max(16, plotW / Math.max(1, points.length))}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => {
                      setHoverIdx(i);
                      setHoverChart('energy');
                    }}
                  />
                  {isLatest && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r="9"
                      fill="#F59E0B"
                      opacity="0.22"
                      className="live-dot"
                    />
                  )}
                  {(isHovered || isLatest) && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r="4.8"
                      fill="#FFFFFF"
                      stroke="#F59E0B"
                      strokeWidth="2.5"
                    />
                  )}
                </g>
              );
            })}

            {points.length > 0 && (
              <>
                <text x={padLeft} y={height - 6} fontSize="10" fill="#6b7a99" fontFamily="JetBrains Mono">
                  {points[0].label}
                </text>
                <text
                  x={width - padRight}
                  y={height - 6}
                  textAnchor="end"
                  fontSize="10"
                  fill="#6b7a99"
                  fontFamily="JetBrains Mono"
                >
                  {points[lastIdx].label}
                </text>
              </>
            )}
          </svg>
        </div>

        {/* Chart 2: Solar Generation (Blue) vs Appliance Load (Teal) */}
        <div style={{ position: 'relative' }}>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: 6, fontWeight: 500 }}>
            Solar Generation vs. Appliance Load (W)
          </div>

          {hoverChart === 'power' && hoverIdx !== null && points[hoverIdx] && (
            <div
              className="chart-tooltip font-mono"
              style={{
                left: `${tooltipLeftPct}%`,
                top: 22,
                transform: 'translateX(-50%)',
              }}
            >
              <div style={{ color: 'var(--text-muted)', marginBottom: 2 }}>{points[hoverIdx].label}</div>
              <div style={{ color: 'var(--blue)' }}>Solar: {Math.round(points[hoverIdx].solarPowerW)} W</div>
              <div style={{ color: 'var(--teal)' }}>Load: {Math.round(points[hoverIdx].applianceLoadW)} W</div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
            onMouseLeave={() => {
              setHoverIdx(null);
              setHoverChart(null);
            }}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = padTop + plotH * (1 - frac);
              const val = Math.round(maxPowerW * frac);
              return (
                <g key={frac}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="rgba(20,33,61,0.08)"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 10}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    fill="#6b7a99"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {solarCoords.length > 1 && (
              <path
                d={solarLine}
                fill="none"
                stroke="#4F7CFF"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {loadCoords.length > 1 && (
              <path
                d={loadLine}
                fill="none"
                stroke="#0DAA94"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {points.map((p, i) => {
              const cx = getX(i);
              const isLatest = i === lastIdx;
              const isHovered = hoverChart === 'power' && hoverIdx === i;
              return (
                <g key={p.timestamp + '-pwr-' + i}>
                  <rect
                    x={cx - Math.max(8, plotW / Math.max(1, points.length) / 2)}
                    y={padTop}
                    width={Math.max(16, plotW / Math.max(1, points.length))}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => {
                      setHoverIdx(i);
                      setHoverChart('power');
                    }}
                  />
                  {(isHovered || isLatest) && (
                    <>
                      <circle
                        cx={cx}
                        cy={getYPower(p.solarPowerW)}
                        r="4.5"
                        fill="#FFFFFF"
                        stroke="#4F7CFF"
                        strokeWidth="2.5"
                      />
                      <circle
                        cx={cx}
                        cy={getYPower(p.applianceLoadW)}
                        r="4.5"
                        fill="#FFFFFF"
                        stroke="#0DAA94"
                        strokeWidth="2.5"
                      />
                    </>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
};
