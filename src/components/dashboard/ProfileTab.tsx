'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Keyboard, LogOut, RotateCcw, Save, Volume2, VolumeX } from 'lucide-react';
import { UserProfile } from '@/types/ojt';
import ConfirmModal from '@/components/ConfirmModal';
import StandardProfileFields, {
  combineFullName,
  splitFullName,
  StandardProfileFormData,
} from '@/components/dashboard/StandardProfileFields';
import {
  isSoundMuted,
  playSound,
  setSoundMuted,
  SOUND_MUTED_EVENT,
  SOUND_MUTED_STORAGE_KEY,
} from '@/lib/sound-effects';
import {
  DEFAULT_SHORTCUTS,
  formatKeyEvent,
  formatShortcutLabel,
  getShortcutConfig,
  isShortcutsEnabled,
  resetShortcutConfig,
  saveShortcutConfig,
  setShortcutRecordingActive,
  setShortcutsEnabled,
  ShortcutAction,
  ShortcutConfig,
  SHORTCUTS_CHANGE_EVENT,
} from '@/lib/keyboard-shortcuts';

interface ProfileTabProps {
  profile: UserProfile;
  onSaveProfile: (updated: UserProfile) => Promise<void>;
  onSignOut: () => Promise<void>;
  navLayout?: 'top' | 'rail';
}

const ProfileTab = React.memo(function ProfileTab({
  profile,
  onSaveProfile,
  onSignOut,
  navLayout = 'top',
}: ProfileTabProps) {
  const [formData, setFormData] = useState<StandardProfileFormData>(() => {
    const { firstName, lastName } = splitFullName(profile.full_name);
    return {
      firstName,
      lastName,
      studentId: profile.student_id || '',
      program: profile.program || 'BSIT',
      companyName: profile.company_name || '',
      branchDepartment: profile.branch_department || '',
      supervisorName: profile.supervisor_name || '',
      trainorName: profile.trainor_name || '',
      targetHours: profile.target_hours || 500,
      lunchBreakMinutes: profile.lunch_break_minutes ?? 0,
      dailyStartTime: (profile.daily_start_time || '09:00').slice(0, 5),
      dailyEndTime: (profile.daily_end_time || '18:00').slice(0, 5),
    };
  });
  const [autoTimeOut, setAutoTimeOut] = useState(profile.auto_time_out !== false);
  const [offlineSync, setOfflineSync] = useState(profile.offline_sync !== false);
  const [sideRailNav, setSideRailNav] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [soundMuted, setSoundMutedState] = useState(false);
  const [shortcutsEnabled, setShortcutsEnabledState] = useState(true);
  const [shortcutConfig, setShortcutConfigState] = useState<ShortcutConfig>(DEFAULT_SHORTCUTS);
  const [recordingAction, setRecordingAction] = useState<ShortcutAction | null>(null);
  const [shortcutNotice, setShortcutNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    try {
      setSideRailNav(localStorage.getItem('ojt_nav_layout') === 'rail');
    } catch {
      setSideRailNav(false);
    }
    setSoundMutedState(isSoundMuted());
    setShortcutsEnabledState(isShortcutsEnabled());
    setShortcutConfigState(getShortcutConfig());

    const syncSound = () => setSoundMutedState(isSoundMuted());
    const syncShortcuts = () => {
      setShortcutsEnabledState(isShortcutsEnabled());
      setShortcutConfigState(getShortcutConfig());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === SOUND_MUTED_STORAGE_KEY) {
        syncSound();
      }
    };

    const checkMobile = () => {
      setIsMobile(typeof window !== 'undefined' ? window.innerWidth < 1024 : false);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    window.addEventListener(SOUND_MUTED_EVENT, syncSound);
    window.addEventListener(SHORTCUTS_CHANGE_EVENT, syncShortcuts);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('resize', checkMobile);
      window.removeEventListener(SOUND_MUTED_EVENT, syncSound);
      window.removeEventListener(SHORTCUTS_CHANGE_EVENT, syncShortcuts);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    setShortcutRecordingActive(recordingAction !== null);
    if (!recordingAction) return;

    const handleCaptureKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const combo = formatKeyEvent(e);
      if (!combo) return; // Ignore bare modifier keys

      const updated: ShortcutConfig = { ...shortcutConfig };
      // If another action already uses this combo, swap cleanly to avoid collisions
      (Object.keys(updated) as ShortcutAction[]).forEach((actionKey) => {
        if (actionKey !== recordingAction && updated[actionKey].toLowerCase() === combo.toLowerCase()) {
          updated[actionKey] = shortcutConfig[recordingAction];
        }
      });
      updated[recordingAction] = combo;

      saveShortcutConfig(updated);
      setShortcutConfigState(updated);
      setRecordingAction(null);
      playSound('save');
      setShortcutNotice(`Updated shortcut to ${formatShortcutLabel(combo)}.`);
      setTimeout(() => setShortcutNotice(null), 2200);
    };

    window.addEventListener('keydown', handleCaptureKey, true);
    return () => {
      setShortcutRecordingActive(false);
      window.removeEventListener('keydown', handleCaptureKey, true);
    };
  }, [recordingAction, shortcutConfig]);

  const handleToggleSoundMuted = () => {
    const nextMuted = !soundMuted;
    setSoundMuted(nextMuted);
    setSoundMutedState(nextMuted);
    if (!nextMuted) {
      playSound('click');
    }
  };

  const handleToggleShortcutsEnabled = () => {
    if (isMobile) return;
    const next = !shortcutsEnabled;
    setShortcutsEnabled(next);
    setShortcutsEnabledState(next);
    playSound('click');
  };

  const handleResetShortcuts = () => {
    if (isMobile) return;
    const defaults = resetShortcutConfig();
    setShortcutConfigState(defaults);
    setRecordingAction(null);
    playSound('click');
    setShortcutNotice('Keyboard shortcuts reset to defaults.');
    setTimeout(() => setShortcutNotice(null), 2200);
  };

  const handleToggleSideRail = () => {
    if (isMobile) return;
    const next = !sideRailNav;
    setSideRailNav(next);
    try {
      localStorage.setItem('ojt_nav_layout', next ? 'rail' : 'top');
      setTimeout(() => {
        window.dispatchEvent(new Event('ojt_nav_layout_change'));
      }, 0);
    } catch (err) {
      console.warn('Failed to save nav layout preference:', err);
    }
  };

  useEffect(() => {
    const { firstName, lastName } = splitFullName(profile.full_name);
    setFormData({
      firstName,
      lastName,
      studentId: profile.student_id || '',
      program: profile.program || 'BSIT',
      companyName: profile.company_name || '',
      branchDepartment: profile.branch_department || '',
      supervisorName: profile.supervisor_name || '',
      trainorName: profile.trainor_name || '',
      targetHours: profile.target_hours || 500,
      lunchBreakMinutes: profile.lunch_break_minutes ?? 0,
      dailyStartTime: (profile.daily_start_time || '09:00').slice(0, 5),
      dailyEndTime: (profile.daily_end_time || '18:00').slice(0, 5),
    });
    setAutoTimeOut(profile.auto_time_out !== false);
    setOfflineSync(profile.offline_sync !== false);
  }, [profile]);

  const handleFieldChange = useCallback((field: keyof StandardProfileFormData, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const updatedProfile: UserProfile = {
      ...profile,
      full_name: combineFullName(formData.firstName, formData.lastName),
      student_id: formData.studentId,
      program: formData.program,
      company_name: formData.companyName.trim(),
      branch_department: formData.branchDepartment.trim(),
      supervisor_name: formData.supervisorName.trim(),
      trainor_name: formData.trainorName.trim(),
      target_hours: Number(formData.targetHours) || 500,
      lunch_break_minutes: Number(formData.lunchBreakMinutes) || 0,
      daily_start_time: formData.dailyStartTime,
      daily_end_time: formData.dailyEndTime,
      auto_time_out: autoTimeOut,
      offline_sync: offlineSync,
    };
    await onSaveProfile(updatedProfile);
    setSaving(false);
    playSound('save');
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2400);
  };

  return (
    <div className="space-y-6 pb-36 sm:pb-36 lg:pb-6 pb-[calc(env(safe-area-inset-bottom)+7.5rem)] lg:pb-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="font-mono text-[11px] uppercase tracking-wider text-[#C44900] font-bold">
            Account &amp; Internship Settings
          </span>
          <h2 className="font-clash-semibold text-2xl sm:text-3xl font-bold text-black mt-0.5">
            Trainee Profile
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setConfirmSignOut(true)}
          className={`h-10 px-4 rounded-xl border-2 border-slate-200 hover:border-red-500 hover:text-red-600 font-mono text-xs font-bold text-slate-700 inline-flex items-center gap-2 cursor-pointer transition-colors self-start sm:self-auto ${
            navLayout === 'rail' ? 'sm:hidden' : ''
          }`}
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Core Profile Fields: Sectioned into Academic, Company & Shift Cards */}
        <StandardProfileFields formData={formData} onChange={handleFieldChange} />

        {/* SECTION 4: Shift Automation & Preferences Card */}
        <div className="bg-white border-2 border-slate-200/80 rounded-3xl p-5 sm:p-7 space-y-4 shadow-xs">
          <div className="pb-2 border-b border-slate-100">
            <h3 className="font-clash-semibold text-base sm:text-lg font-bold text-slate-900">
              Shift Automation &amp; Preferences
            </h3>
            <p className="font-mono text-[10.5px] text-slate-500 uppercase tracking-wider mt-0.5">
              Hands-Free Daily Attendance Processing
            </p>
          </div>

          {/* Toggle Switch Row with Info button */}
          <div className="flex items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl border-2 border-slate-200/90 bg-slate-50/70 hover:border-slate-300 transition-colors">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-sans text-sm font-bold text-slate-900">
                Enable Auto Time-Out at Shift End
              </span>

              {/* Active / Disabled badge: Placed directly after label */}
              <span
                className={`font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full ${
                  autoTimeOut
                    ? 'bg-orange-50 text-[#C44900] border border-[#C44900]/40'
                    : 'bg-red-50 text-red-600 border border-red-200'
                }`}
              >
                {autoTimeOut ? 'Active' : 'Disabled'}
              </span>

              {/* Info "i" Hover Tooltip: Placed to the right side of the Active / Disabled badge */}
              <div className="relative group inline-flex items-center">
                <button
                  type="button"
                  tabIndex={0}
                  aria-label="What is Auto Time-Out?"
                  title="Automatically clocks you out when your scheduled shift end time arrives, only if at least one task under 'What did you work on?' is checked. Hours round up to whole numbers (e.g. 9h)."
                  className="w-5 h-5 rounded-full border border-slate-300 bg-white hover:border-[#C44900] hover:text-[#C44900] text-slate-500 flex items-center justify-center font-mono text-[11px] font-bold cursor-help transition-colors"
                >
                  i
                </button>
                <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-72 max-w-[85vw] p-2.5 bg-slate-900 text-white rounded-xl shadow-xl font-mono text-[10.5px] leading-relaxed opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity z-50">
                  Automatically clocks you out when your scheduled shift end time arrives, only if at least one task under &ldquo;What did you work on?&rdquo; is checked. Hours round up to whole numbers (e.g. 9h).
                  <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-900" />
                </div>
              </div>
            </div>

            {/* Toggle Switch Button */}
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={autoTimeOut}
                aria-label="Enable Auto Time-Out at Shift End"
                onClick={() => setAutoTimeOut((prev) => !prev)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#C44900] focus:ring-offset-2 ${
                  autoTimeOut ? 'bg-[#C44900]' : 'bg-slate-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                    autoTimeOut ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Toggle Switch Row 2: Local Save and Cloud Sync */}
          <div className="flex items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl border-2 border-slate-200/90 bg-slate-50/70 hover:border-slate-300 transition-colors">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-sans text-sm font-bold text-slate-900">
                  Local Save and Cloud Sync
                </span>

                {/* Active / Disabled badge: Placed directly after label */}
                <span
                  className={`font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full ${
                    offlineSync
                      ? 'bg-orange-50 text-[#C44900] border border-[#C44900]/40'
                      : 'bg-red-50 text-red-600 border border-red-200'
                  }`}
                >
                  {offlineSync ? 'Active' : 'Disabled'}
                </span>

                {/* Info "i" Hover Tooltip */}
                <div className="relative group inline-flex items-center">
                  <button
                    type="button"
                    tabIndex={0}
                    aria-label="What is Local Save and Cloud Sync?"
                    title="Stores your attendance punches locally with 0ms latency for seamless offline attendance, then automatically synchronizes with Supabase cloud when your connection is restored."
                    className="w-5 h-5 rounded-full border border-slate-300 bg-white hover:border-[#C44900] hover:text-[#C44900] text-slate-500 flex items-center justify-center font-mono text-[11px] font-bold cursor-help transition-colors"
                  >
                    i
                  </button>
                  <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-72 max-w-[85vw] p-2.5 bg-slate-900 text-white rounded-xl shadow-xl font-mono text-[10.5px] leading-relaxed opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity z-50">
                    Stores your attendance punches locally with 0ms latency for seamless offline attendance, then automatically synchronizes with Supabase cloud when your connection is restored.
                    <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-900" />
                  </div>
                </div>
              </div>
              <p className="font-mono text-[10.5px] text-slate-500">
                Offline Attendance &amp; Auto-Sync
              </p>
            </div>

            {/* Toggle Switch Button */}
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={offlineSync}
                aria-label="Local Save and Cloud Sync"
                onClick={() => setOfflineSync((prev) => !prev)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#C44900] focus:ring-offset-2 ${
                  offlineSync ? 'bg-[#C44900]' : 'bg-slate-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                    offlineSync ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Toggle Switch Row 3: Desktop Side Railway Navigation */}
          <div className="flex items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl border-2 border-slate-200/90 bg-slate-50/70 hover:border-slate-300 transition-colors">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-sans text-sm font-bold text-slate-900">
                  Desktop Side Railway Navigation
                </span>

                {/* Active / Disabled / Desktop Only badge */}
                <span
                  className={`font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full ${
                    isMobile
                      ? 'bg-slate-200/80 text-slate-600 border border-slate-300'
                      : sideRailNav
                      ? 'bg-orange-50 text-[#C44900] border border-[#C44900]/40'
                      : 'bg-red-50 text-red-600 border border-red-200'
                  }`}
                >
                  {isMobile ? 'Desktop Only' : sideRailNav ? 'Active' : 'Disabled'}
                </span>

                {/* Info "i" Hover Tooltip */}
                <div className="relative group inline-flex items-center">
                  <button
                    type="button"
                    tabIndex={0}
                    aria-label="What is Desktop Side Railway Navigation?"
                    title="Switches the desktop navigation bar from a top header menu into a left-side vertical navigation rail for quick access and multi-tasking."
                    className="w-5 h-5 rounded-full border border-slate-300 bg-white hover:border-[#C44900] hover:text-[#C44900] text-slate-500 flex items-center justify-center font-mono text-[11px] font-bold cursor-help transition-colors"
                  >
                    i
                  </button>
                  <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-72 max-w-[85vw] p-2.5 bg-slate-900 text-white rounded-xl shadow-xl font-mono text-[10.5px] leading-relaxed opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity z-50">
                    Switches the desktop navigation bar from a top header menu into a left-side vertical navigation rail for quick access and multi-tasking. Disabled on mobile viewports.
                    <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-900" />
                  </div>
                </div>
              </div>
              <p className="font-mono text-[11px] text-slate-500">
                {isMobile
                  ? 'Disabled on mobile viewports. This layout feature is only active on desktop screens (≥1024px).'
                  : 'Display navigation menu as a vertical side rail along the left side of the screen on desktop viewports.'}
              </p>
            </div>

            {/* Toggle Switch Button */}
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={!isMobile && sideRailNav}
                aria-label="Desktop Side Railway Navigation"
                disabled={isMobile}
                onClick={handleToggleSideRail}
                className={`relative inline-flex h-7 w-12 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#C44900] focus:ring-offset-2 ${
                  isMobile
                    ? 'opacity-40 cursor-not-allowed bg-slate-300'
                    : sideRailNav
                    ? 'cursor-pointer bg-[#C44900]'
                    : 'cursor-pointer bg-slate-300'
                }`}
                title={isMobile ? 'Desktop Side Railway Navigation is disabled on mobile devices' : undefined}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                    !isMobile && sideRailNav ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Toggle Switch Row 4: Sound Effects & Audio Feedback */}
          <div className="flex items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl border-2 border-slate-200/90 bg-slate-50/70 hover:border-slate-300 transition-colors">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-sans text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                  {soundMuted ? (
                    <VolumeX className="w-4 h-4 text-slate-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-[#C44900]" />
                  )}
                  Sound Effects &amp; Audio Feedback
                </span>

                <span
                  className={`font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full ${
                    !soundMuted
                      ? 'bg-orange-50 text-[#C44900] border border-[#C44900]/40'
                      : 'bg-red-50 text-red-600 border border-red-200'
                  }`}
                >
                  {soundMuted ? 'Muted' : 'Active'}
                </span>

                <div className="relative group inline-flex items-center">
                  <button
                    type="button"
                    tabIndex={0}
                    aria-label="What is Sound Effects and Audio Feedback?"
                    title="Plays subtle synthesized Web Audio feedback on clicks, navigation, punches, edits, and saves. Mute here or directly from the Desktop Side Railway."
                    className="w-5 h-5 rounded-full border border-slate-300 bg-white hover:border-[#C44900] hover:text-[#C44900] text-slate-500 flex items-center justify-center font-mono text-[11px] font-bold cursor-help transition-colors"
                  >
                    i
                  </button>
                  <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-72 max-w-[85vw] p-2.5 bg-slate-900 text-white rounded-xl shadow-xl font-mono text-[10.5px] leading-relaxed opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity z-50">
                    Plays subtle synthesized micro-feedback on clicks, punches, saves, and edits. Synced live with the Mute button on the Desktop Side Railway.
                    <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-900" />
                  </div>
                </div>
              </div>
              <p className="font-mono text-[11px] text-slate-500">
                {soundMuted
                  ? 'All UI sound cues are muted across clicks, saves, and punches.'
                  : 'Subtle tactile audio feedback enabled for buttons, saves, and punches.'}
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={!soundMuted}
                aria-label="Sound Effects & Audio Feedback"
                onClick={handleToggleSoundMuted}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#C44900] focus:ring-offset-2 ${
                  !soundMuted ? 'bg-[#C44900]' : 'bg-slate-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                    !soundMuted ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* SECTION 5: Separate Keyboard Shortcuts Settings Card */}
        <div className="bg-white border-2 border-slate-200/80 rounded-3xl p-5 sm:p-7 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-clash-semibold text-base sm:text-lg font-bold text-slate-900 inline-flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-[#C44900]" />
                Keyboard Shortcuts
              </h3>
              <p className="font-mono text-[10.5px] text-slate-500 uppercase tracking-wider mt-0.5">
                Customizable Quick Actions &amp; Visible UI Keycaps
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetShortcuts}
                className="h-8 px-3 rounded-xl border border-slate-200 bg-white hover:border-[#C44900] hover:text-[#C44900] text-slate-600 font-mono text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                title="Reset shortcuts to defaults"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Defaults
              </button>
            </div>
          </div>

          {/* Master Toggle Row */}
          <div className="flex items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl border-2 border-slate-200/90 bg-slate-50/70 hover:border-slate-300 transition-colors">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-sans text-sm font-bold text-slate-900">
                  Enable Keyboard Shortcuts
                </span>
                <span
                  className={`font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full ${
                    isMobile
                      ? 'bg-slate-200/80 text-slate-600 border border-slate-300'
                      : shortcutsEnabled
                      ? 'bg-orange-50 text-[#C44900] border border-[#C44900]/40'
                      : 'bg-red-50 text-red-600 border border-red-200'
                  }`}
                >
                  {isMobile ? 'Desktop Only' : shortcutsEnabled ? 'Active' : 'Disabled'}
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-500">
                {isMobile
                  ? 'Disabled on mobile and phone viewports. Keyboard shortcuts are active on desktop screens (≥1024px).'
                  : 'Includes Time-In/Out (confirm with second press), Alt+1–8 task toggles, Modal close, and Navigation cycling.'}
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={!isMobile && shortcutsEnabled}
                aria-label="Enable Keyboard Shortcuts"
                disabled={isMobile}
                onClick={handleToggleShortcutsEnabled}
                className={`relative inline-flex h-7 w-12 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#C44900] focus:ring-offset-2 ${
                  isMobile
                    ? 'opacity-40 cursor-not-allowed bg-slate-300'
                    : shortcutsEnabled
                    ? 'cursor-pointer bg-[#C44900]'
                    : 'cursor-pointer bg-slate-300'
                }`}
                title={isMobile ? 'Keyboard shortcuts are disabled on mobile devices' : undefined}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                    !isMobile && shortcutsEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {shortcutNotice && (
            <div
              role="status"
              className="px-3.5 py-2 rounded-xl bg-orange-50 border border-[#C44900]/30 font-mono text-xs font-bold text-[#C44900]"
            >
              {shortcutNotice}
            </div>
          )}

          {/* Customizable Bindings List */}
          <div className={`grid grid-cols-1 md:grid-cols-3 gap-3 ${isMobile ? 'opacity-50 pointer-events-none' : ''}`}>
            {(
              [
                {
                  action: 'punchToggle' as ShortcutAction,
                  label: 'Time-In / Time-Out',
                  hint: 'Opens confirm modal; press again to confirm',
                },
                {
                  action: 'closeModal' as ShortcutAction,
                  label: 'Closing Modal',
                  hint: 'Closes the topmost open dialog',
                },
                {
                  action: 'cycleNav' as ShortcutAction,
                  label: 'Cycle Navigation',
                  hint: 'Steps through dashboard tabs',
                },
              ] as const
            ).map((item) => {
              const isRecording = recordingAction === item.action;
              return (
                <div
                  key={item.action}
                  className={`p-3.5 rounded-2xl border-2 transition-colors flex flex-col justify-between gap-3 ${
                    isRecording
                      ? 'border-[#C44900] bg-orange-50/40'
                      : 'border-slate-200/80 bg-slate-50/50'
                  }`}
                >
                  <div>
                    <span className="font-sans text-xs sm:text-sm font-bold text-slate-900 block">
                      {item.label}
                    </span>
                    <span className="font-mono text-[10.5px] text-slate-500 block mt-0.5">
                      {item.hint}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={isMobile}
                      onClick={() => {
                        if (isMobile) return;
                        playSound('click');
                        setRecordingAction(isRecording ? null : item.action);
                      }}
                      className={`w-full h-9 px-3 rounded-xl font-mono text-xs font-bold border transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                        isRecording
                          ? 'bg-[#C44900] text-white border-[#C44900] animate-pulse'
                          : 'bg-white text-slate-800 border-slate-300 hover:border-[#C44900] hover:text-[#C44900]'
                      }`}
                    >
                      {isRecording ? (
                        <span>Press keys... (Click to cancel)</span>
                      ) : (
                        <kbd className="font-mono text-xs font-bold">
                          {formatShortcutLabel(shortcutConfig[item.action])}
                        </kbd>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Submit Action Button */}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto min-w-[200px] h-12 px-6 rounded-2xl bg-[#C44900] hover:bg-[#9E3B00] text-white font-clash-semibold text-base inline-flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md active:scale-[0.99] disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving Profile...' : savedNotice ? 'Profile Saved ✓' : 'Save Settings'}
          </button>
        </div>
      </form>

      <ConfirmModal
        isOpen={confirmSignOut}
        loading={signingOut}
        variant="danger"
        title="Sign Out"
        description="Are you sure you want to sign out of OJT.SYS? Your saved attendance logs and calendar records will remain safely stored."
        confirmLabel="Sign Out"
        onConfirm={async () => {
          setSigningOut(true);
          await onSignOut();
          setSigningOut(false);
          setConfirmSignOut(false);
        }}
        onCancel={() => setConfirmSignOut(false)}
      />
    </div>
  );
});

export default ProfileTab;
