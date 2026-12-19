import React, { useState } from 'react';
import { Cpu, Edit2, Plus, Power, ShieldAlert, Trash2, X } from 'lucide-react';
import type { Appliance, PriorityLevel } from '../types/solar';
import {
  calculateIndividualOperatingTimeHours,
  formatDurationHours,
  getApplianceCurrentAmps,
} from '../utils/solarEngine';

interface ApplianceManagerProps {
  appliances: Appliance[];
  storedEnergyWh: number;
  systemVoltage: number;
  relayHardwareConnected: boolean;
  onAdd: (appliance: Omit<Appliance, 'id'>) => void;
  onUpdate: (appliance: Appliance) => void;
  onDelete: (id: string) => void;
  onToggle: (id: string) => void;
}

const priorityBadge: Record<PriorityLevel, { className: string; hint: string }> = {
  Critical: {
    className: 'badge-danger',
    hint: 'Never automatically switched off',
  },
  Important: {
    className: 'badge-info',
    hint: 'Normally remains ON',
  },
  'Just Important': {
    className: 'badge-warn',
    hint: 'Can be switched OFF to save battery',
  },
};

export const ApplianceManager: React.FC<ApplianceManagerProps> = ({
  appliances,
  storedEnergyWh,
  systemVoltage,
  relayHardwareConnected,
  onAdd,
  onUpdate,
  onDelete,
  onToggle,
}) => {
  const [filter, setFilter] = useState<'all' | 'on' | 'off'>('all');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [powerWatts, setPowerWatts] = useState('100');
  const [currentAmps, setCurrentAmps] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>('Just Important');
  const [relayChannel, setRelayChannel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const openAdd = () => {
    setEditingId(null);
    setName('');
    setPowerWatts('120');
    setCurrentAmps('');
    setPriority('Just Important');
    setRelayChannel('');
    setFormError(null);
    setShowForm(true);
  };

  const openEdit = (app: Appliance) => {
    setEditingId(app.id);
    setName(app.name);
    setPowerWatts(String(app.powerWatts));
    setCurrentAmps(app.currentAmps !== undefined ? String(app.currentAmps) : '');
    setPriority(app.priority);
    setRelayChannel(app.relayChannel ?? '');
    setFormError(null);
    setShowForm(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    const watts = Number(powerWatts);
    const amps = currentAmps.trim() === '' ? undefined : Number(currentAmps);

    if (!trimmed) {
      setFormError('Appliance name is required.');
      return;
    }
    if (!Number.isFinite(watts) || watts <= 0 || watts > 25000) {
      setFormError('Power must be between 1 W and 25,000 W.');
      return;
    }
    if (amps !== undefined && (!Number.isFinite(amps) || amps < 0 || amps > 200)) {
      setFormError('Current must be a valid number between 0 and 200 A.');
      return;
    }

    if (editingId) {
      const existing = appliances.find((a) => a.id === editingId);
      if (existing) {
        onUpdate({
          ...existing,
          name: trimmed,
          powerWatts: watts,
          currentAmps: amps,
          priority,
          relayChannel: relayChannel.trim() || undefined,
        });
      }
    } else {
      onAdd({
        name: trimmed,
        powerWatts: watts,
        currentAmps: amps,
        priority,
        isOn: true,
        relayChannel: relayChannel.trim() || undefined,
      });
    }

    setShowForm(false);
    setEditingId(null);
  };

  const activeCount = appliances.filter((a) => a.isOn).length;
  const offCount = appliances.length - activeCount;

  const filtered = appliances.filter((a) => {
    if (filter === 'on') return a.isOn;
    if (filter === 'off') return !a.isOn;
    return true;
  });

  return (
    <div className="card card-hover stagger-in stagger-7">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2 className="card-title">
            <span className="kpi-icon-bubble kpi-icon-teal" style={{ width: 34, height: 34 }}>
              <Cpu size={16} />
            </span>
            Connected Appliances &amp; Individual Runtime
          </h2>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 6 }}>
            Individual runtime = Available Battery Wh ÷ Appliance W (solo). Control:{' '}
            <strong style={{ color: relayHardwareConnected ? 'var(--teal-text)' : 'var(--violet)' }}>
              {relayHardwareConnected ? 'Physical Relay Connected' : 'Simulation Mode (No Relay)'}
            </strong>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div className="segmented-pill">
            <button
              type="button"
              className={`btn btn-sm ${filter === 'all' ? 'btn-primary' : 'btn-glass'}`}
              style={{ border: 'none', boxShadow: filter === 'all' ? undefined : 'none', background: filter === 'all' ? undefined : 'transparent' }}
              onClick={() => setFilter('all')}
            >
              All ({appliances.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${filter === 'on' ? 'btn-teal' : 'btn-glass'}`}
              style={{ border: 'none', boxShadow: filter === 'on' ? undefined : 'none', background: filter === 'on' ? undefined : 'transparent' }}
              onClick={() => setFilter('on')}
            >
              ON ({activeCount})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${filter === 'off' ? 'btn-danger' : 'btn-glass'}`}
              style={{ border: 'none', boxShadow: filter === 'off' ? undefined : 'none', background: filter === 'off' ? undefined : 'transparent' }}
              onClick={() => setFilter('off')}
            >
              OFF ({offCount})
            </button>
          </div>

          <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
            <Plus size={14} />
            Add Appliance
          </button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rec-inner-card"
          style={{
            marginBottom: 18,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <strong style={{ fontSize: '0.9rem' }}>
              {editingId ? 'Edit Appliance' : 'Add New Appliance'}
            </strong>
            <button type="button" className="btn btn-sm" onClick={() => setShowForm(false)}>
              <X size={14} />
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: 10,
            }}
          >
            <div className="field-group">
              <label className="field-label">Appliance Name *</label>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Refrigerator"
              />
            </div>

            <div className="field-group">
              <label className="field-label">Power (Watts) *</label>
              <input
                className="input font-mono"
                type="number"
                min="1"
                step="1"
                value={powerWatts}
                onChange={(e) => setPowerWatts(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label className="field-label">Current (Amps, optional)</label>
              <input
                className="input font-mono"
                type="number"
                min="0"
                step="0.01"
                value={currentAmps}
                onChange={(e) => setCurrentAmps(e.target.value)}
                placeholder={`Auto (${(Number(powerWatts || 0) / (systemVoltage || 24)).toFixed(2)} A)`}
              />
            </div>

            <div className="field-group">
              <label className="field-label">Priority Level *</label>
              <select
                className="select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
              >
                <option value="Critical">Critical (Never auto-off)</option>
                <option value="Important">Important (Normally ON)</option>
                <option value="Just Important">Just Important (Auto-off eligible)</option>
              </select>
            </div>

            <div className="field-group">
              <label className="field-label">Relay Channel (optional)</label>
              <input
                className="input font-mono"
                value={relayChannel}
                onChange={(e) => setRelayChannel(e.target.value)}
                placeholder="e.g. CH-01"
              />
            </div>
          </div>

          {formError && (
            <div style={{ color: '#fda4af', fontSize: '0.8rem', marginTop: 8 }}>{formError}</div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
            <button type="button" className="btn btn-sm" onClick={() => setShowForm(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm">
              {editingId ? 'Save Changes' : 'Add Appliance'}
            </button>
          </div>
        </form>
      )}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Appliance</th>
              <th>Power</th>
              <th>Current</th>
              <th>Priority</th>
              <th>Individual Runtime</th>
              <th>Status</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                  No appliances match this filter.
                </td>
              </tr>
            ) : (
              filtered.map((app) => {
                const amps = getApplianceCurrentAmps(app, systemVoltage);
                const indivHours = calculateIndividualOperatingTimeHours(storedEnergyWh, app.powerWatts);
                const pMeta = priorityBadge[app.priority];
                return (
                  <tr key={app.id} style={{ opacity: app.isOn ? 1 : 0.65 }}>
                    <td>
                      <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                        {app.priority === 'Critical' && <ShieldAlert size={14} color="#fda4af" />}
                        {app.name}
                      </div>
                      {app.relayChannel && (
                        <div className="font-mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          Relay: {app.relayChannel}
                        </div>
                      )}
                    </td>
                    <td className="font-mono">{app.powerWatts} W</td>
                    <td className="font-mono">{amps.toFixed(2)} A</td>
                    <td>
                      <span className={`badge ${pMeta.className}`} title={pMeta.hint}>
                        <span className="badge-dot" />
                        {app.priority}
                      </span>
                    </td>
                    <td className="font-mono">
                      <span style={{ color: indivHours !== null && indivHours <= 1 ? '#fda4af' : '#e2e8f0' }}>
                        {formatDurationHours(indivHours)}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn btn-sm ${app.isOn ? 'btn-emerald' : 'btn-danger'}`}
                        onClick={() => onToggle(app.id)}
                        title={
                          relayHardwareConnected
                            ? 'Switch via connected relay hardware'
                            : 'Toggle in simulation mode'
                        }
                      >
                        <Power size={13} />
                        {app.isOn ? 'ON' : 'OFF'}
                      </button>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => openEdit(app)}
                          title="Edit appliance"
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => onDelete(app.id)}
                          title="Delete appliance"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
