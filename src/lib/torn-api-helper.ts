import { TornApiError } from './torn-client';

export const TORN_API_KEY_PREFERENCES_BASE =
  'https://www.torn.com/preferences.php#tab=api?step=addNewKey';

export const DEFAULT_TORN_API_KEY_TITLE = 'Torn War Report';

/**
 * Minimal Torn API selections required across War Report (`/`) and Armory (`/armory`) routes.
 */
export const TORN_MINIMAL_API_SELECTIONS = {
  user: ['basic', 'faction'] as const,
  faction: [
    'basic',
    'attacks',
    'revives',
    'rankedwarreport',
    'chains',
    'chainreport',
    'members',
    'balance',
    'armor',
    'boosters',
    'caches',
    'cesium',
    'drugs',
    'medical',
    'temporary',
    'weapons',
    'armorynews',
  ] as const,
  torn: ['stats', 'items'] as const,
  market: ['itemmarket'] as const,
} as const;

export interface BuildScopedKeyUrlOptions {
  title?: string;
}

/**
 * Builds Torn's pre-filled custom API key creation URL requesting only the minimal
 * selections needed by Torn War Report and Armory.
 */
export function buildTornScopedApiKeyUrl(options: BuildScopedKeyUrlOptions = {}): string {
  const title = (options.title ?? DEFAULT_TORN_API_KEY_TITLE).trim() || DEFAULT_TORN_API_KEY_TITLE;
  const params = [
    `title=${encodeURIComponent(title)}`,
    `user=${TORN_MINIMAL_API_SELECTIONS.user.join(',')}`,
    `faction=${TORN_MINIMAL_API_SELECTIONS.faction.join(',')}`,
    `torn=${TORN_MINIMAL_API_SELECTIONS.torn.join(',')}`,
    `market=${TORN_MINIMAL_API_SELECTIONS.market.join(',')}`,
  ];
  return `${TORN_API_KEY_PREFERENCES_BASE}&${params.join('&')}`;
}

export const TORN_SCOPED_API_KEY_URL = buildTornScopedApiKeyUrl();

export interface TornPermissionErrorGuidance {
  isMissingPermission: boolean;
  code?: number;
  title: string;
  message: string;
  createKeyUrl: string;
  ctaLabel: string;
}

interface ErrorLike {
  code?: unknown;
  kind?: unknown;
  message?: unknown;
}

function asErrorLike(value: unknown): ErrorLike | null {
  if (value !== null && typeof value === 'object') {
    return value as ErrorLike;
  }
  return null;
}

/**
 * Classifies whether an error represents a Torn missing faction/key permission error
 * (`code === 7` / `kind === 'no_faction_access'`).
 */
export function isMissingPermissionError(error: unknown): boolean {
  if (error instanceof TornApiError) {
    return error.code === 7 || error.kind === 'no_faction_access';
  }
  const obj = asErrorLike(error);
  if (!obj) return false;
  return obj.code === 7 || obj.kind === 'no_faction_access';
}

/**
 * Returns actionable inline guidance and a pre-filled Torn scoped key creation URL
 * when a missing-permission error occurs, allowing the UI to prompt for a properly
 * scoped key without clearing already-loaded war summary state.
 */
export function getPermissionErrorGuidance(
  error: unknown,
  options: BuildScopedKeyUrlOptions = {},
): TornPermissionErrorGuidance | null {
  if (!isMissingPermissionError(error)) {
    return null;
  }

  const obj = asErrorLike(error);
  const code = typeof obj?.code === 'number' ? obj.code : undefined;
  const rawMessage = typeof obj?.message === 'string' && obj.message.trim()
    ? obj.message.trim()
    : 'Your current Torn API key is missing required faction permissions (error 7).';

  return {
    isMissingPermission: true,
    ...(code !== undefined ? { code } : {}),
    title: 'Missing faction API permissions',
    message: `${rawMessage} Create a properly scoped key on Torn (requires Faction API access from a leader or co-leader).`,
    createKeyUrl: buildTornScopedApiKeyUrl(options),
    ctaLabel: 'Create scoped API key on Torn',
  };
}
