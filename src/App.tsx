import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Clock,
  Cpu,
  Lightbulb,
  Moon,
  Play,
  Pause,
  Settings,
  Sun,
  Usb,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type {
  Appliance,
  HardwareConfig,
  SensorReading,
  SystemEvent,
  TelemetryPoint,
} from './types/solar';
import {
  ONE_HOUR_WARNING_THRESHOLD,
  calculateBatteryPercentage,
  calculateSolarPowerW,
  calculateSystemBackupTimeHours,
  calculateTotalActiveLoadW,
  clampEnergyWh,
  estimateSimulatedBatteryVoltage,
  formatDurationHours,
  getBatteryChargeStatus,
  getSwitchOffSuggestions,
  recalculateStoredEnergy,
  validateSensorReading,
} from './utils/solarEngine';
import { TelemetryCharts } from './components/TelemetryCharts';
import { ApplianceManager } from './components/ApplianceManager';
import { SmartRecommendations } from './components/SmartRecommendations';
import { EventLog } from './components/EventLog';
import { HardwareModal } from './components/HardwareModal';
import { AnimatedNumber } from './components/AnimatedNumber';
import { arduinoSerial, isWebSerialSupported } from './utils/arduinoSerial';
import { playLowBatteryAlertSound, unlockAudio } from './utils/soundAlert';

const LOW_BATTERY_ALERT_MSG =
  'LOW BATTERY ALERT! Only 1 hour of estimated backup time remains. Please switch OFF unnecessary appliances to increase backup time.';
const LED_DURATION_SECONDS = 60;

const STORAGE_KEY = 'solarpulse_ai_state_v2';

const DEFAULT_APPLIANCES: Appliance[] = [
  { id: 'app-1', name: 'Medical CPAP / Oxygen', powerWatts: 95, priority: 'Critical', isOn: true, relayChannel: 'CH-01' },
  { id: 'app-2', name: 'Home Security & Router', powerWatts: 45, priority: 'Critical', isOn: true, relayChannel: 'CH-02' },
  { id: 'app-3', name: 'Inverter Refrigerator', powerWatts: 180, priority: 'Important', isOn: true, relayChannel: 'CH-03' },
  { id: 'app-4', name: 'LED Room Lighting', powerWatts: 60, priority: 'Important', isOn: true, relayChannel: 'CH-04' },
  { id: 'app-5', name: 'Electric Water Heater', powerWatts: 650, priority: 'Just Important', isOn: true, relayChannel: 'CH-05' },
  { id: 'app-6', name: 'Living Room Smart TV', powerWatts: 140, priority: 'Just Important', isOn: true, relayChannel: 'CH-06' },
  { id: 'app-7', name: 'Air Purifier', powerWatts: 75, priority: 'Just Important', isOn: false, relayChannel: 'CH-07' },
];

interface PersistedState {
  capacityWh: number;
  nominalVoltage: number;
  storedEnergyWh: number;
  appliances: Appliance[];
  autoPowerManagement: boolean;
  hardwareConfig: HardwareConfig;
}

function loadInitialState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (
        typeof parsed.capacityWh === 'number' &&
        typeof parsed.storedEnergyWh === 'number' &&
        Array.isArray(parsed.appliances)
      ) {
        return {
          capacityWh: parsed.capacityWh,
          nominalVoltage: parsed.nominalVoltage ?? 24,
          storedEnergyWh: clampEnergyWh(parsed.storedEnergyWh, parsed.capacityWh),
          appliances: parsed.appliances,
          autoPowerManagement: Boolean(parsed.autoPowerManagement),
          hardwareConfig: parsed.hardwareConfig ?? {
            sensorMode: 'simulated',
            relayHardwareConnected: false,
            relayEndpoint: 'http://localhost:8080/api/relay',
            sensorEndpoint: 'http://localhost:8080/api/sensors',
          },
        };
      }
    }
  } catch {
    // Ignore corrupted storage
  }
  return {
    capacityWh: 2400,
    nominalVoltage: 24,
    storedEnergyWh: 1560, // 65%
    appliances: DEFAULT_APPLIANCES,
    autoPowerManagement: false,
    hardwareConfig: {
      sensorMode: 'simulated',
      relayHardwareConnected: false,
      relayEndpoint: 'http://localhost:8080/api/relay',
      sensorEndpoint: 'http://localhost:8080/api/sensors',
    },
  };
}

export function App() {
  const initial = useMemo(() => loadInitialState(), []);

  const [capacityWh, setCapacityWh] = useState<number>(initial.capacityWh);
  const [nominalVoltage, setNominalVoltage] = useState<number>(initial.nominalVoltage);
  const [storedEnergyWh, setStoredEnergyWh] = useState<number>(initial.storedEnergyWh);
  const [appliances, setAppliances] = useState<Appliance[]>(initial.appliances);
  const [autoPowerManagement, setAutoPowerManagement] = useState<boolean>(initial.autoPowerManagement);
  const [hardwareConfig, setHardwareConfig] = useState<HardwareConfig>(initial.hardwareConfig);

  // Simulation controls
  const [sunlightPct, setSunlightPct] = useState<number>(55); // 0% = night, 100% = peak sun
  const [simSpeed, setSimSpeed] = useState<number>(10); // 1x, 10x, 60x
  const [isSimRunning, setIsSimRunning] = useState<boolean>(true);

  // Telemetry & counters
  const [sensorReading, setSensorReading] = useState<SensorReading>({
    batteryVoltage: 24.8,
    batteryCurrent: -12.5,
    solarVoltage: 36.2,
    solarCurrent: 12.1,
    timestamp: Date.now(),
    source: initial.hardwareConfig.sensorMode,
  });
  const [sensorError, setSensorError] = useState<string | null>(null);
  const [totalSolarGeneratedWh, setTotalSolarGeneratedWh] = useState<number>(0);
  const [totalConsumedWh, setTotalConsumedWh] = useState<number>(0);

  // Manual battery energy input
  const [manualWhInput, setManualWhInput] = useState<string>(String(Math.round(initial.storedEnergyWh)));
  const [manualInputError, setManualInputError] = useState<string | null>(null);

  // Notifications, history & modals
  const [autoActionBanner, setAutoActionBanner] = useState<string | null>(null);
  const [hardwareModalOpen, setHardwareModalOpen] = useState<boolean>(false);

  // Arduino Uno R3 Web Serial & Website Sound Alert state
  const [arduinoConnected, setArduinoConnected] = useState<boolean>(false);
  const [arduinoConnecting, setArduinoConnecting] = useState<boolean>(false);
  const [arduinoError, setArduinoError] = useState<string | null>(null);
  const [ledActive, setLedActive] = useState<boolean>(false);
  const [ledSecondsRemaining, setLedSecondsRemaining] = useState<number>(0);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('solarpulse_sound_enabled');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [demoWarningActive, setDemoWarningActive] = useState<boolean>(false);
  const arduinoSerialSupported = useMemo(() => isWebSerialSupported(), []);
  const [history, setHistory] = useState<TelemetryPoint[]>(() => [
    {
      timestamp: Date.now(),
      label: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      storedEnergyWh: initial.storedEnergyWh,
      solarPowerW: 438,
      applianceLoadW: calculateTotalActiveLoadW(initial.appliances),
      batteryPct: calculateBatteryPercentage(initial.storedEnergyWh, initial.capacityWh),
    },
  ]);
  const [events, setEvents] = useState<SystemEvent[]>([
    {
      id: 'init-1',
      timestamp: Date.now(),
      category: 'sensor',
      title: 'SolarPulse AI Initialized',
      detail: `Started in ${initial.hardwareConfig.sensorMode === 'simulated' ? 'Simulated Demo' : 'Live Hardware'} mode with ${Math.round(initial.storedEnergyWh)} Wh stored.`,
      simulated: initial.hardwareConfig.sensorMode === 'simulated',
    },
  ]);

  const lastTickRef = useRef<number>(Date.now());
  const lastWarningActiveRef = useRef<boolean>(false);
  const ledTimerRef = useRef<number | null>(null);
  const arduinoConnectedRef = useRef<boolean>(false);
  const soundEnabledRef = useRef<boolean>(soundEnabled);

  useEffect(() => {
    arduinoConnectedRef.current = arduinoConnected;
  }, [arduinoConnected]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    try {
      localStorage.setItem('solarpulse_sound_enabled', String(soundEnabled));
    } catch {
      // ignore storage errors
    }
  }, [soundEnabled]);

  const pushEvent = useCallback(
    (category: SystemEvent['category'], title: string, detail: string, simulated: boolean) => {
      setEvents((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          category,
          title,
          detail,
          simulated,
        },
        ...prev.slice(0, 79),
      ]);
    },
    [],
  );

  // Persist key state
  useEffect(() => {
    try {
      const payload: PersistedState = {
        capacityWh,
        nominalVoltage,
        storedEnergyWh,
        appliances,
        autoPowerManagement,
        hardwareConfig,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [capacityWh, nominalVoltage, storedEnergyWh, appliances, autoPowerManagement, hardwareConfig]);

  // Derived metrics
  const solarPowerW = useMemo(
    () => calculateSolarPowerW(sensorReading.solarVoltage, sensorReading.solarCurrent),
    [sensorReading.solarVoltage, sensorReading.solarCurrent],
  );
  const totalActiveLoadW = useMemo(() => calculateTotalActiveLoadW(appliances), [appliances]);
  const batteryPct = useMemo(
    () => calculateBatteryPercentage(storedEnergyWh, capacityWh),
    [storedEnergyWh, capacityWh],
  );
  const systemBackupHours = useMemo(
    () => calculateSystemBackupTimeHours(storedEnergyWh, totalActiveLoadW, solarPowerW),
    [storedEnergyWh, totalActiveLoadW, solarPowerW],
  );
  const chargeStatus = useMemo(
    () => getBatteryChargeStatus(solarPowerW, totalActiveLoadW, storedEnergyWh, capacityWh),
    [solarPowerW, totalActiveLoadW, storedEnergyWh, capacityWh],
  );
  const switchOffSuggestions = useMemo(
    () =>
      getSwitchOffSuggestions({
        storedEnergyWh,
        appliances,
        solarPowerW,
      }),
    [storedEnergyWh, appliances, solarPowerW],
  );

  const isOneHourWarning =
    systemBackupHours !== null &&
    systemBackupHours <= ONE_HOUR_WARNING_THRESHOLD &&
    totalActiveLoadW > 0;

  const warningBannerVisible = isOneHourWarning || demoWarningActive;

  // 60-second LED countdown timer (keeps website indicator synced with Arduino millis())
  const startLedCountdown = useCallback(() => {
    if (ledTimerRef.current !== null) {
      window.clearInterval(ledTimerRef.current);
      ledTimerRef.current = null;
    }
    setLedActive(true);
    setLedSecondsRemaining(LED_DURATION_SECONDS);
    ledTimerRef.current = window.setInterval(() => {
      setLedSecondsRemaining((prev) => {
        if (prev <= 1) {
          if (ledTimerRef.current !== null) {
            window.clearInterval(ledTimerRef.current);
            ledTimerRef.current = null;
          }
          setLedActive(false);
          pushEvent(
            'hardware',
            'Arduino LED Switched OFF',
            arduinoConnectedRef.current
              ? '60-second warning LED duration completed — LED turned OFF automatically.'
              : '60-second simulated warning LED timer completed.',
            !arduinoConnectedRef.current,
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, [pushEvent]);

  const stopLedCountdown = useCallback(() => {
    if (ledTimerRef.current !== null) {
      window.clearInterval(ledTimerRef.current);
      ledTimerRef.current = null;
    }
    setLedActive(false);
    setLedSecondsRemaining(0);
  }, []);

  useEffect(() => {
    return () => {
      if (ledTimerRef.current !== null) {
        window.clearInterval(ledTimerRef.current);
      }
      void arduinoSerial.disconnect();
    };
  }, []);

  // Arduino Uno R3 Web Serial Connect / Disconnect handlers
  const handleConnectArduino = useCallback(async () => {
    setArduinoError(null);
    setArduinoConnecting(true);
    try {
      await arduinoSerial.connect(
        (msg) => {
          if (msg === 'ACK:LED_ON') {
            pushEvent(
              'hardware',
              'Arduino LED Activated (ACK)',
              'Arduino Uno R3 confirmed warning LED is ON for 60 seconds.',
              false,
            );
          } else if (msg === 'ACK:LED_OFF') {
            stopLedCountdown();
            pushEvent(
              'hardware',
              'Arduino LED Switched OFF (ACK)',
              'Arduino Uno R3 confirmed warning LED is now OFF.',
              false,
            );
          } else if (msg === 'ACK:READY') {
            pushEvent(
              'hardware',
              'Arduino Uno R3 Ready',
              'Serial handshake complete at 9600 baud.',
              false,
            );
          }
        },
        () => {
          setArduinoConnected(false);
          stopLedCountdown();
          setArduinoError('Arduino USB connection was lost. Check the USB cable and reconnect.');
          pushEvent(
            'hardware',
            'Arduino Disconnected',
            'USB serial connection closed unexpectedly. Website warnings & sound continue working.',
            false,
          );
        },
      );
      setArduinoConnected(true);
      pushEvent(
        'hardware',
        'Arduino Connected',
        'Connected to Arduino Uno R3 via Web Serial API (9600 baud).',
        false,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to connect to Arduino Uno R3.';
      setArduinoError(message);
      pushEvent('error', 'Arduino Connection Error', message, false);
    } finally {
      setArduinoConnecting(false);
    }
  }, [pushEvent, stopLedCountdown]);

  const handleDisconnectArduino = useCallback(async () => {
    await arduinoSerial.disconnect();
    setArduinoConnected(false);
    stopLedCountdown();
    setArduinoError(null);
    pushEvent(
      'hardware',
      'Arduino Disconnected',
      'Arduino Uno R3 disconnected by user. Website warnings & sound remain active.',
      false,
    );
  }, [pushEvent, stopLedCountdown]);

  const handleForceLedOff = useCallback(async () => {
    if (arduinoConnectedRef.current) {
      await arduinoSerial.sendCommand('LED_OFF');
    }
    stopLedCountdown();
    pushEvent(
      'hardware',
      'Arduino LED Switched OFF',
      'LED turned OFF manually.',
      !arduinoConnectedRef.current,
    );
  }, [pushEvent, stopLedCountdown]);

  const handleTestSound = useCallback(async () => {
    await unlockAudio();
    const played = await playLowBatteryAlertSound();
    pushEvent(
      'warning',
      'Test Sound Alert Played',
      played
        ? 'Browser-generated low battery warning sound played successfully.'
        : 'Browser blocked audio playback. Click anywhere on the page and try again.',
      true,
    );
  }, [pushEvent]);

  // Core reusable alert trigger (sound + Arduino LED + non-blocking logging)
  const triggerLowBatteryAlertActions = useCallback(
    (sourceLabel: string, backupLabel: string) => {
      // 1. Log warning
      pushEvent(
        'warning',
        `One-Hour Warning Triggered (${sourceLabel})`,
        `${LOW_BATTERY_ALERT_MSG} (Estimated backup: ${backupLabel}).`,
        !arduinoConnectedRef.current,
      );

      // 2. Play website sound alert (works even if Arduino is disconnected)
      if (soundEnabledRef.current) {
        void playLowBatteryAlertSound().then((played) => {
          pushEvent(
            'warning',
            'Website Sound Notification Played',
            played
              ? 'Played low battery warning chime via Web Audio API.'
              : 'Audio could not play automatically (waiting for user gesture).',
            true,
          );
        });
      }

      // 3. Activate Arduino LED for 60s if connected (non-blocking)
      if (!ledActive) {
        startLedCountdown();
        if (arduinoConnectedRef.current) {
          void arduinoSerial.sendCommand('WARN_1H').then((sent) => {
            if (sent) {
              pushEvent(
                'hardware',
                'Arduino LED Activated',
                'Sent WARN_1H command to Arduino Uno R3 — LED ON for 60 seconds (non-blocking millis()).',
                false,
              );
            } else {
              pushEvent(
                'error',
                'Arduino Command Failed',
                'Could not send WARN_1H command. Sound and visual alerts remain active.',
                false,
              );
            }
          });
        } else {
          pushEvent(
            'hardware',
            'Arduino LED Simulated (Disconnected)',
            'Arduino is not connected; 60-second LED warning indicator is shown on the dashboard only.',
            true,
          );
        }
      }

      // 4. Log recommendations
      if (switchOffSuggestions.length > 0) {
        const recNames = switchOffSuggestions
          .map((s) => `${s.appliance.name} (${s.appliance.powerWatts} W)`)
          .join(', ');
        pushEvent(
          'appliance',
          'Appliance Switching Recommendations',
          `Suggested switching OFF (Just Important): ${recNames}.`,
          !hardwareConfig.relayHardwareConnected,
        );
      }
    },
    [
      hardwareConfig.relayHardwareConnected,
      ledActive,
      pushEvent,
      startLedCountdown,
      switchOffSuggestions,
    ],
  );

  // Friendly display-only greeting & ring gauge geometry
  const hourNow = new Date().getHours();
  const greetingText =
    hourNow < 12 ? 'Good morning' : hourNow < 18 ? 'Good afternoon' : 'Good evening';
  const greetingEmoji = hourNow < 18 ? '☀️' : '🌙';
  const ringRadius = 24;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCirc * (1 - Math.max(0, Math.min(100, batteryPct)) / 100);
  const humanBackupLine =
    systemBackupHours === null
      ? 'Solar generation is covering your load — your battery is staying topped up.'
      : `Your battery will last about ${formatDurationHours(systemBackupHours)} at the current load.`;

  // Apply a validated sensor reading and recalculate energy without double-counting
  const applySensorReading = useCallback(
    (raw: Partial<SensorReading>, sourceOverride?: 'simulated' | 'live') => {
      const validation = validateSensorReading(raw);
      if (!validation.valid) {
        const msg = validation.error ?? 'Invalid sensor reading received.';
        setSensorError(msg);
        pushEvent('error', 'Sensor Reading Rejected', msg, (sourceOverride ?? hardwareConfig.sensorMode) === 'simulated');
        return;
      }

      setSensorError(null);
      const now = Date.now();
      const elapsedRealMs = Math.max(0, now - lastTickRef.current);
      lastTickRef.current = now;

      const source = sourceOverride ?? hardwareConfig.sensorMode;
      const effectiveElapsedMs = source === 'simulated' ? elapsedRealMs * simSpeed : elapsedRealMs;

      const nextSolarW = calculateSolarPowerW(raw.solarVoltage!, raw.solarCurrent!);

      setSensorReading({
        batteryVoltage: raw.batteryVoltage!,
        batteryCurrent: raw.batteryCurrent!,
        solarVoltage: raw.solarVoltage!,
        solarCurrent: raw.solarCurrent!,
        timestamp: now,
        source,
      });

      setStoredEnergyWh((prevWh) => {
        const { newStoredWh, solarGeneratedWh, energyConsumedWh } = recalculateStoredEnergy({
          previousStoredWh: prevWh,
          capacityWh,
          solarPowerW: nextSolarW,
          activeLoadW: totalActiveLoadW,
          elapsedMs: effectiveElapsedMs,
        });

        if (solarGeneratedWh > 0) {
          setTotalSolarGeneratedWh((s) => s + solarGeneratedWh);
        }
        if (energyConsumedWh > 0) {
          setTotalConsumedWh((c) => c + energyConsumedWh);
        }

        const nextPct = calculateBatteryPercentage(newStoredWh, capacityWh);
        setHistory((prevHist) => [
          ...prevHist.slice(-39),
          {
            timestamp: now,
            label: new Date(now).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
            storedEnergyWh: newStoredWh,
            solarPowerW: nextSolarW,
            applianceLoadW: totalActiveLoadW,
            batteryPct: nextPct,
          },
        ]);

        return newStoredWh;
      });
    },
    [capacityWh, hardwareConfig.sensorMode, pushEvent, simSpeed, totalActiveLoadW],
  );

  // Simulation / Live Polling Tick
  useEffect(() => {
    lastTickRef.current = Date.now();
    const interval = setInterval(async () => {
      if (hardwareConfig.sensorMode === 'simulated') {
        if (!isSimRunning) {
          lastTickRef.current = Date.now();
          return;
        }
        // Derive deterministic solar V & A from sunlightPct (0% = strictly 0 W)
        const sVoltage = sunlightPct <= 0 ? 0 : Math.round((32 + (sunlightPct / 100) * 10) * 10) / 10;
        const sCurrent = sunlightPct <= 0 ? 0 : Math.round(((sunlightPct / 100) * 18) * 100) / 100;
        const sPower = calculateSolarPowerW(sVoltage, sCurrent);
        const netPowerW = sPower - totalActiveLoadW;
        const bVoltage = estimateSimulatedBatteryVoltage(nominalVoltage, batteryPct, netPowerW);
        const bCurrent = Math.round((netPowerW / Math.max(12, bVoltage)) * 100) / 100;

        applySensorReading(
          {
            batteryVoltage: bVoltage,
            batteryCurrent: bCurrent,
            solarVoltage: sVoltage,
            solarCurrent: sCurrent,
          },
          'simulated',
        );
      } else {
        // Live Hardware HTTP Polling
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 2500);
          const res = await fetch(hardwareConfig.sensorEndpoint, { signal: controller.signal });
          clearTimeout(timer);
          if (!res.ok) {
            throw new Error(`Sensor endpoint returned HTTP ${res.status}`);
          }
          const data = (await res.json()) as Partial<SensorReading>;
          applySensorReading(data, 'live');
        } catch (err) {
          const msg =
            err instanceof Error
              ? `Live sensor unreachable (${err.message}). Check hardware bridge or switch to Simulated Mode.`
              : 'Live sensor reading missing or unreachable.';
          setSensorError(msg);
        }
      }
    }, 1500);

    return () => clearInterval(interval);
  }, [
    applySensorReading,
    batteryPct,
    hardwareConfig.sensorEndpoint,
    hardwareConfig.sensorMode,
    isSimRunning,
    nominalVoltage,
    sunlightPct,
    totalActiveLoadW,
  ]);

  // Monitor 1-Hour Warning & Automatic Power Management
  useEffect(() => {
    if (isOneHourWarning && !lastWarningActiveRef.current) {
      lastWarningActiveRef.current = true;
      triggerLowBatteryAlertActions(
        'Battery Monitor',
        formatDurationHours(systemBackupHours),
      );
    } else if (!isOneHourWarning && lastWarningActiveRef.current) {
      lastWarningActiveRef.current = false;
    }

    if (isOneHourWarning && autoPowerManagement && switchOffSuggestions.length > 0) {
      // Automatically switch OFF the highest-draw "Just Important" appliance (never Critical)
      const target = switchOffSuggestions[0].appliance;
      const isSimulatedControl = !hardwareConfig.relayHardwareConnected;

      setAppliances((prev) =>
        prev.map((a) => (a.id === target.id ? { ...a, isOn: false } : a)),
      );

      const newLoadW = Math.max(0, totalActiveLoadW - target.powerWatts);
      const newBackup = calculateSystemBackupTimeHours(storedEnergyWh, newLoadW, solarPowerW);
      const prevBackupLabel = formatDurationHours(systemBackupHours);
      const newBackupLabel = formatDurationHours(newBackup);

      const modeTag = isSimulatedControl ? '[SIMULATED]' : '[PHYSICAL RELAY]';
      const msg = `${modeTag} Automatically switched OFF "${target.name}" (${target.powerWatts} W, Just Important). Previous backup: ${prevBackupLabel} → Updated backup: ${newBackupLabel}.`;

      setAutoActionBanner(msg);
      pushEvent('auto-management', `Auto-Switched OFF ${target.name}`, msg, isSimulatedControl);
    }
  }, [
    autoPowerManagement,
    hardwareConfig.relayHardwareConnected,
    isOneHourWarning,
    pushEvent,
    solarPowerW,
    storedEnergyWh,
    switchOffSuggestions,
    systemBackupHours,
    totalActiveLoadW,
    triggerLowBatteryAlertActions,
  ]);

  // Manual Battery Energy Update (Req 8)
  const handleManualBatteryUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(manualWhInput);
    if (!Number.isFinite(val) || val < 0 || val > capacityWh) {
      setManualInputError(`Please enter a valid energy value between 0 Wh and ${capacityWh} Wh.`);
      return;
    }
    setManualInputError(null);
    lastTickRef.current = Date.now();
    setStoredEnergyWh(val);
    pushEvent(
      'manual-update',
      'Manual Battery Energy Updated',
      `Starting stored energy manually set to ${Math.round(val)} Wh (${calculateBatteryPercentage(val, capacityWh)}%).`,
      hardwareConfig.sensorMode === 'simulated',
    );
  };

  // Appliance CRUD & Toggle
  const handleAddAppliance = (app: Omit<Appliance, 'id'>) => {
    const created: Appliance = {
      ...app,
      id: `app-${Date.now()}`,
    };
    setAppliances((prev) => [...prev, created]);
    pushEvent(
      'appliance',
      `Added ${created.name}`,
      `${created.powerWatts} W (${created.priority}) added and switched ON.`,
      !hardwareConfig.relayHardwareConnected,
    );
  };

  const handleUpdateAppliance = (updated: Appliance) => {
    setAppliances((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    pushEvent(
      'appliance',
      `Updated ${updated.name}`,
      `Power: ${updated.powerWatts} W, Priority: ${updated.priority}.`,
      !hardwareConfig.relayHardwareConnected,
    );
  };

  const handleDeleteAppliance = (id: string) => {
    const target = appliances.find((a) => a.id === id);
    setAppliances((prev) => prev.filter((a) => a.id !== id));
    if (target) {
      pushEvent(
        'appliance',
        `Deleted ${target.name}`,
        `Removed from connected appliances.`,
        !hardwareConfig.relayHardwareConnected,
      );
    }
  };

  const handleToggleAppliance = (id: string) => {
    const target = appliances.find((a) => a.id === id);
    if (!target) return;
    const nextOn = !target.isOn;
    setAppliances((prev) => prev.map((a) => (a.id === id ? { ...a, isOn: nextOn } : a)));

    const controlLabel = hardwareConfig.relayHardwareConnected ? 'Physical Relay' : 'Simulated';
    pushEvent(
      'appliance',
      `${target.name} Switched ${nextOn ? 'ON' : 'OFF'}`,
      `[${controlLabel}] ${target.name} (${target.powerWatts} W) is now ${nextOn ? 'ON' : 'OFF'}. Backup time recalculated immediately.`,
      !hardwareConfig.relayHardwareConnected,
    );
  };

  // Improved Demo 1h Warning button:
  // Triggers full warning + sound + Arduino LED (60s) + recommendations + optional auto simulated switch
  // WITHOUT reducing the actual stored battery energy!
  const handleTriggerOneHourDemo = async () => {
    await unlockAudio();
    setDemoWarningActive(true);

    const prevBackupLabel = formatDurationHours(systemBackupHours);
    triggerLowBatteryAlertActions('Demo 1h Warning', '1h (Demo)');

    // If Auto Power Management is enabled, simulate switching OFF eligible Just Important appliances
    if (autoPowerManagement && switchOffSuggestions.length > 0) {
      const toTurnOff = switchOffSuggestions.map((s) => s.appliance);
      const idsToOff = new Set(toTurnOff.map((a) => a.id));
      const wattsSaved = toTurnOff.reduce((sum, a) => sum + a.powerWatts, 0);

      setAppliances((prev) =>
        prev.map((a) => (idsToOff.has(a.id) ? { ...a, isOn: false } : a)),
      );

      const newLoadW = Math.max(0, totalActiveLoadW - wattsSaved);
      const newBackup = calculateSystemBackupTimeHours(storedEnergyWh, newLoadW, solarPowerW);
      const newBackupLabel = formatDurationHours(newBackup);
      const namesList = toTurnOff.map((a) => `${a.name} (${a.powerWatts} W)`).join(', ');
      const modeTag = hardwareConfig.relayHardwareConnected ? '[PHYSICAL RELAY]' : '[SIMULATED]';

      const msg = `${modeTag} Demo auto-switched OFF: ${namesList}. Saved ${wattsSaved} W. Previous backup: ${prevBackupLabel} → Updated backup: ${newBackupLabel}. (Actual battery Wh unchanged.)`;
      setAutoActionBanner(msg);
      pushEvent('auto-management', 'Demo Auto-Switched OFF Appliances', msg, !hardwareConfig.relayHardwareConnected);
    } else if (!autoPowerManagement) {
      setAutoActionBanner(
        'Demo 1h Warning active: Auto Power Management is OFF, so waiting for your manual confirmation to switch OFF suggested "Just Important" appliances. (Actual battery Wh unchanged.)',
      );
    }
  };

  return (
    <div className="app-shell">
      {/* Top Pill Header */}
      <header className="top-header stagger-in stagger-1">
        <div className="brand">
          <div className="brand-icon">
            <Sun size={24} strokeWidth={2.4} />
          </div>
          <div>
            <h1 className="brand-title">
              SolarPulse AI
              <span className="badge badge-info" style={{ fontSize: '0.68rem' }}>
                <span className="badge-dot" />
                Smart Energy OS
              </span>
            </h1>
            <p className="brand-subtitle">
              Real-time battery telemetry, solar forecasting &amp; intelligent appliance protection
            </p>
          </div>
        </div>

        <div className="header-controls">
          <span
            className={`badge ${hardwareConfig.sensorMode === 'live' ? 'badge-live' : 'badge-sim'}`}
            title="Indicates whether telemetry comes from physical sensors or simulation"
          >
            <span className="pulse-dot" />
            {hardwareConfig.sensorMode === 'live' ? 'Live Sensor Readings' : 'Simulated Demo'}
          </span>

          <span
            className={`badge ${hardwareConfig.relayHardwareConnected ? 'badge-live' : 'badge-neutral'}`}
            title="Physical relay hardware status"
          >
            <span className="badge-dot" />
            {hardwareConfig.relayHardwareConnected ? 'Relay Connected' : 'Relay Simulated'}
          </span>

          <span
            className={`badge ${arduinoConnected ? 'badge-live' : 'badge-neutral'}`}
            title="Arduino Uno R3 USB connection status"
          >
            <Usb size={12} />
            {arduinoConnected
              ? ledActive
                ? `Arduino LED ON (${ledSecondsRemaining}s)`
                : 'Arduino Connected'
              : ledActive
                ? `LED Sim (${ledSecondsRemaining}s)`
                : 'Arduino Off'}
          </span>

          <button
            type="button"
            className={`btn btn-sm ${soundEnabled ? 'btn-glass' : 'btn-danger'}`}
            onClick={() => {
              void unlockAudio();
              setSoundEnabled((prev) => !prev);
            }}
            title="Toggle browser warning sound alert"
          >
            {soundEnabled ? <Volume2 size={14} color="#0DAA94" /> : <VolumeX size={14} />}
            {soundEnabled ? 'Sound ON' : 'Sound OFF'}
          </button>

          <button type="button" className="btn btn-sm btn-glass" onClick={handleTriggerOneHourDemo}>
            <AlertTriangle size={14} color="#F59E0B" />
            Demo 1h Warning
          </button>

          <button type="button" className="btn btn-sm btn-glass" onClick={() => setHardwareModalOpen(true)}>
            <Settings size={14} />
            Hardware &amp; Config
          </button>
        </div>
      </header>

      {/* Friendly Human Greeting & Summary */}
      <div className="human-summary stagger-in stagger-1">
        <span className="greeting-pill">
          {greetingText} {greetingEmoji}
        </span>
        <span>
          <strong>{humanBackupLine}</strong>
        </span>
      </div>

      {/* Sensor Error Banner */}
      {sensorError && (
        <div className="alert-banner alert-danger">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertOctagon size={20} color="#F0506E" />
            <div>
              <strong>Sensor Telemetry Error:</strong> {sensorError}
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-glass" onClick={() => setSensorError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* One-Hour Battery Warning Banner (Req 2, 3, 5 & 7) */}
      {warningBannerVisible && (
        <div className="alert-banner alert-danger">
          <div style={{ flex: 1, minWidth: 260 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '0.96rem', color: 'var(--rose-text)' }}>
                <AlertTriangle size={19} color="#F0506E" />
                {LOW_BATTERY_ALERT_MSG}
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span className={`badge ${ledActive ? 'badge-warn chip-pulsing' : 'badge-neutral'}`}>
                  <Lightbulb size={12} />
                  {ledActive ? `LED ON (${ledSecondsRemaining}s)` : 'LED OFF'}
                </span>
                {demoWarningActive && !isOneHourWarning && (
                  <button
                    type="button"
                    className="btn btn-sm btn-glass"
                    onClick={() => setDemoWarningActive(false)}
                  >
                    Dismiss Demo
                  </button>
                )}
              </div>
            </div>
            <div style={{ fontSize: '0.84rem', marginTop: 6, color: '#6e1529' }}>
              {autoPowerManagement
                ? 'Automatic Power Management is ENABLED — eligible "Just Important" appliances are switched OFF in simulation mode (Critical appliances remain protected).'
                : `Estimated backup: ${formatDurationHours(systemBackupHours)}. Automatic Power Management is OFF — switch OFF suggested "Just Important" appliances below:`}
            </div>
            {switchOffSuggestions.length > 0 && !autoPowerManagement && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                {switchOffSuggestions.map((s) => (
                  <button
                    key={s.appliance.id}
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => handleToggleAppliance(s.appliance.id)}
                  >
                    Switch OFF {s.appliance.name} ({s.appliance.powerWatts} W) →{' '}
                    {s.additionalHours !== null ? `+${formatDurationHours(s.additionalHours)}` : 'Sustained'}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Auto-Management Action Notification (Req 6) */}
      {autoActionBanner && (
        <div className="alert-banner alert-warn">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Cpu size={19} color="#FFB547" />
            <div style={{ fontSize: '0.86rem' }}>{autoActionBanner}</div>
          </div>
          <button type="button" className="btn btn-sm btn-glass" onClick={() => setAutoActionBanner(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Summary Grid */}
      <section className="kpi-grid">
        {/* Battery Energy (Amber) */}
        <div className="card card-hover kpi-card stagger-in stagger-1">
          <div className="kpi-accent-bar kpi-accent-amber" />
          <div className="kpi-top-row">
            <div>
              <span className="kpi-label">Available Battery Energy</span>
              <div className="kpi-value font-mono">
                <AnimatedNumber value={Math.round(storedEnergyWh)} decimals={0} />
                <span className="kpi-unit" style={{ color: 'var(--amber)' }}>Wh</span>
              </div>
            </div>

            {/* Circular Ring Gauge */}
            <div className="ring-gauge" aria-label={`Battery charge ${batteryPct.toFixed(1)} percent`}>
              <svg width="60" height="60" viewBox="0 0 58 58">
                <circle
                  cx="29"
                  cy="29"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(20,33,61,0.1)"
                  strokeWidth="5.5"
                />
                <circle
                  cx="29"
                  cy="29"
                  r={ringRadius}
                  fill="none"
                  stroke={batteryPct <= 20 ? '#F0506E' : '#F59E0B'}
                  strokeWidth="5.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringDashOffset}
                  style={{ transition: 'stroke-dashoffset 380ms ease, stroke 300ms ease' }}
                />
              </svg>
              <div className="ring-gauge-label">{Math.round(batteryPct)}%</div>
            </div>
          </div>

          <div className="kpi-sub font-mono">
            <span>{sensorReading.batteryVoltage.toFixed(2)} V</span>
            <span>•</span>
            <span>
              {sensorReading.batteryCurrent >= 0 ? '+' : ''}
              {sensorReading.batteryCurrent.toFixed(2)} A
            </span>
            <span
              className={`badge ${
                chargeStatus === 'Charging'
                  ? 'badge-live'
                  : chargeStatus === 'Discharging'
                    ? 'badge-danger chip-pulsing'
                    : 'badge-info'
              }`}
              style={{ padding: '3px 9px', fontSize: '0.68rem' }}
            >
              <span className="badge-dot" />
              {chargeStatus}
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${batteryPct}%`,
                background:
                  batteryPct <= 20
                    ? 'linear-gradient(90deg, #FF6B81, #FF8C64)'
                    : 'linear-gradient(90deg, #FFB547, #FF8232)',
              }}
            />
          </div>
        </div>

        {/* Solar Generation (Blue) */}
        <div className="card card-hover kpi-card stagger-in stagger-2">
          <div className="kpi-accent-bar kpi-accent-blue" />
          <div className="kpi-top-row">
            <div>
              <span className="kpi-label">Solar Power Generation</span>
              <div className="kpi-value font-mono" style={{ color: solarPowerW > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                <AnimatedNumber value={Math.round(solarPowerW)} decimals={0} />
                <span className="kpi-unit" style={{ color: 'var(--blue)' }}>W</span>
              </div>
            </div>
            <div className="kpi-icon-bubble kpi-icon-blue">
              <Sun size={20} />
            </div>
          </div>
          <div className="kpi-sub font-mono">
            <span>{sensorReading.solarVoltage.toFixed(1)} V</span>
            <span>•</span>
            <span>{sensorReading.solarCurrent.toFixed(2)} A</span>
            <span>•</span>
            <span style={{ color: 'var(--blue)' }}>+{totalSolarGeneratedWh.toFixed(1)} Wh</span>
          </div>
          <div className="kpi-foot">
            {solarPowerW === 0 ? 'No sunlight detected — 0 W added' : 'Actively harvesting solar energy'}
          </div>
        </div>

        {/* Active Appliance Load (Teal) */}
        <div className="card card-hover kpi-card stagger-in stagger-3">
          <div className="kpi-accent-bar kpi-accent-teal" />
          <div className="kpi-top-row">
            <div>
              <span className="kpi-label">Total Active Load</span>
              <div className="kpi-value font-mono">
                <AnimatedNumber value={Math.round(totalActiveLoadW)} decimals={0} />
                <span className="kpi-unit" style={{ color: 'var(--teal)' }}>W</span>
              </div>
            </div>
            <div className="kpi-icon-bubble kpi-icon-teal">
              <Zap size={20} />
            </div>
          </div>
          <div className="kpi-sub font-mono">
            <span>{appliances.filter((a) => a.isOn).length} ON</span>
            <span>•</span>
            <span>{appliances.filter((a) => !a.isOn).length} OFF</span>
            <span>•</span>
            <span>-{totalConsumedWh.toFixed(1)} Wh</span>
          </div>
          <div className="kpi-foot">
            Net flow:{' '}
            <strong
              className="font-mono"
              style={{ color: solarPowerW - totalActiveLoadW >= 0 ? 'var(--teal)' : 'var(--rose)' }}
            >
              {solarPowerW - totalActiveLoadW >= 0 ? '+' : ''}
              {Math.round(solarPowerW - totalActiveLoadW)} W
            </strong>
          </div>
        </div>

        {/* Total System Backup Time (Rose) */}
        <div className="card card-hover kpi-card stagger-in stagger-4">
          <div className="kpi-accent-bar kpi-accent-rose" />
          <div className="kpi-top-row">
            <div>
              <span className="kpi-label">Total System Backup Time</span>
              <div
                className="kpi-value font-mono"
                style={{
                  color: isOneHourWarning ? 'var(--rose)' : systemBackupHours === null ? 'var(--teal)' : 'var(--text-primary)',
                  fontSize: systemBackupHours === null ? '1.35rem' : '2rem',
                }}
              >
                {formatDurationHours(systemBackupHours)}
              </div>
            </div>
            <div className="kpi-icon-bubble kpi-icon-rose">
              <Clock size={20} />
            </div>
          </div>
          <div className="kpi-sub">
            <span>All active appliances + solar factored</span>
          </div>
          <div className="kpi-foot">
            Distinct from per-appliance solo runtime
          </div>
        </div>
      </section>

      {/* Large Pill Controls Bar */}
      <section className="controls-pill-bar stagger-in stagger-4">
        {/* Manual Battery Energy Update inside pill */}
        <form onSubmit={handleManualBatteryUpdate} className="control-group">
          <div className="manual-input-pill">
            <input
              type="number"
              step="1"
              value={manualWhInput}
              onChange={(e) => setManualWhInput(e.target.value)}
              placeholder={`0 – ${capacityWh} Wh`}
              aria-label="Manual battery energy in Wh"
            />
            <span className="font-mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginRight: 4 }}>
              Wh
            </span>
            <button type="submit" className="btn btn-primary btn-sm">
              Update Battery
            </button>
          </div>
          {manualInputError && (
            <span style={{ fontSize: '0.74rem', color: 'var(--rose)', paddingLeft: 14 }}>{manualInputError}</span>
          )}
        </form>

        {/* Auto Power Management Toggle Pill */}
        <div className={`auto-mgmt-pill ${autoPowerManagement ? 'active' : ''}`}>
          <label className="switch">
            <div
              className={`switch-track ${autoPowerManagement ? 'active' : ''}`}
              onClick={() => {
                const next = !autoPowerManagement;
                setAutoPowerManagement(next);
                pushEvent(
                  'auto-management',
                  `Automatic Power Management ${next ? 'Enabled' : 'Disabled'}`,
                  next
                    ? 'System will auto-switch OFF Just Important appliances at ≤1h backup (Critical appliances remain protected).'
                    : 'System will only show suggestions and wait for user confirmation.',
                  !hardwareConfig.relayHardwareConnected,
                );
              }}
            >
              <div className="switch-thumb" />
            </div>
            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Auto Power Management
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                {autoPowerManagement
                  ? `ON (${hardwareConfig.relayHardwareConnected ? 'Physical Relay' : 'Simulated'})`
                  : 'Off — suggestions only'}
              </div>
            </div>
          </label>
        </div>

        {/* Sunlight Slider Pill Group */}
        {hardwareConfig.sensorMode === 'simulated' && (
          <div className="slider-group">
            <div className="slider-top">
              <span
                className="field-label"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 500, color: 'var(--text-primary)' }}
              >
                {sunlightPct === 0 ? (
                  <Moon size={14} color="#7c5ce0" />
                ) : (
                  <Sun size={14} color="#F59E0B" />
                )}
                Sunlight Level: <span className="font-mono">{sunlightPct}%</span>{' '}
                {sunlightPct === 0 ? '(Night)' : '(Day)'}
              </span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <select
                  className="select font-mono"
                  style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                  value={simSpeed}
                  onChange={(e) => setSimSpeed(Number(e.target.value))}
                  aria-label="Simulation speed"
                >
                  <option value={1}>1x</option>
                  <option value={10}>10x</option>
                  <option value={60}>60x</option>
                </select>
                <button
                  type="button"
                  className={`btn btn-sm ${isSimRunning ? 'btn-glass' : 'btn-teal'}`}
                  onClick={() => setIsSimRunning((r) => !r)}
                >
                  {isSimRunning ? <Pause size={13} /> : <Play size={13} />}
                  {isSimRunning ? 'Pause' : 'Play'}
                </button>
              </div>
            </div>
            <input
              type="range"
              className="solar-slider"
              min="0"
              max="100"
              value={sunlightPct}
              onChange={(e) => setSunlightPct(Number(e.target.value))}
              aria-label="Sunlight level percentage"
            />
          </div>
        )}
      </section>

      {/* Main Content Grid */}
      <div className="main-grid">
        <TelemetryCharts history={history} capacityWh={capacityWh} />
        <SmartRecommendations
          appliances={appliances}
          suggestions={switchOffSuggestions}
          solarPowerW={solarPowerW}
          totalActiveLoadW={totalActiveLoadW}
          chargeStatus={chargeStatus}
          systemBackupHours={systemBackupHours}
          relayHardwareConnected={hardwareConfig.relayHardwareConnected}
          onSwitchOff={handleToggleAppliance}
        />
      </div>

      {/* Bottom Grid */}
      <div className="bottom-grid">
        <ApplianceManager
          appliances={appliances}
          storedEnergyWh={storedEnergyWh}
          systemVoltage={sensorReading.batteryVoltage}
          relayHardwareConnected={hardwareConfig.relayHardwareConnected}
          onAdd={handleAddAppliance}
          onUpdate={handleUpdateAppliance}
          onDelete={handleDeleteAppliance}
          onToggle={handleToggleAppliance}
        />
        <EventLog events={events} onClear={() => setEvents([])} />
      </div>

      <HardwareModal
        isOpen={hardwareModalOpen}
        onClose={() => setHardwareModalOpen(false)}
        hardwareConfig={hardwareConfig}
        onUpdateHardwareConfig={(next) => {
          setHardwareConfig(next);
          pushEvent(
            'hardware',
            'Hardware Configuration Updated',
            `Sensor mode: ${next.sensorMode}, Relay hardware: ${next.relayHardwareConnected ? 'Connected' : 'Simulated Only'}.`,
            next.sensorMode === 'simulated',
          );
        }}
        capacityWh={capacityWh}
        nominalVoltage={nominalVoltage}
        onUpdateSystemSpecs={(cap, volt) => {
          setCapacityWh(cap);
          setNominalVoltage(volt);
          setStoredEnergyWh((prev) => clampEnergyWh(prev, cap));
          pushEvent(
            'hardware',
            'Battery Specs Updated',
            `Capacity set to ${cap} Wh at ${volt} V nominal.`,
            hardwareConfig.sensorMode === 'simulated',
          );
        }}
        onInjectSensorPayload={(payload) => applySensorReading(payload, hardwareConfig.sensorMode)}
        arduinoConnected={arduinoConnected}
        arduinoConnecting={arduinoConnecting}
        arduinoError={arduinoError}
        arduinoSerialSupported={arduinoSerialSupported}
        ledActive={ledActive}
        ledSecondsRemaining={ledSecondsRemaining}
        onConnectArduino={handleConnectArduino}
        onDisconnectArduino={handleDisconnectArduino}
        onTestLedOff={handleForceLedOff}
        soundEnabled={soundEnabled}
        onToggleSound={() => {
          void unlockAudio();
          setSoundEnabled((prev) => !prev);
        }}
        onTestSound={handleTestSound}
      />
    </div>
  );
}

export default App;
