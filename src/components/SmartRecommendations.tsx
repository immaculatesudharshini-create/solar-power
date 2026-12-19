import React, { useState } from 'react';
import {
  BatteryCharging,
  BatteryWarning,
  Lightbulb,
  PowerOff,
  SunMedium,
  Zap,
  Sparkles,
} from 'lucide-react';
import type { Appliance, BatteryChargeStatus, SwitchOffSuggestion } from '../types/solar';
import { formatDurationHours } from '../utils/solarEngine';

interface SmartRecommendationsProps {
  appliances: Appliance[];
  suggestions: SwitchOffSuggestion[];
  solarPowerW: number;
  totalActiveLoadW: number;
  chargeStatus: BatteryChargeStatus;
  systemBackupHours: number | null;
  relayHardwareConnected: boolean;
  onSwitchOff: (applianceId: string) => void;
}

export const SmartRecommendations: React.FC<SmartRecommendationsProps> = ({
  appliances,
  suggestions,
  solarPowerW,
  totalActiveLoadW,
  chargeStatus,
  systemBackupHours,
  relayHardwareConnected,
  onSwitchOff,
}) => {
  const [dismissed, setDismissed] = useState(false);

  const activeAppliances = appliances
    .filter((a) => a.isOn)
    .sort((a, b) => b.powerWatts - a.powerWatts);

  const topConsumer = activeAppliances[0];
  const solarInsufficient = totalActiveLoadW > solarPowerW;
  const deficitW = Math.max(0, totalActiveLoadW - solarPowerW);

  const statusColor =
    chargeStatus === 'Charging'
      ? 'var(--teal)'
      : chargeStatus === 'Discharging'
        ? 'var(--rose)'
        : 'var(--blue)';

  const handleApplyAll = () => {
    suggestions.forEach((s) => onSwitchOff(s.appliance.id));
  };

  return (
    <div className="card card-hover stagger-in stagger-6">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <h2 className="card-title">
          <span
            className="kpi-icon-bubble kpi-icon-amber"
            style={{ width: 34, height: 34 }}
          >
            <Lightbulb size={16} />
          </span>
          Smart AI Recommendations
        </h2>
        <span
          className={`badge ${
            chargeStatus === 'Charging'
              ? 'badge-live'
              : chargeStatus === 'Discharging'
                ? 'badge-danger chip-pulsing'
                : 'badge-info'
          }`}
        >
          {chargeStatus === 'Charging' ? (
            <BatteryCharging size={13} />
          ) : (
            <BatteryWarning size={13} />
          )}
          {chargeStatus}
        </span>
      </div>

      {/* Inner Rounded Summary Card */}
      <div
        className="rec-inner-card"
        style={{
          marginBottom: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          fontSize: '0.84rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ color: 'var(--text-secondary)' }}>Battery energy trend</span>
          <strong style={{ color: statusColor, fontWeight: 600 }}>{chargeStatus}</strong>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <SunMedium
            size={16}
            color={solarInsufficient ? '#F59E0B' : '#0DAA94'}
            style={{ marginTop: 2, flexShrink: 0 }}
          />
          {solarInsufficient ? (
            <span style={{ color: 'var(--text-secondary)' }}>
              Solar generation (<strong className="font-mono" style={{ color: 'var(--blue-text)' }}>{Math.round(solarPowerW)} W</strong>) is below active load (<strong className="font-mono" style={{ color: 'var(--teal-text)' }}>{Math.round(totalActiveLoadW)} W</strong>) — drawing{' '}
              <strong className="font-mono" style={{ color: 'var(--rose-text)' }}>
                {Math.round(deficitW)} W
              </strong>{' '}
              from the battery.
            </span>
          ) : (
            <span style={{ color: 'var(--teal-text)' }}>
              Solar generation ({Math.round(solarPowerW)} W) is comfortably covering your load ({Math.round(totalActiveLoadW)} W).
            </span>
          )}
        </div>

        {topConsumer && (
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
            <span className="badge badge-warn">
              <span className="badge-dot" />
              Top load
            </span>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{topConsumer.name}</strong>{' '}
              <span className="font-mono">({topConsumer.powerWatts} W</span>,{' '}
              {totalActiveLoadW > 0 ? Math.round((topConsumer.powerWatts / totalActiveLoadW) * 100) : 0}% of total)
            </span>
          </div>
        )}
      </div>

      {/* Header + Apply / Dismiss pair */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          marginBottom: 12,
        }}
      >
        <div
          style={{
            fontSize: '0.72rem',
            fontWeight: 500,
            letterSpacing: '0.07em',
            textTransform: 'uppercase',
            color: 'var(--text-muted)',
          }}
        >
          Just Important Suggestions ({suggestions.length})
        </div>

        {suggestions.length > 0 && !dismissed && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-teal btn-sm" onClick={handleApplyAll}>
              <Sparkles size={13} />
              Apply Suggestions
            </button>
            <button type="button" className="btn btn-glass btn-sm" onClick={() => setDismissed(true)}>
              Dismiss
            </button>
          </div>
        )}
      </div>

      {dismissed && suggestions.length > 0 ? (
        <div
          className="rec-inner-card"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            fontSize: '0.82rem',
            color: 'var(--text-secondary)',
          }}
        >
          <span>Suggestions hidden for now.</span>
          <button type="button" className="btn btn-glass btn-sm" onClick={() => setDismissed(false)}>
            Show again
          </button>
        </div>
      ) : suggestions.length === 0 ? (
        <div
          className="rec-inner-card"
          style={{
            fontSize: '0.82rem',
            color: 'var(--text-muted)',
            textAlign: 'center',
            padding: '20px 16px',
          }}
        >
          All <strong>Just Important</strong> appliances are already OFF. Critical and Important devices stay protected.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {suggestions.map((item) => (
            <div
              key={item.appliance.id}
              className="rec-inner-card"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                borderColor:
                  systemBackupHours !== null && systemBackupHours <= 1
                    ? 'var(--amber-border)'
                    : undefined,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                <div className="rec-avatar">
                  <Zap size={17} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                    {item.appliance.name}{' '}
                    <span className="font-mono" style={{ color: 'var(--amber)', fontSize: '0.8rem', fontWeight: 600 }}>
                      {item.appliance.powerWatts} W
                    </span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>
                    {item.additionalHours !== null ? (
                      <>
                        Est. backup gain:{' '}
                        <strong className="font-mono" style={{ color: 'var(--teal)' }}>
                          +{formatDurationHours(item.additionalHours)}
                        </strong>{' '}
                        ({formatDurationHours(item.newBackupHours)} total)
                      </>
                    ) : (
                      item.reason
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => onSwitchOff(item.appliance.id)}
              >
                <PowerOff size={13} />
                Switch Off {relayHardwareConnected ? '' : '(Sim)'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
