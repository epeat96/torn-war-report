interface TornAttack {
  id: number;
  code?: string;
  started?: number;
  ended?: number;
  attacker?: {
    id?: number;
    name?: string;
    level?: number;
    faction?: { id?: number; name?: string };
  };
  defender?: {
    id?: number;
    name?: string;
    level?: number;
    faction?: { id?: number; name?: string };
  };
  result?: string;
  respect_gain?: number;
  respect_loss?: number;
  chain?: number;
  is_interrupted?: boolean;
  is_stealthed?: boolean;
  is_raid?: boolean;
  is_ranked_war?: boolean;
  modifiers?: {
    fair_fight?: number;
    war?: number;
    retaliation?: number;
    group?: number;
    overseas?: number;
    chain?: number;
    warlord?: number;
  };
  finishing_hit_effects?: unknown[];
}

export function flattenAttackToDrizzle(a: TornAttack) {
  const attacker = a.attacker ?? {};
  const attFac = attacker.faction ?? {};
  const defender = a.defender ?? {};
  const defFac = defender.faction ?? {};
  const mods = a.modifiers ?? {};

  return {
    id: a.id,
    code: a.code ?? null,
    started: a.started ?? null,
    ended: a.ended ?? null,
    attacker_id: attacker.id ?? null,
    attacker_name: attacker.name ?? null,
    attacker_level: attacker.level ?? null,
    attacker_faction_id: attFac.id ?? null,
    attacker_faction_name: attFac.name ?? null,
    defender_id: defender.id ?? null,
    defender_name: defender.name ?? null,
    defender_level: defender.level ?? null,
    defender_faction_id: defFac.id ?? null,
    defender_faction_name: defFac.name ?? null,
    result: a.result ?? null,
    respect_gain: a.respect_gain ?? null,
    respect_loss: a.respect_loss ?? null,
    chain: a.chain ?? null,
    is_interrupted: a.is_interrupted ?? false,
    is_stealthed: a.is_stealthed ?? false,
    is_raid: a.is_raid ?? false,
    is_ranked_war: a.is_ranked_war ?? false,
    mod_fair_fight: mods.fair_fight ?? null,
    mod_war: mods.war ?? null,
    mod_retaliation: mods.retaliation ?? null,
    mod_group: mods.group ?? null,
    mod_overseas: mods.overseas ?? null,
    mod_chain: mods.chain ?? null,
    mod_warlord: mods.warlord ?? null,
    finishing_hit_effects: a.finishing_hit_effects ?? [],
  };
}


interface TornRevive {
  id: number;
  timestamp?: number;
  reviver?: {
    id?: number;
    name?: string;
    skill?: number;
    faction_id?: number | null;
    faction?: { id?: number; name?: string };
  };
  target?: {
    id?: number;
    name?: string;
    hospital_reason?: string;
    early_discharge?: boolean;
    last_action?: number;
    online_status?: string;
    faction_id?: number | null;
    faction?: { id?: number; name?: string };
  };
  success_chance?: number;
  result?: string;
}

export function flattenReviveToDrizzle(r: TornRevive) {
  const reviver = r.reviver ?? {};
  const revFac = reviver.faction ?? {};
  const target = r.target ?? {};
  const tgtFac = target.faction ?? {};

  return {
    id: r.id,
    timestamp: r.timestamp ?? null,
    reviver_id: reviver.id ?? null,
    reviver_name: reviver.name ?? null,
    reviver_faction_id: revFac.id ?? reviver.faction_id ?? null,
    reviver_faction_name: revFac.name ?? null,
    reviver_skill: reviver.skill ?? null,
    target_id: target.id ?? null,
    target_name: target.name ?? null,
    target_faction_id: tgtFac.id ?? target.faction_id ?? null,
    target_faction_name: tgtFac.name ?? null,
    target_hospital_reason: target.hospital_reason ?? null,
    target_early_discharge: target.early_discharge ?? false,
    target_last_action: target.last_action ?? null,
    target_online_status: target.online_status ?? null,
    success_chance: r.success_chance ?? null,
    result: r.result ?? null,
  };
}
