import { describe, expect, it } from 'vitest';
import {
  calculateBatteryPercentage,
  calculateIndividualOperatingTimeHours,
  calculateSolarPowerW,
  calculateSystemBackupTimeHours,
  getBatteryChargeStatus,
  getSwitchOffSuggestions,
  recalculateStoredEnergy,
  validateSensorReading,
} from './solarEngine';
import type { Appliance } from '../types/solar';

describe('SolarPulse AI Energy Engine', () => {
  it('never adds solar energy when solar power is zero', () => {
    const res = recalculateStoredEnergy({
      previousStoredWh: 1000,
      capacityWh: 2400,
      solarPowerW: 0,
      activeLoadW: 200,
      elapsedMs: 3_600_000, // 1 hour
    });
    expect(res.solarGeneratedWh).toBe(0);
    expect(res.energyConsumedWh).toBe(200);
    expect(res.newStoredWh).toBe(800);
  });

  it('clamps stored energy between 0 and capacityWh', () => {
    const over = recalculateStoredEnergy({
      previousStoredWh: 2350,
      capacityWh: 2400,
      solarPowerW: 500,
      activeLoadW: 0,
      elapsedMs: 3_600_000,
    });
    expect(over.newStoredWh).toBe(2400);

    const under = recalculateStoredEnergy({
      previousStoredWh: 50,
      capacityWh: 2400,
      solarPowerW: 0,
      activeLoadW: 500,
      elapsedMs: 3_600_000,
    });
    expect(under.newStoredWh).toBe(0);
  });

  it('distinguishes individual appliance operating time vs total system backup time', () => {
    // 1000 Wh stored, 200W fridge + 800W AC = 1000W total load, 0W solar
    const fridgeAlone = calculateIndividualOperatingTimeHours(1000, 200);
    const totalSystem = calculateSystemBackupTimeHours(1000, 1000, 0);
    expect(fridgeAlone).toBe(5); // 5 hours alone
    expect(totalSystem).toBe(1); // 1 hour together
  });

  it('accounts for solar generation in system backup time', () => {
    // 1000 Wh stored, 1000W load, 500W solar => net drain 500W => 2 hours
    expect(calculateSystemBackupTimeHours(1000, 1000, 500)).toBe(2);
    // 500W load, 600W solar => sustained (null)
    expect(calculateSystemBackupTimeHours(1000, 500, 600)).toBeNull();
  });

  it('only suggests Just Important appliances for switching off and computes gained hours', () => {
    const appliances: Appliance[] = [
      { id: '1', name: 'Medical CPAP', powerWatts: 100, priority: 'Critical', isOn: true },
      { id: '2', name: 'Wi-Fi Router', powerWatts: 50, priority: 'Important', isOn: true },
      { id: '3', name: 'Water Heater', powerWatts: 600, priority: 'Just Important', isOn: true },
      { id: '4', name: 'Living Room TV', powerWatts: 150, priority: 'Just Important', isOn: true },
    ];
    // Total = 900W, stored = 900Wh -> current backup = 1.0h
    const suggestions = getSwitchOffSuggestions({
      storedEnergyWh: 900,
      appliances,
      solarPowerW: 0,
    });

    expect(suggestions.map((s) => s.appliance.name)).toEqual(['Water Heater', 'Living Room TV']);
    // Switching off Water Heater (600W) leaves 300W -> 900/300 = 3.0h (+2.0h gain)
    expect(suggestions[0].newBackupHours).toBe(3);
    expect(suggestions[0].additionalHours).toBe(2);
  });

  it('validates sensor readings and catches missing or invalid values', () => {
    expect(validateSensorReading(null).valid).toBe(false);
    expect(
      validateSensorReading({
        batteryVoltage: -5,
        batteryCurrent: 10,
        solarVoltage: 20,
        solarCurrent: 5,
      }).valid,
    ).toBe(false);
    expect(
      validateSensorReading({
        batteryVoltage: 25.2,
        batteryCurrent: -8.5,
        solarVoltage: 36.4,
        solarCurrent: 6.2,
      }).valid,
    ).toBe(true);
  });

  it('computes solar power as 0 when sunlight stops and detects charge status', () => {
    expect(calculateSolarPowerW(0, 5)).toBe(0);
    expect(calculateSolarPowerW(36, 0)).toBe(0);
    expect(calculateSolarPowerW(36, 10)).toBe(360);
    expect(calculateBatteryPercentage(1200, 2400)).toBe(50);
    expect(getBatteryChargeStatus(400, 200, 1200, 2400)).toBe('Charging');
    expect(getBatteryChargeStatus(100, 400, 1200, 2400)).toBe('Discharging');
  });
});
