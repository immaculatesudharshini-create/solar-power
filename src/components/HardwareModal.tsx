import React, { useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  Lightbulb,
  PlugZap,
  Radio,
  Settings2,
  Usb,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { HardwareConfig, SensorReading } from '../types/solar';

interface HardwareModalProps {
  isOpen: boolean;
  onClose: () => void;
  hardwareConfig: HardwareConfig;
  onUpdateHardwareConfig: (next: HardwareConfig) => void;
  capacityWh: number;
  nominalVoltage: number;
  onUpdateSystemSpecs: (capacityWh: number, nominalVoltage: number) => void;
  onInjectSensorPayload: (payload: Partial<SensorReading>) => void;
  // Arduino Uno R3 & Sound Alert props
  arduinoConnected: boolean;
  arduinoConnecting: boolean;
  arduinoError: string | null;
  arduinoSerialSupported: boolean;
  ledActive: boolean;
  ledSecondsRemaining: number;
  onConnectArduino: () => void;
  onDisconnectArduino: () => void;
  onTestLedOff: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onTestSound: () => void;
}

export const HardwareModal: React.FC<HardwareModalProps> = ({
  isOpen,
  onClose,
  hardwareConfig,
  onUpdateHardwareConfig,
  capacityWh,
  nominalVoltage,
  onUpdateSystemSpecs,
  onInjectSensorPayload,
  arduinoConnected,
  arduinoConnecting,
  arduinoError,
  arduinoSerialSupported,
  ledActive,
  ledSecondsRemaining,
  onConnectArduino,
  onDisconnectArduino,
  onTestLedOff,
  soundEnabled,
  onToggleSound,
  onTestSound,
}) => {
  const [capInput, setCapInput] = useState(String(capacityWh));
  const [voltInput, setVoltInput] = useState(String(nominalVoltage));
  const [jsonPayload, setJsonPayload] = useState(
    JSON.stringify(
      {
        batteryVoltage: 25.4,
        batteryCurrent: 8.5,
        solarVoltage: 38.2,
        solarCurrent: 9.4,
      },
      null,
      2,
    ),
  );
  const [payloadError, setPayloadError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSaveSpecs = () => {
    const cap = Number(capInput);
    const volt = Number(voltInput);
    if (!Number.isFinite(cap) || cap < 100 || cap > 100000) return;
    if (!Number.isFinite(volt) || volt < 6 || volt > 120) return;
    onUpdateSystemSpecs(cap, volt);
  };

  const handleTestPayload = () => {
    try {
      const parsed = JSON.parse(jsonPayload) as Partial<SensorReading>;
      setPayloadError(null);
      onInjectSensorPayload(parsed);
    } catch {
      setPayloadError('Invalid JSON format. Please check syntax.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">
            <Settings2 size={18} color="#f59e0b" />
            Hardware Integration &amp; System Configuration
          </h2>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {/* Arduino Uno R3 USB LED Integration (Web Serial API) */}
        <div
          className="rec-inner-card"
          style={{ marginBottom: 18, padding: 16 }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <div style={{ fontSize: '0.86rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 7 }}>
              <Usb size={16} color="#4F7CFF" />
              Arduino Uno R3 — LED Warning Indicator (USB)
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <span className={`badge ${arduinoConnected ? 'badge-live' : 'badge-neutral'}`}>
                <span className={arduinoConnected ? 'pulse-dot' : 'badge-dot'} />
                {arduinoConnected ? 'Connected' : 'Disconnected'}
              </span>
              <span className={`badge ${ledActive ? 'badge-warn chip-pulsing' : 'badge-neutral'}`}>
                <Lightbulb size={12} />
                {ledActive ? `LED ON (${ledSecondsRemaining}s)` : 'LED OFF'}
              </span>
            </div>
          </div>

          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 12 }}>
            Connect your Arduino Uno R3 via USB using Chrome or Edge to flash a physical warning LED for 60 seconds
            whenever backup drops to 1 hour. Warnings and sound alerts continue working even when disconnected.
          </div>

          {!arduinoSerialSupported && (
            <div
              style={{
                padding: '8px 12px',
                borderRadius: 16,
                background: 'var(--amber-tint)',
                border: '1px solid var(--amber-border)',
                color: 'var(--amber-text)',
                fontSize: '0.76rem',
                marginBottom: 10,
              }}
            >
              Web Serial API is not available in this browser. Open this site in Google Chrome or Microsoft Edge to
              connect your Arduino Uno R3.
            </div>
          )}

          {arduinoError && (
            <div
              style={{
                padding: '8px 12px',
                borderRadius: 16,
                background: 'var(--rose-tint)',
                border: '1px solid var(--rose-border)',
                color: 'var(--rose-text)',
                fontSize: '0.76rem',
                marginBottom: 10,
              }}
            >
              {arduinoError}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {!arduinoConnected ? (
              <button
                type="button"
                className="btn btn-teal btn-sm"
                onClick={onConnectArduino}
                disabled={arduinoConnecting || !arduinoSerialSupported}
              >
                <Usb size={14} />
                {arduinoConnecting ? 'Connecting…' : 'Connect Arduino'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-glass btn-sm"
                  onClick={onDisconnectArduino}
                >
                  Disconnect
                </button>
                {ledActive && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={onTestLedOff}
                  >
                    Turn LED OFF
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              className={`btn btn-sm ${soundEnabled ? 'btn-primary' : 'btn-glass'}`}
              onClick={onToggleSound}
            >
              {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              Sound: {soundEnabled ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              className="btn btn-glass btn-sm"
              onClick={onTestSound}
            >
              <Volume2 size={14} />
              Test Sound
            </button>
          </div>
        </div>

        {/* Sensor Source Mode */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 8 }}>
            1. Telemetry Sensor Source
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn ${hardwareConfig.sensorMode === 'simulated' ? 'btn-primary' : ''}`}
              onClick={() => onUpdateHardwareConfig({ ...hardwareConfig, sensorMode: 'simulated' })}
            >
              <Cpu size={15} />
              Simulated Demo Readings
            </button>
            <button
              type="button"
              className={`btn ${hardwareConfig.sensorMode === 'live' ? 'btn-emerald' : ''}`}
              onClick={() => onUpdateHardwareConfig({ ...hardwareConfig, sensorMode: 'live' })}
            >
              <Radio size={15} />
              Live Hardware Sensor Mode
            </button>
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 6 }}>
            In Live Hardware Mode, SolarPulse AI polls your configured sensor endpoint or accepts pushed JSON sensor
            packets and validates every reading before updating energy calculations.
          </div>

          {hardwareConfig.sensorMode === 'live' && (
            <div className="field-group" style={{ marginTop: 10 }}>
              <label className="field-label">Sensor HTTP JSON Endpoint (GET)</label>
              <input
                className="input font-mono"
                value={hardwareConfig.sensorEndpoint}
                onChange={(e) =>
                  onUpdateHardwareConfig({ ...hardwareConfig, sensorEndpoint: e.target.value })
                }
                placeholder="http://localhost:8080/api/sensors"
              />
            </div>
          )}
        </div>

        {/* Relay Hardware Confirmation */}
        <div
          style={{
            marginBottom: 18,
            padding: 12,
            borderRadius: 10,
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
            <PlugZap size={15} color="#06b6d4" />
            2. Physical Relay Hardware Control
          </div>
          <label className="switch">
            <div
              className={`switch-track ${hardwareConfig.relayHardwareConnected ? 'active' : ''}`}
              onClick={() =>
                onUpdateHardwareConfig({
                  ...hardwareConfig,
                  relayHardwareConnected: !hardwareConfig.relayHardwareConnected,
                })
              }
            >
              <div className="switch-thumb" />
            </div>
            <span style={{ fontSize: '0.84rem' }}>
              Compatible Relay Hardware Connected &amp; Confirmed
            </span>
          </label>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 6, display: 'flex', gap: 6 }}>
            <AlertTriangle size={14} color="#fbbf24" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Safety Policy: Only enable this when a physical relay controller is wired and verified. Otherwise,
              all automatic and manual switching is clearly labeled <strong>SIMULATED</strong>.
            </span>
          </div>
        </div>

        {/* Battery Configuration */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 8 }}>
            3. Battery Bank Specifications
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'end' }}>
            <div className="field-group">
              <label className="field-label">Battery Capacity (Wh)</label>
              <input
                className="input font-mono"
                type="number"
                min="100"
                max="100000"
                value={capInput}
                onChange={(e) => setCapInput(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label className="field-label">Nominal Voltage (V)</label>
              <input
                className="input font-mono"
                type="number"
                min="6"
                max="120"
                value={voltInput}
                onChange={(e) => setVoltInput(e.target.value)}
              />
            </div>
            <button type="button" className="btn btn-primary" onClick={handleSaveSpecs}>
              Apply
            </button>
          </div>
        </div>

        {/* Sensor Packet Tester */}
        <div>
          <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 6 }}>
            4. Test / Inject Sensor Reading Packet (JSON)
          </div>
          <textarea
            className="input font-mono"
            rows={5}
            style={{ width: '100%', resize: 'vertical' }}
            value={jsonPayload}
            onChange={(e) => setJsonPayload(e.target.value)}
          />
          {payloadError && (
            <div style={{ color: '#fda4af', fontSize: '0.78rem', marginTop: 4 }}>{payloadError}</div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() =>
                onInjectSensorPayload({
                  batteryVoltage: -2,
                  batteryCurrent: 0,
                  solarVoltage: 0,
                  solarCurrent: 0,
                })
              }
            >
              Test Invalid Sensor Alert
            </button>
            <button type="button" className="btn btn-sm btn-emerald" onClick={handleTestPayload}>
              Send Sensor Reading
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
