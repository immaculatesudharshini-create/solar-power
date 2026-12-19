export type PriorityLevel = 'Critical' | 'Important' | 'Just Important';

export type SensorSourceMode = 'simulated' | 'live';

export type BatteryChargeStatus = 'Charging' | 'Discharging' | 'Maintaining';

export interface Appliance {
  id: string;
  name: string;
  powerWatts: number;
  currentAmps?: number; // Optional explicit Amps; if omitted, derived from powerWatts / systemVoltage
  priority: PriorityLevel;
  isOn: boolean;
  relayChannel?: string; // Optional physical relay channel ID when relay hardware is connected
}

export interface SensorReading {
  batteryVoltage: number; // V
  batteryCurrent: number; // A (positive = charging into battery, negative = discharging from battery)
  solarVoltage: number; // V
  solarCurrent: number; // A
  timestamp: number;
  source: SensorSourceMode;
}

export interface SensorValidationResult {
  valid: boolean;
  error?: string;
}

export interface TelemetryPoint {
  timestamp: number;
  label: string;
  storedEnergyWh: number;
  solarPowerW: number;
  applianceLoadW: number;
  batteryPct: number;
}

export type EventCategory =
  | 'sensor'
  | 'appliance'
  | 'auto-management'
  | 'warning'
  | 'manual-update'
  | 'error'
  | 'hardware';

export interface SystemEvent {
  id: string;
  timestamp: number;
  category: EventCategory;
  title: string;
  detail: string;
  simulated: boolean;
}

export interface SwitchOffSuggestion {
  appliance: Appliance;
  currentBackupHours: number | null;
  newBackupHours: number | null;
  additionalHours: number | null;
  reason: string;
}

export interface HardwareConfig {
  sensorMode: SensorSourceMode;
  relayHardwareConnected: boolean;
  relayEndpoint: string;
  sensorEndpoint: string;
}
