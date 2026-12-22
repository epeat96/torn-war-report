export type ArmoryLedgerAction =
  | 'used'
  | 'retrieved'
  | 'given'
  | 'deposited'
  | 'loaned'
  | 'returned'
  | 'other';

export interface RawTornNewsEntry {
  id: string;
  timestamp: number;
  text: string;
}

export interface ArmorySecondaryMovement {
  action: Exclude<ArmoryLedgerAction, 'other'>;
  itemName: string;
  itemKey: string;
  quantity: number;
}

export interface ArmoryLedgerEvent {
  id: string;
  timestamp: number;
  action: ArmoryLedgerAction;
  actorId: number | null;
  actorName: string;
  targetId: number | null;
  targetName: string | null;
  attributedMemberId: number | null;
  attributedMemberName: string;
  itemName: string | null;
  itemKey: string | null;
  quantity: number;
  secondaryMovements?: ArmorySecondaryMovement[];
  rawText: string;
}

interface ExtractedProfileLink {
  id: number;
  name: string;
  matchStart: number;
  matchEnd: number;
}

interface ParsedActionClause {
  action: Exclude<ArmoryLedgerAction, 'other'>;
  quantity: number;
  itemName: string | null;
  targetSegment: string | null;
  secondaryMovements?: ArmorySecondaryMovement[];
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  apos: "'",
  quot: '"',
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: ' ',
};

const HTML_ENTITY_RE = /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi;
const ANCHOR_TAG_RE = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
const HREF_ATTR_RE = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
const PROFILE_XID_RE = /(?:^|[?&])XID\s*=\s*(\d+)(?=$|[&#\s])/i;

const QTY_TOKEN = '(\\d{1,3}(?:,\\d{3})+|\\d+)';
const ONE_OF_FACTION_RE = /^one\s+of\s+the\s+faction['’]s\s+(.+)$/i;
const QTY_OF_FACTION_RE = new RegExp(`^${QTY_TOKEN}\\s*x?\\s+of\\s+the\\s+faction['’]s\\s+(.+)$`, 'i');
const QTY_X_ITEM_RE = new RegExp(`^${QTY_TOKEN}\\s*x\\s+(.+)$`, 'i');
const QTY_SPACE_ITEM_RE = new RegExp(`^${QTY_TOKEN}\\s+(.+)$`, 'i');
const ARTICLE_ITEM_RE = /^(?:a|an)\s+(.+)$/i;

const USED_ONE_RE = /^used\s+one\s+of\s+the\s+faction['’]s\s+(.+?)\.?$/i;
const USED_QTY_FACTION_RE = new RegExp(`^used\\s+${QTY_TOKEN}\\s*x?\\s+of\\s+the\\s+faction['’]s\\s+(.+?)\\.?$`, 'i');
const USED_QTY_X_RE = new RegExp(
  `^used\\s+${QTY_TOKEN}\\s*x\\s+(.+?)(?:\\s+from\\s+the\\s+faction(?:['’]s)?\\s+armory)?\\.?$`,
  'i',
);
const USED_ARTICLE_ARMORY_RE = /^used\s+(?:a|an)\s+(.+?)\s+from\s+the\s+faction(?:['’]s)?\s+armory\.?$/i;

const RETRIEVED_ARMORY_RE = /^retrieved\s+(.+?)\s+from\s+the\s+faction(?:['’]s)?\s+armory\.?$/i;
const RETRIEVED_SHORT_RE = new RegExp(
  `^retrieved\\s+((?:(?:${QTY_TOKEN})\\s*x?|a|an|one)\\s+.+?)\\.?$`,
  'i',
);

const GAVE_OC_CUT_RE =
  /^gave\s+(.+?)\s+(nothing|\$[\d,]+|.+?)\s+as\s+their\s+[\d.]+%\s+cut\s+for\s+their\s+role\s+as\s+.+?\s+in\s+the\s+faction['’]s\s+.+?(?:\s+\[view\])?\.?$/i;
const GAVE_ARMORY_BEFORE_TO_RE = /^gave\s+(.+?)\s+from\s+the\s+faction(?:['’]s)?\s+armory\s+to\s+(.+?)\.?$/i;
const GAVE_ARMORY_AFTER_TO_RE = /^gave\s+(.+?)\s+to\s+(.+?)\s+from\s+the\s+faction(?:['’]s)?\s+armory\.?$/i;
const GAVE_SIMPLE_RE = /^gave\s+(.+?)\s+to\s+(.+?)\.?$/i;

const FILLED_BLOOD_BAG_RE =
  /^filled\s+one\s+of\s+the\s+faction['’]s\s+(.+?)\s+to\s+create\s+(?:a|an)\s+(.+?)\.?$/i;
const OPENED_SUPPLY_BOX_RE =
  /^opened\s+(?:a|an|one\s+of\s+the\s+faction['’]s)\s+(.+?)\s+and\s+gained\s+(.+?)\s+which\s+(?:has|have|was|were)\s+been\s+placed\s+in\s+the\s+(?:faction(?:['’]s)?\s+)?armory\.?$/i;
const OC_ARMORY_REWARD_RE =
  /^.+?\s+successfully\s+completed\s+.+?\s+receiving\s+(.+?)\s+which\s+(?:has|have)\s+been\s+deposited\s+into\s+the\s+faction(?:['’]s)?\s+armory(?:\s*\([^)]*\))?(?:\s*\[view\])?\.?$/i;
const RANKED_WAR_REWARD_RE =
  /^.+?\s+(?:remained\s+at|ranked\s+up\s+from|ranked\s+down\s+from|won|lost)\b.*?\breceived\s+(.+?)(?:\s*\[view\])?\.?$/i;
const NON_ITEM_REWARD_RE =
  /^(?:\$[\d,]+|[\d,.]+\s+(?:bonus\s+)?respect|[\d,]+\s+points?|nothing)$/i;

const DEPOSITED_ARMORY_RE = /^(?:deposited|added)\s+(.+?)\s+(?:into|to)\s+the\s+faction(?:['’]s)?\s+armory\.?$/i;
const DEPOSITED_SHORT_RE = new RegExp(
  `^deposited\\s+((?:(?:${QTY_TOKEN})\\s*x?|a|an|one)\\s+.+?)\\.?$`,
  'i',
);

const LOANED_ARMORY_BEFORE_TO_RE = /^loaned\s+(.+?)\s+from\s+the\s+faction(?:['’]s)?\s+armory\s+to\s+(.+?)\.?$/i;
const LOANED_ARMORY_AFTER_TO_RE = /^loaned\s+(.+?)\s+to\s+(.+?)\s+from\s+the\s+faction(?:['’]s)?\s+armory\.?$/i;
const LOANED_ARMORY_ONLY_RE = /^loaned\s+(.+?)\s+from\s+the\s+faction(?:['’]s)?\s+armory\.?$/i;
const LOANED_TO_ONLY_RE = /^loaned\s+(.+?)\s+to\s+(.+?)\.?$/i;
const LOANED_SHORT_RE = new RegExp(
  `^loaned\\s+((?:(?:${QTY_TOKEN})\\s*x?|a|an|one)\\s+.+?)\\.?$`,
  'i',
);

const RETURNED_ARMORY_RE = /^returned\s+(.+?)\s+to\s+the\s+faction(?:['’]s)?\s+armory\.?$/i;
const RETURNED_SHORT_RE = new RegExp(
  `^returned\\s+((?:(?:${QTY_TOKEN})\\s*x?|a|an|one)\\s+.+?)\\.?$`,
  'i',
);

const SELF_PRONOUN_RE = /^(?:themselves|himself|herself)$/i;

const ACTION_VERB_BOUNDARY_RE =
  /\s+(?=(?:used|retrieved|gave|deposited|added|loaned|returned|filled|opened)\b)/gi;
const LEADING_BRACKET_ACTOR_SPACED_RE = /^(.+?)\s+\[(\d+)\](?!\s*\[\d+\])(?:\s|$)/;
const LEADING_BRACKET_ACTOR_TIGHT_RE = /^([^\s\[\]]+)\[(\d+)\](?!\s*\[\d+\])(?:\s|$)/;
const TRAILING_BRACKET_ID_SPACED_RE = /^(.+?)\s+\[(\d+)\]$/;
const TRAILING_BRACKET_ID_TIGHT_RE = /^(.+?)\[(\d+)\]$/;

function decodeHtmlEntities(text: string): string {
  return text.replace(
    HTML_ENTITY_RE,
    (match, dec: string | undefined, hex: string | undefined, named: string | undefined) => {
      if (dec !== undefined) {
        const code = Number.parseInt(dec, 10);
        if (code === 160) return ' ';
        if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return match;
      }
      if (hex !== undefined) {
        const code = Number.parseInt(hex, 16);
        if (code === 160) return ' ';
        if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return match;
      }
      if (named !== undefined) {
        const replacement = NAMED_HTML_ENTITIES[named.toLowerCase()];
        if (replacement !== undefined) return replacement;
      }
      return match;
    },
  );
}

export function normalizeArmoryItemKey(itemName: string): string {
  return itemName.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function stripTornNewsHtml(html: string): string {
  if (!html) return '';
  const withoutTags = html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '');
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, ' ').trim();
}

function stripTrailingOwnBracketId(name: string, id: number): string {
  const suffix = `[${id}]`;
  if (name.endsWith(suffix)) {
    const trimmed = name.slice(0, -suffix.length).trim();
    if (trimmed.length > 0) return trimmed;
  }
  return name;
}

function extractProfileLinks(html: string): ExtractedProfileLink[] {
  const links: ExtractedProfileLink[] = [];
  ANCHOR_TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ANCHOR_TAG_RE.exec(html)) !== null) {
    const attrs = match[1] ?? '';
    const innerHtml = match[2] ?? '';
    const hrefMatch = HREF_ATTR_RE.exec(attrs);
    if (!hrefMatch) continue;
    const rawHref = hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '';
    const decodedHref = decodeHtmlEntities(rawHref);
    const xidMatch = PROFILE_XID_RE.exec(decodedHref);
    if (!xidMatch) continue;
    const id = Number.parseInt(xidMatch[1], 10);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const rawName = stripTornNewsHtml(innerHtml);
    const name = stripTrailingOwnBracketId(rawName, id);
    links.push({
      id,
      name,
      matchStart: match.index,
      matchEnd: match.index + match[0].length,
    });
  }
  return links;
}

function parseCommaQuantity(raw: string): number | null {
  const normalized = raw.replace(/,/g, '').trim();
  if (!/^\d+$/.test(normalized)) return null;
  const value = Number.parseInt(normalized, 10);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function cleanItemName(raw: string): string | null {
  let cleaned = raw.replace(/\s+/g, ' ').trim();
  cleaned = cleaned.replace(/\.+$/, '').trim();
  cleaned = cleaned.replace(/\s+items?$/i, '').trim();
  cleaned = cleaned.replace(/\.+$/, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

function parseQuantityAndItem(segment: string): { quantity: number; itemName: string | null } {
  const trimmed = segment.replace(/\s+/g, ' ').trim();

  let match = ONE_OF_FACTION_RE.exec(trimmed);
  if (match) {
    return { quantity: 1, itemName: cleanItemName(match[1]) };
  }

  match = QTY_OF_FACTION_RE.exec(trimmed);
  if (match) {
    const quantity = parseCommaQuantity(match[1]);
    if (quantity !== null) {
      return { quantity, itemName: cleanItemName(match[2]) };
    }
  }

  match = QTY_X_ITEM_RE.exec(trimmed);
  if (match) {
    const quantity = parseCommaQuantity(match[1]);
    if (quantity !== null) {
      return { quantity, itemName: cleanItemName(match[2]) };
    }
  }

  match = QTY_SPACE_ITEM_RE.exec(trimmed);
  if (match) {
    const quantity = parseCommaQuantity(match[1]);
    if (quantity !== null) {
      return { quantity, itemName: cleanItemName(match[2]) };
    }
  }

  match = ARTICLE_ITEM_RE.exec(trimmed);
  if (match) {
    return { quantity: 1, itemName: cleanItemName(match[1]) };
  }

  return { quantity: 1, itemName: cleanItemName(trimmed) };
}

function parseMemberSegment(segment: string): { id: number | null; name: string } {
  const trimmed = segment.replace(/\s+/g, ' ').trim();
  if (!trimmed) return { id: null, name: '' };

  const spacedMatch = TRAILING_BRACKET_ID_SPACED_RE.exec(trimmed);
  if (spacedMatch) {
    const id = Number.parseInt(spacedMatch[2], 10);
    const name = spacedMatch[1].trim();
    if (Number.isSafeInteger(id) && id > 0 && name.length > 0) {
      return { id, name };
    }
  }

  const tightMatch = TRAILING_BRACKET_ID_TIGHT_RE.exec(trimmed);
  if (tightMatch) {
    const id = Number.parseInt(tightMatch[2], 10);
    const name = tightMatch[1].trim();
    if (Number.isSafeInteger(id) && id > 0 && name.length > 0) {
      return { id, name };
    }
  }

  return { id: null, name: trimmed };
}

function extractLeadingBracketActor(rawText: string): { id: number | null; name: string } {
  const spacedMatch = LEADING_BRACKET_ACTOR_SPACED_RE.exec(rawText);
  if (spacedMatch) {
    const id = Number.parseInt(spacedMatch[2], 10);
    const name = spacedMatch[1].trim();
    if (Number.isSafeInteger(id) && id > 0 && name.length > 0) {
      return { id, name };
    }
  }

  const tightMatch = LEADING_BRACKET_ACTOR_TIGHT_RE.exec(rawText);
  if (tightMatch) {
    const id = Number.parseInt(tightMatch[2], 10);
    const name = tightMatch[1].trim();
    if (Number.isSafeInteger(id) && id > 0 && name.length > 0) {
      return { id, name };
    }
  }

  return { id: null, name: '' };
}

function parseActionClause(clause: string): ParsedActionClause | null {
  const trimmed = clause.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;

  // 'used'
  let match = USED_ONE_RE.exec(trimmed);
  if (match) {
    const itemName = cleanItemName(match[1]);
    if (itemName) return { action: 'used', quantity: 1, itemName, targetSegment: null };
  }
  match = USED_QTY_FACTION_RE.exec(trimmed);
  if (match) {
    const quantity = parseCommaQuantity(match[1]);
    const itemName = cleanItemName(match[2]);
    if (quantity !== null && itemName) {
      return { action: 'used', quantity, itemName, targetSegment: null };
    }
  }
  match = USED_QTY_X_RE.exec(trimmed);
  if (match) {
    const quantity = parseCommaQuantity(match[1]);
    const itemName = cleanItemName(match[2]);
    if (quantity !== null && itemName) {
      return { action: 'used', quantity, itemName, targetSegment: null };
    }
  }
  match = USED_ARTICLE_ARMORY_RE.exec(trimmed);
  if (match) {
    const itemName = cleanItemName(match[1]);
    if (itemName) return { action: 'used', quantity: 1, itemName, targetSegment: null };
  }

  // 'retrieved'
  match = RETRIEVED_ARMORY_RE.exec(trimmed) ?? RETRIEVED_SHORT_RE.exec(trimmed);
  if (match) {
    const { quantity, itemName } = parseQuantityAndItem(match[1]);
    if (itemName) return { action: 'retrieved', quantity, itemName, targetSegment: null };
  }

  // 'filled' blood bags: consumes 1 Empty Blood Bag and deposits 1 filled Blood Bag : <Type>
  match = FILLED_BLOOD_BAG_RE.exec(trimmed);
  if (match) {
    let sourceItem = cleanItemName(match[1]);
    if (sourceItem && /^empty\s+blood\s+bags$/i.test(sourceItem)) {
      sourceItem = 'Empty Blood Bag';
    }
    const createdItem = cleanItemName(match[2]);
    if (sourceItem && createdItem) {
      return {
        action: 'used',
        quantity: 1,
        itemName: sourceItem,
        targetSegment: null,
        secondaryMovements: [
          {
            action: 'deposited',
            itemName: createdItem,
            itemKey: normalizeArmoryItemKey(createdItem),
            quantity: 1,
          },
        ],
      };
    }
  }

  // 'opened' supply boxes/packs placed in the armory: consumes 1 container and deposits gained item(s)
  match = OPENED_SUPPLY_BOX_RE.exec(trimmed);
  if (match) {
    const containerItem = cleanItemName(match[1]);
    const gainedParts = match[2]
      .split(/\s*,\s*(?:and\s+)?/i)
      .map((part) => part.trim())
      .filter(Boolean);
    const secondaryMovements: ArmorySecondaryMovement[] = [];
    for (const part of gainedParts) {
      const parsedGain = parseQuantityAndItem(part);
      if (parsedGain.itemName && parsedGain.quantity > 0) {
        secondaryMovements.push({
          action: 'deposited',
          itemName: parsedGain.itemName,
          itemKey: normalizeArmoryItemKey(parsedGain.itemName),
          quantity: parsedGain.quantity,
        });
      }
    }
    if (containerItem && secondaryMovements.length > 0) {
      return {
        action: 'used',
        quantity: 1,
        itemName: containerItem,
        targetSegment: null,
        secondaryMovements,
      };
    }
  }

  // 'given' (check OC 2.0 scenario cuts before generic `gave ... to ...`)
  match = GAVE_OC_CUT_RE.exec(trimmed);
  if (match) {
    const targetSegment = match[1].trim();
    const rewardSegment = match[2].trim();
    if (/^nothing$/i.test(rewardSegment) || /^\$[\d,]+$/.test(rewardSegment)) {
      return {
        action: 'given',
        quantity: 0,
        itemName: null,
        targetSegment,
      };
    }
    const { quantity, itemName } = parseQuantityAndItem(rewardSegment);
    if (itemName) {
      return {
        action: 'given',
        quantity,
        itemName,
        targetSegment,
      };
    }
  }
  match = GAVE_ARMORY_BEFORE_TO_RE.exec(trimmed);
  if (match) {
    const { quantity, itemName } = parseQuantityAndItem(match[1]);
    if (itemName) return { action: 'given', quantity, itemName, targetSegment: match[2].trim() };
  }
  match = GAVE_ARMORY_AFTER_TO_RE.exec(trimmed) ?? GAVE_SIMPLE_RE.exec(trimmed);
  if (match) {
    const { quantity, itemName } = parseQuantityAndItem(match[1]);
    if (itemName) return { action: 'given', quantity, itemName, targetSegment: match[2].trim() };
  }

  // 'deposited'
  match = DEPOSITED_ARMORY_RE.exec(trimmed) ?? DEPOSITED_SHORT_RE.exec(trimmed);
  if (match) {
    const { quantity, itemName } = parseQuantityAndItem(match[1]);
    if (itemName) return { action: 'deposited', quantity, itemName, targetSegment: null };
  }

  // 'loaned'
  match = LOANED_ARMORY_BEFORE_TO_RE.exec(trimmed);
  if (match) {
    const { quantity, itemName } = parseQuantityAndItem(match[1]);
    if (itemName) return { action: 'loaned', quantity, itemName, targetSegment: match[2].trim() };
  }
  match = LOANED_ARMORY_AFTER_TO_RE.exec(trimmed);
  if (match) {
    const { quantity, itemName } = parseQuantityAndItem(match[1]);
    if (itemName) return { action: 'loaned', quantity, itemName, targetSegment: match[2].trim() };
  }
  match = LOANED_ARMORY_ONLY_RE.exec(trimmed);
  if (match) {
    const { quantity, itemName } = parseQuantityAndItem(match[1]);
    if (itemName) return { action: 'loaned', quantity, itemName, targetSegment: null };
  }
  match = LOANED_TO_ONLY_RE.exec(trimmed);
  if (match) {
    const { quantity, itemName } = parseQuantityAndItem(match[1]);
    if (itemName) return { action: 'loaned', quantity, itemName, targetSegment: match[2].trim() };
  }
  match = LOANED_SHORT_RE.exec(trimmed);
  if (match) {
    const { quantity, itemName } = parseQuantityAndItem(match[1]);
    if (itemName) return { action: 'loaned', quantity, itemName, targetSegment: null };
  }

  // 'returned'
  match = RETURNED_ARMORY_RE.exec(trimmed) ?? RETURNED_SHORT_RE.exec(trimmed);
  if (match) {
    const { quantity, itemName } = parseQuantityAndItem(match[1]);
    if (itemName) return { action: 'returned', quantity, itemName, targetSegment: null };
  }

  return null;
}

function splitRewardItemList(rawList: string): Array<{ quantity: number; itemName: string }> {
  const parts = rawList
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);
  const items: Array<{ quantity: number; itemName: string }> = [];
  for (const part of parts) {
    if (NON_ITEM_REWARD_RE.test(part)) continue;
    // Require an explicit quantity (e.g. "12x Xanax", "1x Melee Cache", "a Box of Medical Supplies")
    // so non-item prose tokens are never misparsed as armory items.
    const hasExplicitQty =
      QTY_X_ITEM_RE.test(part) ||
      QTY_SPACE_ITEM_RE.test(part) ||
      ARTICLE_ITEM_RE.test(part);
    if (!hasExplicitQty) continue;
    const parsed = parseQuantityAndItem(part);
    if (parsed.itemName && parsed.quantity > 0 && !NON_ITEM_REWARD_RE.test(parsed.itemName)) {
      items.push({ quantity: parsed.quantity, itemName: parsed.itemName });
    }
  }
  return items;
}

function parseFactionRewardDeposit(
  rawText: string,
  entry: RawTornNewsEntry,
): ArmoryLedgerEvent | null {
  const ocMatch = OC_ARMORY_REWARD_RE.exec(rawText);
  if (ocMatch) {
    const items = splitRewardItemList(ocMatch[1]);
    if (items.length > 0) {
      const [first, ...rest] = items;
      const secondaryMovements: ArmorySecondaryMovement[] = rest.map((item) => ({
        action: 'deposited',
        itemName: item.itemName,
        itemKey: normalizeArmoryItemKey(item.itemName),
        quantity: item.quantity,
      }));
      return {
        id: entry.id,
        timestamp: entry.timestamp,
        action: 'deposited',
        actorId: null,
        actorName: 'Organized Crime',
        targetId: null,
        targetName: null,
        attributedMemberId: null,
        attributedMemberName: 'Organized Crime',
        itemName: first.itemName,
        itemKey: normalizeArmoryItemKey(first.itemName),
        quantity: first.quantity,
        ...(secondaryMovements.length > 0 ? { secondaryMovements } : {}),
        rawText,
      };
    }
  }

  const rwMatch = RANKED_WAR_REWARD_RE.exec(rawText);
  if (rwMatch) {
    const items = splitRewardItemList(rwMatch[1]);
    if (items.length > 0) {
      const [first, ...rest] = items;
      const secondaryMovements: ArmorySecondaryMovement[] = rest.map((item) => ({
        action: 'deposited',
        itemName: item.itemName,
        itemKey: normalizeArmoryItemKey(item.itemName),
        quantity: item.quantity,
      }));
      return {
        id: entry.id,
        timestamp: entry.timestamp,
        action: 'deposited',
        actorId: null,
        actorName: 'Ranked War Reward',
        targetId: null,
        targetName: null,
        attributedMemberId: null,
        attributedMemberName: 'Ranked War Reward',
        itemName: first.itemName,
        itemKey: normalizeArmoryItemKey(first.itemName),
        quantity: first.quantity,
        ...(secondaryMovements.length > 0 ? { secondaryMovements } : {}),
        rawText,
      };
    }
  }

  return null;
}

export function parseArmoryNewsEntry(entry: RawTornNewsEntry): ArmoryLedgerEvent {
  const html = entry.text ?? '';
  const rawText = stripTornNewsHtml(html);

  const rewardDeposit = parseFactionRewardDeposit(rawText, entry);
  if (rewardDeposit) {
    return rewardDeposit;
  }

  const links = extractProfileLinks(html);

  const hasLeadingActorLink =
    links.length > 0 && stripTornNewsHtml(html.slice(0, links[0].matchStart)).length === 0;

  let actorId: number | null = null;
  let actorName = '';
  let parsedAction: ParsedActionClause | null = null;
  let targetLink: ExtractedProfileLink | null = null;

  if (hasLeadingActorLink) {
    const actorLink = links[0];
    actorId = actorLink.id;
    actorName = actorLink.name;
    targetLink = links[1] ?? null;

    let remainder = stripTornNewsHtml(html.slice(actorLink.matchEnd));
    const redundantIdPrefix = `[${actorLink.id}]`;
    if (remainder.startsWith(redundantIdPrefix)) {
      remainder = remainder.slice(redundantIdPrefix.length).trim();
    }
    parsedAction = parseActionClause(remainder);
  } else {
    targetLink = links[0] ?? null;

    ACTION_VERB_BOUNDARY_RE.lastIndex = 0;
    let boundaryMatch: RegExpExecArray | null;
    let plainFallback: { actorId: number | null; actorName: string; action: ParsedActionClause } | null = null;

    while ((boundaryMatch = ACTION_VERB_BOUNDARY_RE.exec(rawText)) !== null) {
      const actorPrefix = rawText.slice(0, boundaryMatch.index).trim();
      const clauseText = rawText.slice(boundaryMatch.index + boundaryMatch[0].length);
      if (!actorPrefix) continue;

      const candidateAction = parseActionClause(clauseText);
      if (!candidateAction) continue;

      const parsedActor = parseMemberSegment(actorPrefix);
      if (parsedActor.id !== null) {
        actorId = parsedActor.id;
        actorName = parsedActor.name;
        parsedAction = candidateAction;
        break;
      }

      if (!plainFallback) {
        plainFallback = {
          actorId: parsedActor.id,
          actorName: parsedActor.name,
          action: candidateAction,
        };
      }
    }

    if (!parsedAction && plainFallback) {
      actorId = plainFallback.actorId;
      actorName = plainFallback.actorName;
      parsedAction = plainFallback.action;
    }

    if (!parsedAction) {
      const fallbackActor = extractLeadingBracketActor(rawText);
      actorId = fallbackActor.id;
      actorName = fallbackActor.name;
    }
  }

  if (!parsedAction) {
    const otherTargetId = hasLeadingActorLink && targetLink ? targetLink.id : null;
    const otherTargetName = hasLeadingActorLink && targetLink ? targetLink.name : null;
    return {
      id: entry.id,
      timestamp: entry.timestamp,
      action: 'other',
      actorId,
      actorName,
      targetId: otherTargetId,
      targetName: otherTargetName,
      attributedMemberId: actorId,
      attributedMemberName: actorName,
      itemName: null,
      itemKey: null,
      quantity: 0,
      rawText,
    };
  }

  let targetId: number | null = null;
  let targetName: string | null = null;

  if (parsedAction.targetSegment) {
    const isSelfPronoun =
      !targetLink &&
      (parsedAction.action === 'loaned' || parsedAction.action === 'given') &&
      SELF_PRONOUN_RE.test(parsedAction.targetSegment);

    if (!isSelfPronoun) {
      if (targetLink) {
        targetId = targetLink.id;
        targetName = targetLink.name;
      } else {
        const parsedTarget = parseMemberSegment(parsedAction.targetSegment);
        targetId = parsedTarget.id;
        targetName = parsedTarget.name || null;
      }
    }
  }

  let attributedMemberId: number | null = actorId;
  let attributedMemberName = actorName;

  if (parsedAction.action === 'given') {
    attributedMemberId = targetId ?? (targetName === null ? actorId : null);
    attributedMemberName = targetName ?? actorName;
  } else if (parsedAction.action === 'loaned') {
    attributedMemberId = targetId ?? actorId;
    attributedMemberName =
      targetId !== null
        ? (targetName ?? actorName)
        : actorId !== null
          ? actorName
          : (targetName ?? actorName);
  }

  return {
    id: entry.id,
    timestamp: entry.timestamp,
    action: parsedAction.action,
    actorId,
    actorName,
    targetId,
    targetName,
    attributedMemberId,
    attributedMemberName,
    itemName: parsedAction.itemName,
    itemKey: parsedAction.itemName !== null ? normalizeArmoryItemKey(parsedAction.itemName) : null,
    quantity: parsedAction.quantity,
    ...(parsedAction.secondaryMovements && parsedAction.secondaryMovements.length > 0
      ? { secondaryMovements: parsedAction.secondaryMovements }
      : {}),
    rawText,
  };
}

/**
 * Re-parses previously saved `action === 'other'` events from their stored `rawText`
 * using the latest parser rules while preserving numeric member IDs extracted when
 * the original HTML news line was fetched.
 */
export function upgradeParsedArmoryEvent(event: ArmoryLedgerEvent): ArmoryLedgerEvent {
  // Repair previously stored self-given/self-loaned events where "themselves" was captured as target.
  if (
    event.action !== 'other' &&
    ((event.targetName !== null && SELF_PRONOUN_RE.test(event.targetName.trim())) ||
      SELF_PRONOUN_RE.test((event.attributedMemberName ?? '').trim()))
  ) {
    return {
      ...event,
      targetId: null,
      targetName: null,
      attributedMemberId: event.actorId,
      attributedMemberName: event.actorName,
    };
  }

  if (event.action !== 'other' || !event.rawText) {
    return event;
  }

  const reparsed = parseArmoryNewsEntry({
    id: event.id,
    timestamp: event.timestamp,
    text: event.rawText,
  });

  if (reparsed.action === 'other') {
    return event;
  }

  const actorId = reparsed.actorId ?? event.actorId;
  const actorName = reparsed.actorName || event.actorName;
  const rawTargetName = reparsed.targetName ?? event.targetName;
  const isSelfTarget = rawTargetName !== null && SELF_PRONOUN_RE.test(rawTargetName.trim());
  const targetId = isSelfTarget ? null : (reparsed.targetId ?? event.targetId);
  const targetName = isSelfTarget ? null : rawTargetName;

  let attributedMemberId: number | null = actorId;
  let attributedMemberName = actorName;

  if (reparsed.action === 'given') {
    attributedMemberId = targetId ?? (targetName === null ? actorId : null);
    attributedMemberName = targetName ?? actorName;
  } else if (reparsed.action === 'loaned') {
    attributedMemberId = targetId ?? actorId;
    attributedMemberName =
      targetId !== null
        ? (targetName ?? actorName)
        : actorId !== null
          ? actorName
          : (targetName ?? actorName);
  }

  return {
    ...reparsed,
    actorId,
    actorName,
    targetId,
    targetName,
    attributedMemberId,
    attributedMemberName,
  };
}

export function parseArmoryNewsBatch(
  entries: readonly RawTornNewsEntry[],
): ArmoryLedgerEvent[] {
  return entries.map((entry) => parseArmoryNewsEntry(entry));
}
