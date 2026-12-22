import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_ARMORY_LEDGER_CONFIG,
  clearArmoryLedgerConfig,
  loadArmoryLedgerConfig,
  saveArmoryLedgerConfig,
  subscribeArmoryLedgerConfig,
  type ArmoryLedgerConfig,
} from './armory-ledger-config';

export interface UseArmoryLedgerConfigResult {
  config: ArmoryLedgerConfig;
  armoryTrackingEnabled: boolean;
  xanaxLookbackHours: number;
  setArmoryTrackingEnabled: (enabled: boolean) => ArmoryLedgerConfig;
  setXanaxLookbackHours: (hours: number) => ArmoryLedgerConfig;
  resetArmoryConfig: () => ArmoryLedgerConfig;
}

/**
 * Shared client-side armory ledger preference hook synchronized across routes (`/` and `/armory`)
 * and tabs via `subscribeArmoryLedgerConfig`.
 *
 * Uses `DEFAULT_ARMORY_LEDGER_CONFIG` during SSR and initial render so client hydration stays
 * deterministic, then hydrates from browser storage inside `useEffect`.
 */
export function useArmoryLedgerConfig(): UseArmoryLedgerConfigResult {
  const [config, setConfig] = useState<ArmoryLedgerConfig>(() => ({
    ...DEFAULT_ARMORY_LEDGER_CONFIG,
  }));

  useEffect(() => {
    setConfig(loadArmoryLedgerConfig());
    return subscribeArmoryLedgerConfig((next) => {
      setConfig(next);
    });
  }, []);

  const setArmoryTrackingEnabled = useCallback((enabled: boolean) => {
    const next = saveArmoryLedgerConfig({ armoryTrackingEnabled: enabled });
    setConfig(next);
    return next;
  }, []);

  const setXanaxLookbackHours = useCallback((hours: number) => {
    const next = saveArmoryLedgerConfig({ xanaxLookbackHours: hours });
    setConfig(next);
    return next;
  }, []);

  const resetArmoryConfig = useCallback(() => {
    const next = clearArmoryLedgerConfig();
    setConfig(next);
    return next;
  }, []);

  return {
    config,
    armoryTrackingEnabled: config.armoryTrackingEnabled,
    xanaxLookbackHours: config.xanaxLookbackHours,
    setArmoryTrackingEnabled,
    setXanaxLookbackHours,
    resetArmoryConfig,
  };
}
