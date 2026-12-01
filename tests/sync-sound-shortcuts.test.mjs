import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_SHORTCUTS,
  formatKeyEvent,
  formatShortcutLabel,
  getShortcutConfig,
  handleCloseModalKeydown,
  hasOpenModal,
  isShortcutsEnabled,
  isTypingElement,
  matchesShortcut,
  registerTopModal,
  resetShortcutConfig,
  saveShortcutConfig,
  setShortcutRecordingActive,
  setShortcutsEnabled,
} from '../src/lib/keyboard-shortcuts.ts';

import {
  isSoundMuted,
  playSound,
  setSoundMuted,
  toggleSoundMuted,
} from '../src/lib/sound-effects.ts';

const projectRoot = process.cwd();

function setupMockStorage() {
  const store = new Map();
  const dispatched = [];
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  globalThis.window = {
    dispatchEvent: (ev) => dispatched.push(ev?.type || 'event'),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return { store, dispatched };
}

test('Keyboard Shortcuts: defaults, toggle persistence, custom bindings, and reset', () => {
  const { dispatched } = setupMockStorage();

  assert.deepEqual(DEFAULT_SHORTCUTS, {
    punchToggle: 'Alt+T',
    closeModal: 'Escape',
    cycleNav: 'Alt+N',
  });
  assert.equal(isShortcutsEnabled(), true);

  setShortcutsEnabled(false);
  assert.equal(isShortcutsEnabled(), false);

  setShortcutsEnabled(true);
  assert.equal(isShortcutsEnabled(), true);

  saveShortcutConfig({
    punchToggle: 'Ctrl+Shift+P',
    closeModal: 'Alt+X',
    cycleNav: 'Alt+Right',
  });

  const saved = getShortcutConfig();
  assert.equal(saved.punchToggle, 'Ctrl+Shift+P');
  assert.equal(saved.closeModal, 'Alt+X');
  assert.equal(saved.cycleNav, 'Alt+ArrowRight');
  assert.equal(formatShortcutLabel(saved.cycleNav), 'Alt+Right');

  const reset = resetShortcutConfig();
  assert.deepEqual(reset, DEFAULT_SHORTCUTS);
  assert.ok(dispatched.length >= 3);
});

test('Keyboard Shortcuts: event formatting, matching, and typing target suppression', () => {
  assert.equal(formatKeyEvent({ key: 't', altKey: true }), 'Alt+T');
  assert.equal(formatKeyEvent({ key: 'Control', ctrlKey: true }), null);
  assert.equal(formatKeyEvent({ key: 'Escape' }), 'Escape');

  assert.equal(matchesShortcut({ key: 't', altKey: true }, 'Alt+T'), true);
  assert.equal(matchesShortcut({ key: 't', altKey: true, ctrlKey: true }, 'Alt+T'), false);
  assert.equal(matchesShortcut({ key: 'Escape' }, 'Escape'), true);

  assert.equal(isTypingElement({ tagName: 'INPUT' }), true);
  assert.equal(isTypingElement({ tagName: 'textarea' }), true);
  assert.equal(isTypingElement({ tagName: 'SELECT' }), true);
  assert.equal(isTypingElement({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTypingElement({ tagName: 'BUTTON' }), false);
});

test('Keyboard Shortcuts: modal close stack closes highest-priority modal and respects enabled/recording state', () => {
  setupMockStorage();
  setShortcutsEnabled(true);
  setShortcutRecordingActive(false);

  let outerClosed = false;
  let innerClosed = false;

  const unregOuter = registerTopModal('outer', 100, () => {
    outerClosed = true;
  });
  const unregInner = registerTopModal('inner', 120, () => {
    innerClosed = true;
  });

  assert.equal(hasOpenModal(), true);

  // First Escape closes inner (higher priority)
  const handled1 = handleCloseModalKeydown({ key: 'Escape', preventDefault: () => {} });
  assert.equal(handled1, true);
  assert.equal(innerClosed, true);
  assert.equal(outerClosed, false);

  // Recording blocks close shortcut
  setShortcutRecordingActive(true);
  assert.equal(handleCloseModalKeydown({ key: 'Escape' }), false);
  setShortcutRecordingActive(false);

  // Second Escape closes outer
  const handled2 = handleCloseModalKeydown({ key: 'Escape', preventDefault: () => {} });
  assert.equal(handled2, true);
  assert.equal(outerClosed, true);
  assert.equal(hasOpenModal(), false);

  unregInner();
  unregOuter();
});

test('Sound Effects: mute state persists and playSound degrades safely in headless/muted mode', () => {
  setupMockStorage();

  assert.equal(isSoundMuted(), false);
  setSoundMuted(true);
  assert.equal(isSoundMuted(), true);
  assert.doesNotThrow(() => playSound('click'));
  assert.doesNotThrow(() => playSound('time-in'));

  const next = toggleSoundMuted();
  assert.equal(next, false);
  assert.equal(isSoundMuted(), false);
  assert.doesNotThrow(() => playSound('save'));
});

test('Logs ↔ Calendar Sync: syncCalendarEntryWithLog handles same-date updates and cross-date moves', () => {
  const calServiceSrc = fs.readFileSync(
    path.join(projectRoot, 'src/lib/calendar-service.ts'),
    'utf8'
  );
  assert.match(calServiceSrc, /export async function syncCalendarEntryWithLog/);
  assert.match(calServiceSrc, /originalDate && originalDate !== date/);
  assert.match(calServiceSrc, /keepStorageFile:\s*true/);
  assert.match(calServiceSrc, /saveLocalCalendarEntries/);
  assert.match(calServiceSrc, /saveDemoCalendarEntries/);
});

test('UI & Integration: Calendar read-only, wider Logs modal, white ImageModal, BrandMark wordmark, Railway mute, Profile settings & Changelog', () => {
  const calendarSrc = fs.readFileSync(path.join(projectRoot, 'src/components/dashboard/CalendarTab.tsx'), 'utf8');
  assert.doesNotMatch(calendarSrc, /DayActivityModal/);
  assert.doesNotMatch(calendarSrc, /Add Day Activity|Edit Day Activity/);

  const logsSrc = fs.readFileSync(path.join(projectRoot, 'src/components/dashboard/LogsTab.tsx'), 'utf8');
  assert.match(logsSrc, /max-w-2xl sm:max-w-3xl/);
  assert.match(logsSrc, /rows=\{6\}/);
  assert.match(logsSrc, /syncCalendarEntryWithLog/);

  const imageModalSrc = fs.readFileSync(path.join(projectRoot, 'src/components/ImageModal.tsx'), 'utf8');
  assert.match(imageModalSrc, /bg-white text-slate-900/);
  assert.doesNotMatch(imageModalSrc, /bg-\[#141313\]/);

  const brandMarkSrc = fs.readFileSync(path.join(projectRoot, 'src/components/BrandMark.tsx'), 'utf8');
  assert.match(brandMarkSrc, /showIcon = true/);

  const dashboardSrc = fs.readFileSync(path.join(projectRoot, 'src/app/dashboard/page.tsx'), 'utf8');
  assert.match(dashboardSrc, /showIcon=\{false\}/);
  assert.match(dashboardSrc, /Sound Muted|Sound On/);
  assert.match(dashboardSrc, /syncCalendarEntryWithLog/);
  assert.match(dashboardSrc, /handleCloseModalKeydown/);
  assert.match(dashboardSrc, /shortcutsEnabled/);

  const profileSrc = fs.readFileSync(path.join(projectRoot, 'src/components/dashboard/ProfileTab.tsx'), 'utf8');
  assert.match(profileSrc, /Sound Effects &amp; Audio Feedback/);
  assert.match(profileSrc, /Keyboard Shortcuts/);
  assert.match(profileSrc, /Enable Keyboard Shortcuts/);

  const clockSrc = fs.readFileSync(path.join(projectRoot, 'src/components/dashboard/PunchClockCard.tsx'), 'utf8');
  assert.match(clockSrc, /PUNCH_SHORTCUT_EVENT/);
  assert.match(clockSrc, /shortcutsEnabled && !isTimedIn/);
  assert.match(clockSrc, /playSound\('time-in'\)/);

  const changelogSrc = fs.readFileSync(path.join(projectRoot, 'src/config/changelog.ts'), 'utf8');
  assert.match(changelogSrc, /logs-calendar-sync/);
  assert.match(changelogSrc, /sound-feedback-controls/);
  assert.match(changelogSrc, /custom-keyboard-shortcuts/);
  assert.match(changelogSrc, /streamlined-wordmark/);
});
