import type {
  Appliance,
  BatteryChargeStatus,
  SensorReading,
  SensorValidationResult,
  SwitchOffSuggestion,
} from '../types/solar';

export const ONE_HOUR_WARNING_THRESHOLD = 1.0;

/**
 * Validates incoming sensor readings for missing, NaN, or physically invalid values.
 */
export function validateSensorReading(reading: Partial<SensorReading> | null | undefined): SensorValidationResult {
  if (!reading) {
    return { valid: false, error: 'Sensor reading payload is missing.' };
  }

  const fields: Array<[keyof SensorReading, number | undefined]> = [
    ['batteryVoltage', reading.batteryVoltage],
    ['batteryCurrent', reading.batteryCurrent],
    ['solarVoltage', reading.solarVoltage],
    ['solarCurrent', reading.solarCurrent],
  ];

  for (const [name, value] of fields) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return { valid: false, error: `Invalid or missing sensor value for ${name}.` };
    }
  }

  if (reading.batteryVoltage! <= 0 || reading.batteryVoltage! > 120) {
    return {
      valid: false,
      error: `Battery voltage (${reading.batteryVoltage} V) is out of safe range (0–120 V).`,
    };
  }

  if (reading.solarVoltage! < 0 || reading.solarVoltage! > 250) {
    return {
      valid: false,
      error: `Solar voltage (${reading.solarVoltage} V) is out of valid range (0–250 V).`,
    };
  }

  if (reading.solarCurrent! < 0 || reading.solarCurrent! > 150) {
    return {
      valid: false,
      error: `Solar current (${reading.solarCurrent} A) is out of valid range (0–150 A).`,
    };
  }

  if (Math.abs(reading.batteryCurrent!) > 300) {
    return {
      valid: false,
      error: `Battery current (${reading.batteryCurrent} A) exceeds sensor limit (±300 A).`,
    };
  }

  return { valid: true };
}

/**
 * Clamps stored energy strictly between 0 and configured capacity.
 */
export function clampEnergyWh(energyWh: number, capacityWh: number): number {
  if (!Number.isFinite(energyWh) || !Number.isFinite(capacityWh) || capacityWh <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(capacityWh, energyWh));
}

/**
 * Calculates battery charge percentage (0 - 100%).
 */
export function calculateBatteryPercentage(storedWh: number, capacityWh: number): number {
  if (capacityWh <= 0) return 0;
  const clamped = clampEnergyWh(storedWh, capacityWh);
  return Math.round((clamped / capacityWh) * 1000) / 10;
}

/**
 * Calculates solar generation power in Watts.
 * Returns 0 when there is no sunlight (0 V or 0 A).
 */
export function calculateSolarPowerW(solarVoltage: number, solarCurrent: number): number {
  if (!Number.isFinite(solarVoltage) || !Number.isFinite(solarCurrent)) return 0;
  if (solarVoltage <= 0 || solarCurrent <= 0) return 0;
  return Math.round(solarVoltage * solarCurrent * 10) / 10;
}

/**
 * Sums the power requirement (W) of all appliances that are currently ON.
 */
export function calculateTotalActiveLoadW(appliances: Appliance[]): number {
  return appliances.reduce((sum, app) => (app.isOn ? sum + Math.max(0, app.powerWatts) : sum), 0);
}

/**
 * Derives or returns an appliance's current draw in Amps.
 */
export function getApplianceCurrentAmps(appliance: Appliance, systemVoltage: number): number {
  if (typeof appliance.currentAmps === 'number' && Number.isFinite(appliance.currentAmps) && appliance.currentAmps >= 0) {
    return appliance.currentAmps;
  }
  const safeVoltage = systemVoltage > 0 ? systemVoltage : 24;
  return Math.round((appliance.powerWatts / safeVoltage) * 100) / 100;
}

/**
 * Individual appliance operating time (hours) using available battery energy alone.
 * Clearly distinct from total system backup time.
 */
export function calculateIndividualOperatingTimeHours(
  storedEnergyWh: number,
  appliancePowerWatts: number,
): number | null {
  if (appliancePowerWatts <= 0) return null;
  if (storedEnergyWh <= 0) return 0;
  return storedEnergyWh / appliancePowerWatts;
}

/**
 * Total system backup time (hours) when all active appliances operate together,
 * factoring in live solar power generation.
 * Returns null when solar generation >= total active load (system is sustained/charging).
 */
export function calculateSystemBackupTimeHours(
  storedEnergyWh: number,
  totalActiveLoadW: number,
  solarPowerW: number,
): number | null {
  const netDrainW = totalActiveLoadW - Math.max(0, solarPowerW);
  if (netDrainW <= 0) {
    return null; // Solar covers or exceeds active load
  }
  if (storedEnergyWh <= 0) {
    return 0;
  }
  return storedEnergyWh / netDrainW;
}

/**
 * Smart Battery Recalculation:
 * New Stored Energy = Previous Stored Energy + Solar Energy Generated - Energy Consumed by Appliances
 */
export function recalculateStoredEnergy(params: {
  previousStoredWh: number;
  capacityWh: number;
  solarPowerW: number;
  activeLoadW: number;
  elapsedMs: number;
}): {
  newStoredWh: number;
  solarGeneratedWh: number;
  energyConsumedWh: number;
} {
  const { previousStoredWh, capacityWh, solarPowerW, activeLoadW, elapsedMs } = params;
  const safeElapsedHours = Math.max(0, elapsedMs) / 3_600_000;

  // Never add solar energy when solar power is 0
  const solarGeneratedWh = solarPowerW > 0 ? solarPowerW * safeElapsedHours : 0;
  const energyConsumedWh = activeLoadW > 0 ? activeLoadW * safeElapsedHours : 0;

  const rawNewWh = previousStoredWh + solarGeneratedWh - energyConsumedWh;
  const newStoredWh = clampEnergyWh(rawNewWh, capacityWh);

  return {
    newStoredWh,
    solarGeneratedWh,
    energyConsumedWh,
  };
}

/**
 * Determines whether the battery is Charging, Discharging, or Maintaining.
 */
export function getBatteryChargeStatus(
  solarPowerW: number,
  activeLoadW: number,
  storedWh: number,
  capacityWh: number,
): BatteryChargeStatus {
  const netW = solarPowerW - activeLoadW;
  if (netW > 1 && storedWh < capacityWh) {
    return 'Charging';
  }
  if (netW < -1 && storedWh > 0) {
    return 'Discharging';
  }
  return 'Maintaining';
}

/**
 * Estimates battery voltage from SoC when simulating sensor readings.
 * Models a realistic 24V LiFePO4/Lead-Acid curve with load sag and solar charge boost.
 */
export function estimateSimulatedBatteryVoltage(
  nominalVoltage: number,
  batteryPct: number,
  netPowerW: number,
): number {
  const baseFactor = 0.92 + (batteryPct / 100) * 0.16; // ~22.1V empty to ~25.9V full on 24V
  const chargeBoost = netPowerW > 0 ? 0.35 : netPowerW < -50 ? -0.25 : 0;
  return Math.round((nominalVoltage * baseFactor + chargeBoost) * 100) / 100;
}

/**
 * Generates suggestions for switching OFF "Just Important" appliances,
 * including the exact estimated additional backup time gained for each.
 */
export function getSwitchOffSuggestions(params: {
  storedEnergyWh: number;
  appliances: Appliance[];
  solarPowerW: number;
}): SwitchOffSuggestion[] {
  const { storedEnergyWh, appliances, solarPowerW } = params;
  const totalActiveLoadW = calculateTotalActiveLoadW(appliances);
  const currentBackupHours = calculateSystemBackupTimeHours(
    storedEnergyWh,
    totalActiveLoadW,
    solarPowerW,
  );

  const justImportantOn = appliances.filter(
    (app) => app.isOn && app.priority === 'Just Important',
  );

  const suggestions: SwitchOffSuggestion[] = justImportantOn.map((app) => {
    const newLoadW = Math.max(0, totalActiveLoadW - app.powerWatts);
    const newBackupHours = calculateSystemBackupTimeHours(
      storedEnergyWh,
      newLoadW,
      solarPowerW,
    );

    const additionalHours =
      currentBackupHours !== null && newBackupHours !== null
        ? Math.max(0, newBackupHours - currentBackupHours)
        : null;

    return {
      appliance: app,
      currentBackupHours,
      newBackupHours,
      additionalHours,
      reason:
        newBackupHours === null
          ? `Switching off ${app.name} (${app.powerWatts} W) lets solar sustain the remaining load.`
          : additionalHours !== null
            ? `Saves ${app.powerWatts} W and extends backup by +${formatDurationHours(additionalHours)}.`
            : `Reduces load by ${app.powerWatts} W.`,
    };
  });

  // Sort by highest power draw descending so the most effective savings appear first
  return suggestions.sort((a, b) => b.appliance.powerWatts - a.appliance.powerWatts);
}

/**
 * Formats hours into a human-friendly string like "2h 15m" or "45m".
 */
export function formatDurationHours(hours: number | null): string {
  if (hours === null) return 'Sustained (Solar ≥ Load)';
  if (!Number.isFinite(hours) || hours <= 0) return '0m';

  const totalMinutes = Math.round(hours * 60);
  if (totalMinutes < 1) return '< 1m';
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}
