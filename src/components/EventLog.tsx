import React from 'react';
import { ClipboardList, Trash2 } from 'lucide-react';
import type { SystemEvent } from '../types/solar';

interface EventLogProps {
  events: SystemEvent[];
  onClear: () => void;
}

const categoryStyle: Record<SystemEvent['category'], { label: string; className: string }> = {
  sensor: { label: 'Sensor', className: 'badge-info' },
  appliance: { label: 'Appliance', className: 'badge-neutral' },
  'auto-management': { label: 'Auto Mgmt', className: 'badge-warn' },
  warning: { label: 'Warning', className: 'badge-danger' },
  'manual-update': { label: 'Manual Battery', className: 'badge-live' },
  error: { label: 'Error', className: 'badge-danger' },
  hardware: { label: 'Hardware', className: 'badge-info' },
};

export const EventLog: React.FC<EventLogProps> = ({ events, onClear }) => {
  return (
    <div className="card card-hover stagger-in stagger-8">
      <div className="card-header">
        <h2 className="card-title">
          <span className="kpi-icon-bubble kpi-icon-blue" style={{ width: 34, height: 34 }}>
            <ClipboardList size={16} />
          </span>
          System Audit &amp; Event Log
        </h2>
        <button type="button" className="btn btn-glass btn-sm" onClick={onClear} disabled={events.length === 0}>
          <Trash2 size={13} />
          Clear
        </button>
      </div>

      <div style={{ maxHeight: 380, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {events.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', padding: '16px 0', textAlign: 'center' }}>
            No system events recorded yet.
          </div>
        ) : (
          events.map((ev) => {
            const cat = categoryStyle[ev.category];
            return (
              <div key={ev.id} className="event-item">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    <span className={`badge ${cat.className}`}>{cat.label}</span>
                    <span className={`badge ${ev.simulated ? 'badge-sim' : 'badge-live'}`}>
                      {ev.simulated ? 'SIMULATED' : 'HARDWARE'}
                    </span>
                    <strong style={{ fontSize: '0.84rem' }}>{ev.title}</strong>
                  </div>
                  <span className="font-mono" style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                    {new Date(ev.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{ev.detail}</div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
