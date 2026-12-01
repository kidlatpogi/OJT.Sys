'use client';

import { useEffect, useRef, useState } from 'react';

export type ShortcutAction = 'punchToggle' | 'closeModal' | 'cycleNav';

export interface ShortcutConfig {
  punchToggle: string;
  closeModal: string;
  cycleNav: string;
}

export interface KeyEventLike {
  key: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
}

export const DEFAULT_SHORTCUTS: ShortcutConfig = {
  punchToggle: 'Alt+T',
  closeModal: 'Escape',
  cycleNav: 'Alt+N',
};

export const SHORTCUTS_ENABLED_KEY = 'ojt_shortcuts_enabled';
export const SHORTCUTS_CONFIG_KEY = 'ojt_keyboard_shortcuts';
export const SHORTCUTS_CHANGE_EVENT = 'ojt_shortcuts_change';
export const PUNCH_SHORTCUT_EVENT = 'ojt:shortcut-punch';
export const ALT_CHECKLIST_SHORTCUT_EVENT = 'ojt:shortcut-checklist';

export function isMobileShortcutBlocked(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (typeof window.innerWidth === 'number' && window.innerWidth < 1024) {
      return true;
    }
    const cap = (window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    }).Capacitor;
    if (cap?.isNativePlatform?.()) {
      return true;
    }
  } catch {
    // Ignore environment lookup errors
  }
  return false;
}

export function getAltDigitIndex(
  e: KeyEventLike & { code?: string }
): number | null {
  if (!e || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
    return null;
  }
  if (typeof e.key === 'string' && /^[1-8]$/.test(e.key)) {
    return Number(e.key) - 1;
  }
  if (typeof e.code === 'string' && /^Digit[1-8]$/.test(e.code)) {
    return Number(e.code.slice(5)) - 1;
  }
  return null;
}

const BARE_MODIFIER_KEYS = new Set([
  'control',
  'ctrl',
  'shift',
  'alt',
  'altgraph',
  'meta',
  'os',
  'super',
  'win',
  'command',
  'cmd',
  'unidentified',
  '',
]);

const NAMED_KEY_CANONICAL: Record<string, string> = {
  esc: 'Escape',
  escape: 'Escape',
  ' ': 'Space',
  space: 'Space',
  spacebar: 'Space',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  backspace: 'Backspace',
  del: 'Delete',
  delete: 'Delete',
  ins: 'Insert',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  arrowup: 'ArrowUp',
  up: 'ArrowUp',
  arrowdown: 'ArrowDown',
  down: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  left: 'ArrowLeft',
  arrowright: 'ArrowRight',
  right: 'ArrowRight',
};

function normalizeKeyToken(rawKey: string): string | null {
  if (typeof rawKey !== 'string') return null;

  if (rawKey === ' ') return 'Space';

  const trimmed = rawKey.trim();
  const lower = trimmed.toLowerCase();

  if (BARE_MODIFIER_KEYS.has(lower)) {
    return null;
  }

  if (NAMED_KEY_CANONICAL[lower]) {
    return NAMED_KEY_CANONICAL[lower];
  }

  if (/^f([1-9]|1[0-2])$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  if (trimmed.length === 1) {
    return trimmed.toUpperCase();
  }

  return trimmed;
}

function parseShortcutBinding(binding: string): {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  key: string;
} | null {
  if (typeof binding !== 'string') return null;
  const trimmed = binding.trim();
  if (!trimmed) return null;

  const rawParts = trimmed.split('+');
  const tokens: string[] = [];
  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i].trim();
    if (part === '' && i === rawParts.length - 1) {
      tokens.push('+');
      break;
    }
    if (part !== '') {
      tokens.push(part);
    }
  }

  if (tokens.length === 0) return null;

  let ctrl = false;
  let alt = false;
  let shift = false;
  let meta = false;
  let mainKey: string | null = null;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const lower = token.toLowerCase();
    const isLast = i === tokens.length - 1;

    if (!isLast) {
      if (lower === 'ctrl' || lower === 'control') {
        ctrl = true;
        continue;
      }
      if (lower === 'alt' || lower === 'option') {
        alt = true;
        continue;
      }
      if (lower === 'shift') {
        shift = true;
        continue;
      }
      if (
        lower === 'meta' ||
        lower === 'cmd' ||
        lower === 'command' ||
        lower === 'win' ||
        lower === 'super'
      ) {
        meta = true;
        continue;
      }
    }

    mainKey = normalizeKeyToken(token);
  }

  if (!mainKey) return null;
  return { ctrl, alt, shift, meta, key: mainKey };
}

function sanitizeConfig(partial: Partial<ShortcutConfig> | null | undefined): ShortcutConfig {
  const pick = (value: unknown, fallback: string): string => {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    const parsed = parseShortcutBinding(trimmed);
    if (!parsed) return fallback;
    const parts: string[] = [];
    if (parsed.ctrl) parts.push('Ctrl');
    if (parsed.alt) parts.push('Alt');
    if (parsed.shift) parts.push('Shift');
    if (parsed.meta) parts.push('Meta');
    parts.push(parsed.key);
    return parts.join('+');
  };

  return {
    punchToggle: pick(partial?.punchToggle, DEFAULT_SHORTCUTS.punchToggle),
    closeModal: pick(partial?.closeModal, DEFAULT_SHORTCUTS.closeModal),
    cycleNav: pick(partial?.cycleNav, DEFAULT_SHORTCUTS.cycleNav),
  };
}

export function isShortcutsEnabled(): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return true;
  }
  try {
    return localStorage.getItem(SHORTCUTS_ENABLED_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setShortcutsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(SHORTCUTS_ENABLED_KEY, enabled ? 'true' : 'false');
    window.dispatchEvent(new Event(SHORTCUTS_CHANGE_EVENT));
  } catch {
    // Ignore storage failures
  }
}

export function getShortcutConfig(): ShortcutConfig {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { ...DEFAULT_SHORTCUTS };
  }
  try {
    const raw = localStorage.getItem(SHORTCUTS_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_SHORTCUTS };
    const parsed = JSON.parse(raw) as Partial<ShortcutConfig> | null;
    return sanitizeConfig(parsed);
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

export function saveShortcutConfig(config: ShortcutConfig): void {
  const sanitized = sanitizeConfig(config);
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(SHORTCUTS_CONFIG_KEY, JSON.stringify(sanitized));
    window.dispatchEvent(new Event(SHORTCUTS_CHANGE_EVENT));
  } catch {
    // Ignore storage failures
  }
}

export function resetShortcutConfig(): ShortcutConfig {
  const defaults = { ...DEFAULT_SHORTCUTS };
  saveShortcutConfig(defaults);
  return defaults;
}

export function isTypingElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }

  const el = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
  };

  if (el.isContentEditable === true) {
    return true;
  }

  if (typeof el.getAttribute === 'function') {
    const ce = el.getAttribute('contenteditable');
    if (ce === '' || ce === 'true' || ce === 'plaintext-only') {
      return true;
    }
  }

  if (typeof el.tagName === 'string') {
    const tag = el.tagName.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return true;
    }
  }

  return false;
}

export function formatKeyEvent(e: KeyEventLike): string | null {
  if (!e || typeof e.key !== 'string') return null;
  const normalizedKey = normalizeKeyToken(e.key);
  if (!normalizedKey) return null;

  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');
  parts.push(normalizedKey);

  return parts.join('+');
}

export function matchesShortcut(e: KeyEventLike, binding: string): boolean {
  if (!e || typeof e.key !== 'string') return false;
  const parsed = parseShortcutBinding(binding);
  if (!parsed) return false;

  const eventKey = normalizeKeyToken(e.key);
  if (!eventKey) return false;

  return (
    Boolean(e.ctrlKey) === parsed.ctrl &&
    Boolean(e.altKey) === parsed.alt &&
    Boolean(e.shiftKey) === parsed.shift &&
    Boolean(e.metaKey) === parsed.meta &&
    eventKey.toLowerCase() === parsed.key.toLowerCase()
  );
}

export function formatShortcutLabel(binding: string): string {
  const parsed = parseShortcutBinding(binding);
  if (!parsed) return binding;

  const parts: string[] = [];
  if (parsed.ctrl) parts.push('Ctrl');
  if (parsed.alt) parts.push('Alt');
  if (parsed.shift) parts.push('Shift');
  if (parsed.meta) parts.push('Meta');

  const keyDisplay =
    parsed.key === 'Escape'
      ? 'Esc'
      : parsed.key === 'ArrowUp'
      ? 'Up'
      : parsed.key === 'ArrowDown'
      ? 'Down'
      : parsed.key === 'ArrowLeft'
      ? 'Left'
      : parsed.key === 'ArrowRight'
      ? 'Right'
      : parsed.key;

  parts.push(keyDisplay);
  return parts.join('+');
}

let shortcutRecordingActive = false;

export function setShortcutRecordingActive(active: boolean): void {
  shortcutRecordingActive = Boolean(active);
}

export function isShortcutRecordingActive(): boolean {
  return shortcutRecordingActive;
}

interface ModalStackEntry {
  seq: number;
  id: string;
  priority: number;
  disabled: boolean;
  onClose: () => void;
}

const modalStack: ModalStackEntry[] = [];
let nextModalSeq = 1;
let activeShortcutHostCount = 0;
let fallbackListenerAttached = false;
const handledCloseEvents = new WeakSet<object>();

function fallbackKeydownListener(e: KeyboardEvent): void {
  if (activeShortcutHostCount > 0) return;
  handleCloseModalKeydown(e);
}

function syncFallbackListener(): void {
  if (typeof window === 'undefined') return;

  if (modalStack.length > 0 && !fallbackListenerAttached) {
    window.addEventListener('keydown', fallbackKeydownListener);
    fallbackListenerAttached = true;
  } else if (modalStack.length === 0 && fallbackListenerAttached) {
    window.removeEventListener('keydown', fallbackKeydownListener);
    fallbackListenerAttached = false;
  }
}

function findTopModalEntry(): ModalStackEntry | null {
  if (modalStack.length === 0) return null;
  let top = modalStack[0];
  for (let i = 1; i < modalStack.length; i++) {
    const candidate = modalStack[i];
    if (
      candidate.priority > top.priority ||
      (candidate.priority === top.priority && candidate.seq > top.seq)
    ) {
      top = candidate;
    }
  }
  return top;
}

export function registerTopModal(
  id: string,
  priority: number,
  onClose: () => void,
  disabled = false
): () => void {
  const seq = nextModalSeq++;
  modalStack.push({
    seq,
    id,
    priority,
    disabled: Boolean(disabled),
    onClose,
  });
  syncFallbackListener();

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const idx = modalStack.findIndex((entry) => entry.seq === seq);
    if (idx !== -1) {
      modalStack.splice(idx, 1);
    }
    syncFallbackListener();
  };
}

export function hasOpenModal(): boolean {
  return modalStack.length > 0;
}

export function closeTopModal(event?: object): boolean {
  if (event && typeof event === 'object') {
    if (handledCloseEvents.has(event)) {
      return false;
    }
    handledCloseEvents.add(event);
  }

  const top = findTopModalEntry();
  if (!top || top.disabled) {
    return false;
  }

  const idx = modalStack.findIndex((entry) => entry.seq === top.seq);
  if (idx !== -1) {
    modalStack.splice(idx, 1);
  }
  syncFallbackListener();

  top.onClose();
  return true;
}

export function registerShortcutHost(): () => void {
  activeShortcutHostCount += 1;
  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    activeShortcutHostCount = Math.max(0, activeShortcutHostCount - 1);
  };
}

export function handleCloseModalKeydown(
  e: KeyEventLike & { preventDefault?: () => void; stopPropagation?: () => void }
): boolean {
  if (isMobileShortcutBlocked() || !isShortcutsEnabled() || isShortcutRecordingActive()) {
    return false;
  }
  if (!hasOpenModal()) {
    return false;
  }

  const config = getShortcutConfig();
  if (!matchesShortcut(e, config.closeModal)) {
    return false;
  }

  e.preventDefault?.();
  return closeTopModal(e);
}

export function useModalCloseShortcut(
  id: string,
  isOpen: boolean,
  priority: number,
  onClose: (() => void) | undefined,
  disabled = false
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const hasOnClose = Boolean(onClose);

  useEffect(() => {
    if (!isOpen || !hasOnClose) return;

    return registerTopModal(
      id,
      priority,
      () => {
        onCloseRef.current?.();
      },
      disabled
    );
  }, [id, isOpen, priority, hasOnClose, disabled]);
}

export function useShortcutPreferences(): {
  enabled: boolean;
  config: ShortcutConfig;
  closeLabel: string;
} {
  const [prefs, setPrefs] = useState<{
    enabled: boolean;
    config: ShortcutConfig;
    closeLabel: string;
  }>(() => ({
    enabled: true,
    config: DEFAULT_SHORTCUTS,
    closeLabel: formatShortcutLabel(DEFAULT_SHORTCUTS.closeModal),
  }));

  useEffect(() => {
    const sync = () => {
      const enabled = !isMobileShortcutBlocked() && isShortcutsEnabled();
      const config = getShortcutConfig();
      setPrefs({
        enabled,
        config,
        closeLabel: formatShortcutLabel(config.closeModal),
      });
    };

    sync();

    const onStorage = (e: StorageEvent) => {
      if (
        e.key === null ||
        e.key === SHORTCUTS_ENABLED_KEY ||
        e.key === SHORTCUTS_CONFIG_KEY
      ) {
        sync();
      }
    };

    window.addEventListener(SHORTCUTS_CHANGE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    window.addEventListener('resize', sync);

    return () => {
      window.removeEventListener(SHORTCUTS_CHANGE_EVENT, sync);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('resize', sync);
    };
  }, []);

  return prefs;
}
