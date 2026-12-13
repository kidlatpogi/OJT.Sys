'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  CalendarDays,
  Check,
  ClipboardCheck,
  Clock,
  FileText,
  HelpCircle,
  ListChecks,
  LogOut,
  RefreshCw,
  UserCog,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import ShapeGrid from '@/components/ShapeGrid';
import BrandMark from '@/components/BrandMark';
import PunchClockCard from '@/components/dashboard/PunchClockCard';
import InternshipSelector from '@/components/dashboard/InternshipSelector';
import ConfirmModal from '@/components/ConfirmModal';
import ProtectedDeleteModal from '@/components/dashboard/ProtectedDeleteModal';
import { DashboardSkeleton, TabContentSkeleton } from '@/components/dashboard/DashboardSkeleton';
import WhatsNewModal from '@/components/WhatsNewModal';
import ApkUpdateModal from '@/components/ApkUpdateModal';
import {
  AnimatedNumber,
  useElasticOverscroll,
  useSlidingIndicator,
} from '@/lib/ux-motion';

const CalendarTab = dynamic(() => import('@/components/dashboard/CalendarTab'), {
  loading: () => <TabContentSkeleton label="Calendar" />,
});
const LogsTab = dynamic(() => import('@/components/dashboard/LogsTab'), {
  loading: () => <TabContentSkeleton label="Logs" />,
});
const ReportsTab = dynamic(() => import('@/components/dashboard/ReportsTab'), {
  loading: () => <TabContentSkeleton label="Reports" />,
});
const ChecklistTab = dynamic(() => import('@/components/dashboard/ChecklistTab'), {
  loading: () => <TabContentSkeleton label="Checklist" />,
});
const ProfileTab = dynamic(() => import('@/components/dashboard/ProfileTab'), {
  loading: () => <TabContentSkeleton label="Profile" />,
});
const InternshipSetupModal = dynamic(
  () => import('@/components/dashboard/InternshipSetupModal')
);
import { AttendanceLog, CalendarEntry, ChecklistItem, Internship, UserProfile } from '@/types/ojt';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import {
  deleteCalendarEntry,
  fetchCalendarEntries,
  syncCalendarEntryWithLog,
} from '@/lib/calendar-service';
import {
  isSoundMuted,
  playSound,
  setSoundMuted,
  SOUND_MUTED_EVENT,
  SOUND_MUTED_STORAGE_KEY,
} from '@/lib/sound-effects';
import {
  ALT_CHECKLIST_SHORTCUT_EVENT,
  formatShortcutLabel,
  getAltDigitIndex,
  getShortcutConfig,
  handleCloseModalKeydown,
  hasOpenModal,
  isMobileShortcutBlocked,
  isShortcutRecordingActive,
  isShortcutsEnabled,
  isTypingElement,
  matchesShortcut,
  PUNCH_SHORTCUT_EVENT,
  registerShortcutHost,
  useShortcutPreferences,
} from '@/lib/keyboard-shortcuts';
import {
  DEFAULT_DEMO_PROFILE,
  getDemoSession,
  loadDemoLogs,
  loadDemoProfile,
  saveDemoLogs,
  saveDemoProfile,
  setDemoSession,
} from '@/lib/storage';
import {
  createInternshipRecord,
  deleteInternshipRecord,
  fetchUserInternships,
  getInitialDemoInternship,
  isValidUuid,
  loadDemoActiveInternshipId,
  loadDemoInternships,
  loadLocalWorkChecklist,
  saveWorkChecklist,
  setActiveInternshipRecord,
  updateInternshipRecord,
} from '@/lib/internship-service';
import { calculateShiftHours, formatHoursWhole, getTodayDateString } from '@/lib/ojt-calculations';
import {
  enqueueOfflinePunch,
  getLocalAttendanceLogs,
  getOfflineQueue,
  processOfflineQueue,
  removeOfflineQueueItem,
  saveLocalAttendanceLogs,
} from '@/lib/attendance-sync-service';

type TabKey = 'clock' | 'calendar' | 'logs' | 'reports' | 'checklist' | 'profile';

const NAV_ITEMS: { key: TabKey; label: string; icon: React.ReactNode }[] = [
  { key: 'clock', label: 'Clock', icon: <Clock className="w-5 h-5" /> },
  { key: 'calendar', label: 'Calendar', icon: <CalendarDays className="w-5 h-5" /> },
  { key: 'logs', label: 'Logs', icon: <ListChecks className="w-5 h-5" /> },
  { key: 'reports', label: 'Reports', icon: <FileText className="w-5 h-5" /> },
  { key: 'checklist', label: 'Checklist', icon: <ClipboardCheck className="w-5 h-5" /> },
  { key: 'profile', label: 'Profile', icon: <UserCog className="w-5 h-5" /> },
];

export default function DashboardPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>('clock');
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_DEMO_PROFILE);
  const [internships, setInternships] = useState<Internship[]>([]);
  const [activeInternshipId, setActiveInternshipId] = useState<string | null>(null);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [calendarEntries, setCalendarEntries] = useState<CalendarEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'supabase' | 'demo'>('demo');
  const [navLayout, setNavLayout] = useState<'top' | 'rail'>('top');
  const [soundMuted, setSoundMutedState] = useState(false);
  const [showShortcutsGuide, setShowShortcutsGuide] = useState(false);
  const { enabled: shortcutsEnabled, config: shortcutConfig, closeLabel } = useShortcutPreferences();
  const cycleShortcutLabel = formatShortcutLabel(shortcutConfig.cycleNav);
  const punchShortcutLabel = formatShortcutLabel(shortcutConfig.punchToggle);
  const activeTabRef = useRef<TabKey>(activeTab);
  activeTabRef.current = activeTab;
  const calendarEntriesRef = useRef<CalendarEntry[]>([]);
  calendarEntriesRef.current = calendarEntries;

  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const railNavRef = useRef<HTMLDivElement | null>(null);
  const topNavRef = useRef<HTMLElement | null>(null);
  const mobileNavRef = useRef<HTMLDivElement | null>(null);

  useElasticOverscroll(scrollContainerRef);
  const railIndicator = useSlidingIndicator(railNavRef, activeTab, 'y');
  const topIndicator = useSlidingIndicator(topNavRef, activeTab, 'x');
  const mobileIndicator = useSlidingIndicator(mobileNavRef, activeTab, 'x');

  useEffect(() => {
    setSoundMutedState(isSoundMuted());
    const syncSound = () => setSoundMutedState(isSoundMuted());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === SOUND_MUTED_STORAGE_KEY) {
        syncSound();
      }
    };
    window.addEventListener(SOUND_MUTED_EVENT, syncSound);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SOUND_MUTED_EVENT, syncSound);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    const unregisterHost = registerShortcutHost();

    const onKeyDown = (e: KeyboardEvent) => {
      if (isMobileShortcutBlocked()) {
        return;
      }

      if (handleCloseModalKeydown(e)) {
        playSound('click');
        return;
      }

      if (
        !isShortcutsEnabled() ||
        isShortcutRecordingActive() ||
        isTypingElement(e.target)
      ) {
        return;
      }

      const config = getShortcutConfig();

      // Allow Time-In/Time-Out shortcut both to open ConfirmModal AND confirm when already open
      if (matchesShortcut(e, config.punchToggle)) {
        e.preventDefault();
        if (activeTabRef.current !== 'clock' && !hasOpenModal()) {
          playSound('click');
          setActiveTab('clock');
          setTimeout(() => {
            window.dispatchEvent(new Event(PUNCH_SHORTCUT_EVENT));
          }, 0);
        } else {
          window.dispatchEvent(new Event(PUNCH_SHORTCUT_EVENT));
        }
        return;
      }

      if (hasOpenModal()) {
        return;
      }

      if (matchesShortcut(e, config.cycleNav)) {
        e.preventDefault();
        playSound('nav');
        setActiveTab((prev) => {
          const idx = NAV_ITEMS.findIndex((item) => item.key === prev);
          return NAV_ITEMS[(idx + 1) % NAV_ITEMS.length].key;
        });
        return;
      }

      const digitIdx = getAltDigitIndex(e);
      if (digitIdx !== null && activeTabRef.current === 'clock') {
        e.preventDefault();
        window.dispatchEvent(
          new CustomEvent(ALT_CHECKLIST_SHORTCUT_EVENT, { detail: { index: digitIdx } })
        );
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      unregisterHost();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleToggleSoundMuted = useCallback(() => {
    const nextMuted = !soundMuted;
    setSoundMuted(nextMuted);
    setSoundMutedState(nextMuted);
    if (!nextMuted) {
      playSound('click');
    }
  }, [soundMuted]);

  useEffect(() => {
    const updateLayout = () => {
      try {
        const stored = localStorage.getItem('ojt_nav_layout');
        setNavLayout(stored === 'rail' ? 'rail' : 'top');
      } catch {
        setNavLayout('top');
      }
    };
    updateLayout();
    window.addEventListener('ojt_nav_layout_change', updateLayout);
    return () => window.removeEventListener('ojt_nav_layout_change', updateLayout);
  }, []);

  // Offline-first sync states
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const cloudSyncDebounceRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (cloudSyncDebounceRef.current) {
        clearTimeout(cloudSyncDebounceRef.current);
      }
    };
  }, []);

  // Modals for multiple internships
  const [showIncompleteWarning, setShowIncompleteWarning] = useState(false);
  const [showCreateInternshipModal, setShowCreateInternshipModal] = useState(false);
  const [editingInternship, setEditingInternship] = useState<Internship | null>(null);
  const [deletingInternship, setDeletingInternship] = useState<Internship | null>(null);
  const [isDeletingInternship, setIsDeletingInternship] = useState(false);

  // Sign out confirmation modal state for railway navigation
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const supabaseReady = isSupabaseConfigured();

  useEffect(() => {
    const init = async () => {
      if (supabaseReady) {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          router.push('/login');
          return;
        }

        setMode('supabase');

        const { data: profData } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .single();

        let loadedProfile: UserProfile;
        if (profData) {
          loadedProfile = {
            ...DEFAULT_DEMO_PROFILE,
            ...profData,
            email: user.email,
            company_name: profData.company_name || '',
            supervisor_name: profData.supervisor_name || '',
          };
        } else {
          loadedProfile = {
            ...DEFAULT_DEMO_PROFILE,
            id: user.id,
            email: user.email,
            full_name: (user.user_metadata?.full_name as string) || 'OJT Trainee',
            student_id: (user.user_metadata?.student_id as string) || '',
            program: (user.user_metadata?.program as string) || 'BSIT',
            company_name: (user.user_metadata?.company_name as string) || '',
            supervisor_name: (user.user_metadata?.supervisor_name as string) || '',
          };
        }

        // Restore local checklist if empty on remote
        const localChecklist = loadLocalWorkChecklist(user.id);
        if (localChecklist && (!loadedProfile.work_checklist || loadedProfile.work_checklist.length === 0)) {
          loadedProfile.work_checklist = localChecklist;
        }

        setProfile(loadedProfile);

        // Fetch user internships & logs in parallel
        const [userInternships, logRes, calData] = await Promise.all([
          fetchUserInternships(user.id),
          supabase
            .from('attendance_logs')
            .select('*')
            .eq('user_id', user.id)
            .order('date', { ascending: false }),
          fetchCalendarEntries(user.id),
        ]);

        let resolvedInternships = userInternships;
        // If user already has company info but no internship row in database yet, create initial one
        if (resolvedInternships.length === 0 && loadedProfile.company_name?.trim()) {
          const initial = await createInternshipRecord({
            user_id: user.id,
            title: `Internship 1 (${loadedProfile.company_name})`,
            company_name: loadedProfile.company_name,
            branch_department: loadedProfile.branch_department || '',
            supervisor_name: loadedProfile.supervisor_name || '',
            supervisor_position: loadedProfile.supervisor_position || '',
            trainor_name: loadedProfile.trainor_name || '',
            start_date: loadedProfile.start_date || new Date().toISOString().slice(0, 10),
            target_hours: loadedProfile.target_hours || 500,
            daily_start_time: loadedProfile.daily_start_time || '09:00',
            daily_end_time: loadedProfile.daily_end_time || '18:00',
            lunch_break_minutes: loadedProfile.lunch_break_minutes || 0,
            auto_time_out: loadedProfile.auto_time_out !== false,
            academic_term: loadedProfile.academic_term || 'TERM 2 AY 2025 - 2026',
            status: 'active',
          });
          resolvedInternships = [initial];
        }

        setInternships(resolvedInternships);

        // Determine active internship id
        const resolvedActiveId =
          loadedProfile.active_internship_id &&
          resolvedInternships.some((i) => i.id === loadedProfile.active_internship_id)
            ? loadedProfile.active_internship_id
            : resolvedInternships[0]?.id || null;

        setActiveInternshipId(resolvedActiveId);

        // Merge remote logs with local queue and local logs cache so uncommitted punches are NEVER lost
        const remoteLogs = (logRes.data as AttendanceLog[]) || [];
        const localQueue = getOfflineQueue(user.id);
        const localCache = getLocalAttendanceLogs(user.id);

        const logMap = new Map<string, AttendanceLog>();
        // 1. Remote logs are base
        remoteLogs.forEach((l) => logMap.set(l.date, l));

        // 2. Local cache fallback for dates missing in remote
        localCache.forEach((l) => {
          if (!logMap.has(l.date)) {
            logMap.set(l.date, l);
          }
        });

        // 3. Pending offline queue items take precedence (optimistic uncommitted items)
        localQueue.forEach((q) => {
          const existing = logMap.get(q.payload.date);
          logMap.set(q.payload.date, {
            id: q.payload.id || existing?.id || `pending_${q.payload.date}`,
            user_id: user.id,
            internship_id: q.internship_id || existing?.internship_id || null,
            date: q.payload.date,
            time_in: q.payload.time_in !== undefined ? q.payload.time_in : existing?.time_in || null,
            time_out: q.payload.time_out !== undefined ? q.payload.time_out : existing?.time_out || null,
            hours_worked: q.payload.hours_worked !== undefined ? q.payload.hours_worked : existing?.hours_worked || 0,
            tasks_selected: q.payload.tasks_selected || existing?.tasks_selected || [],
            custom_tasks: q.payload.custom_tasks !== undefined ? q.payload.custom_tasks : existing?.custom_tasks || '',
            ai_summary: q.payload.ai_summary !== undefined ? q.payload.ai_summary : existing?.ai_summary || '',
            ai_provider: q.payload.ai_provider || existing?.ai_provider || 'manual',
          });
        });

        const mergedLogs = Array.from(logMap.values()).sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        );

        setLogs(mergedLogs);
        saveLocalAttendanceLogs(user.id, mergedLogs);
        setPendingSyncCount(localQueue.length);
        setCalendarEntries(calData || []);
        setLoading(false);
        return;
      }

      // Demo localStorage fallback
      const session = getDemoSession();
      const loadedProf = loadDemoProfile();
      if (session?.email && loadedProf.email !== session.email) {
        loadedProf.email = session.email;
      }

      const localChecklist = loadLocalWorkChecklist(loadedProf.id);
      if (localChecklist && (!loadedProf.work_checklist || loadedProf.work_checklist.length === 0)) {
        loadedProf.work_checklist = localChecklist;
      }

      setProfile(loadedProf);

      const demoInternships = loadDemoInternships(loadedProf.id);
      setInternships(demoInternships);

      const demoActiveId = loadDemoActiveInternshipId();
      const resolvedActiveId =
        demoActiveId && demoInternships.some((i) => i.id === demoActiveId)
          ? demoActiveId
          : demoInternships[0]?.id || null;

      setActiveInternshipId(resolvedActiveId);

      const [demoLogsData, demoCalData] = await Promise.all([
        Promise.resolve(loadDemoLogs()),
        fetchCalendarEntries(loadedProf.id),
      ]);
      setLogs(demoLogsData);
      setCalendarEntries(demoCalData || []);
      setMode('demo');
      setLoading(false);
    };

    init();
  }, [router, supabaseReady]);

  // Active internship resolution
  const activeInternship = useMemo(
    () => internships.find((i) => i.id === activeInternshipId) || internships[0] || null,
    [internships, activeInternshipId]
  );

  // Effective profile overlay
  const effectiveProfile = useMemo(
    () => ({
      ...profile,
      ...(activeInternship
        ? {
            company_name: activeInternship.company_name,
            branch_department: activeInternship.branch_department,
            supervisor_name: activeInternship.supervisor_name,
            supervisor_position: activeInternship.supervisor_position,
            trainor_name: activeInternship.trainor_name,
            start_date: activeInternship.start_date,
            target_hours: activeInternship.target_hours,
            daily_start_time: activeInternship.daily_start_time,
            daily_end_time: activeInternship.daily_end_time,
            lunch_break_minutes: activeInternship.lunch_break_minutes,
            auto_time_out: activeInternship.auto_time_out,
            document_checklist: activeInternship.document_checklist || profile.document_checklist,
            academic_term: activeInternship.academic_term,
            active_internship_id: activeInternship.id,
          }
        : {}),
    }),
    [profile, activeInternship]
  );

  // Filter logs for active internship (Data Isolation)
  const activeLogs = useMemo(() => {
    if (!activeInternshipId) return logs;
    const firstInternship = internships[0];
    return logs.filter((l) => {
      if (l.internship_id) {
        return l.internship_id === activeInternshipId;
      }
      // If legacy log has no internship_id, treat it as belonging to the first internship
      return firstInternship ? firstInternship.id === activeInternshipId : true;
    });
  }, [logs, activeInternshipId, internships]);

  // Filter calendar entries for active internship
  const activeCalendarEntries = useMemo(() => {
    if (!activeInternshipId) return calendarEntries;
    const firstInternship = internships[0];
    return calendarEntries.filter((e) => {
      if (e.internship_id) {
        return e.internship_id === activeInternshipId;
      }
      return firstInternship ? firstInternship.id === activeInternshipId : true;
    });
  }, [calendarEntries, activeInternshipId, internships]);

  const [currentTime, setCurrentTime] = useState<Date | null>(null);

  useEffect(() => {
    setCurrentTime(new Date());
    // Live ticker every 30 seconds to keep in-progress hours dynamically updated
    const interval = setInterval(() => setCurrentTime(new Date()), 30000);
    return () => clearInterval(interval);
  }, []);

  const todayLog = useMemo(
    () => activeLogs.find((l) => l.date === getTodayDateString()) || null,
    [activeLogs]
  );

  // Dynamic in-progress hours for current shift while timed in
  const liveInProgressHours = useMemo(() => {
    if (!todayLog?.time_in || todayLog?.time_out || !currentTime) return 0;
    return calculateShiftHours(
      todayLog.time_in,
      currentTime.toISOString(),
      effectiveProfile.lunch_break_minutes
    );
  }, [todayLog?.time_in, todayLog?.time_out, currentTime, effectiveProfile.lunch_break_minutes]);

  const totalHoursServed = useMemo(() => {
    const completedHours = activeLogs.reduce((acc, item) => {
      // If item is todayLog without time_out, item.hours_worked is 0
      return Math.round((acc + (Number(item.hours_worked) || 0)) * 100) / 100;
    }, 0);
    return completedHours + liveInProgressHours;
  }, [activeLogs, liveInProgressHours]);

  const progressPct = Math.min(
    100,
    Math.round((totalHoursServed / Math.max(1, effectiveProfile.target_hours || 500)) * 100)
  );

  const isCurrentInternshipIncomplete = useMemo(() => {
    if (!activeInternship) return false;
    return (
      totalHoursServed < (activeInternship.target_hours || 500) &&
      activeInternship.status !== 'completed'
    );
  }, [activeInternship, totalHoursServed]);

  const getInternshipHours = useCallback(
    (internshipId: string) => {
      const firstInternship = internships[0];
      const matched = logs.filter((l) => {
        if (l.internship_id) return l.internship_id === internshipId;
        return firstInternship ? firstInternship.id === internshipId : false;
      });
      const completed = Math.round(matched.reduce((acc, item) => acc + (Number(item.hours_worked) || 0), 0) * 100) / 100;
      const isCurrentlyActive = (activeInternship?.id === internshipId) || (activeInternshipId === internshipId);
      return completed + (isCurrentlyActive ? liveInProgressHours : 0);
    },
    [internships, logs, activeInternship?.id, activeInternshipId, liveInProgressHours]
  );

  const needsOnboarding =
    !loading && (!profile.company_name?.trim() || internships.length === 0);

  const refreshCalendarEntries = useCallback(async () => {
    if (!profile.id) return;
    try {
      const data = await fetchCalendarEntries(profile.id);
      setCalendarEntries(data || []);
    } catch (e) {
      console.error('Failed to refresh calendar entries:', e);
    }
  }, [profile.id]);

  const triggerCloudSync = useCallback(async () => {
    if (!profile.id || mode !== 'supabase') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      return;
    }
    setIsSyncing(true);
    try {
      const supabase = createClient();
      await processOfflineQueue(profile.id, supabase, (syncedLog) => {
        setLogs((prev) => {
          const filtered = prev.filter((l) => l.date !== syncedLog.date);
          const updated = [syncedLog, ...filtered];
          saveLocalAttendanceLogs(profile.id, updated);
          saveDemoLogs(updated);
          return updated;
        });
      });
      const remaining = getOfflineQueue(profile.id).length;
      setPendingSyncCount(remaining);
      refreshCalendarEntries();
    } catch (err) {
      console.error('Error during cloud sync sweep:', err);
    } finally {
      setIsSyncing(false);
    }
  }, [profile.id, mode, refreshCalendarEntries]);

  // Network online / offline event listeners & periodic 30s background sync sweep
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      triggerCloudSync();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Initial pending sync count check
    if (profile.id) {
      setPendingSyncCount(getOfflineQueue(profile.id).length);
    }

    // Periodic 30s sweep for pending items
    const interval = setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine && profile.id) {
        if (getOfflineQueue(profile.id).length > 0) {
          triggerCloudSync();
        }
      }
    }, 30000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, [profile.id, triggerCloudSync]);

  const handleSelectInternship = useCallback(
    async (internshipId: string) => {
      setActiveInternshipId(internshipId);
      setProfile((prev) => ({ ...prev, active_internship_id: internshipId }));
      await setActiveInternshipRecord(profile.id, internshipId, mode === 'demo');
    },
    [profile.id, mode]
  );

  const handleRequestAddInternship = () => {
    if (isCurrentInternshipIncomplete) {
      setShowIncompleteWarning(true);
    } else {
      setShowCreateInternshipModal(true);
    }
  };

  const handleCreateInternship = async (newInternshipData: Partial<Internship>) => {
    const created = await createInternshipRecord(
      {
        ...newInternshipData,
        user_id: profile.id,
        title: newInternshipData.title || `Internship ${internships.length + 1}`,
        company_name: newInternshipData.company_name || '',
      },
      mode === 'demo'
    );

    setInternships((prev) => [...prev, created]);
    setActiveInternshipId(created.id);
    setProfile((prev) => ({
      ...prev,
      active_internship_id: created.id,
    }));
    setShowCreateInternshipModal(false);
  };

  const handleUpdateInternship = async (updatedData: Partial<Internship>) => {
    if (!editingInternship) return;
    const res = await updateInternshipRecord(
      editingInternship.id,
      profile.id,
      updatedData,
      mode === 'demo'
    );
    if (res) {
      setInternships((prev) =>
        prev.map((i) => (i.id === editingInternship.id ? res : i))
      );
      if (activeInternshipId === editingInternship.id) {
        setProfile((prev) => ({
          ...prev,
          company_name: res.company_name,
          branch_department: res.branch_department,
          supervisor_name: res.supervisor_name,
          supervisor_position: res.supervisor_position,
          trainor_name: res.trainor_name,
          target_hours: res.target_hours,
          daily_start_time: res.daily_start_time,
          daily_end_time: res.daily_end_time,
          lunch_break_minutes: res.lunch_break_minutes,
        }));
      }
    }
    setEditingInternship(null);
  };

  const handleConfirmedDeleteInternship = async (_password: string) => {
    if (!deletingInternship) return;
    setIsDeletingInternship(true);
    const targetId = deletingInternship.id;
    try {
      await deleteInternshipRecord(targetId, profile.id, mode === 'demo');

      const remaining = internships.filter((i) => i.id !== targetId);
      setInternships(remaining);

      // Cascade delete logs associated with this internship
      const remainingLogs = logs.filter((l) =>
        l.internship_id ? l.internship_id !== targetId : targetId !== internships[0]?.id
      );
      setLogs(remainingLogs);
      if (mode === 'demo') {
        saveDemoLogs(remainingLogs);
      }

      // Cascade delete calendar entries associated with this internship
      const remainingCalEntries = calendarEntries.filter((e) =>
        e.internship_id ? e.internship_id !== targetId : targetId !== internships[0]?.id
      );
      setCalendarEntries(remainingCalEntries);

      // Active selection switching
      if (activeInternshipId === targetId) {
        if (remaining.length > 0) {
          const nextActive = remaining[0].id;
          setActiveInternshipId(nextActive);
          setProfile((prev) => ({
            ...prev,
            active_internship_id: nextActive,
            company_name: remaining[0].company_name,
            branch_department: remaining[0].branch_department,
            supervisor_name: remaining[0].supervisor_name,
            supervisor_position: remaining[0].supervisor_position,
            trainor_name: remaining[0].trainor_name,
            target_hours: remaining[0].target_hours,
            daily_start_time: remaining[0].daily_start_time,
            daily_end_time: remaining[0].daily_end_time,
            lunch_break_minutes: remaining[0].lunch_break_minutes,
          }));
          await setActiveInternshipRecord(profile.id, nextActive, mode === 'demo');
        } else {
          setActiveInternshipId(null);
          setProfile((prev) => ({
            ...prev,
            active_internship_id: null,
            company_name: '',
          }));
        }
      }
      setDeletingInternship(null);
    } finally {
      setIsDeletingInternship(false);
    }
  };

  const handleUpdateChecklist = useCallback(
    async (items: ChecklistItem[]) => {
      setProfile((prev) => ({ ...prev, work_checklist: items }));
      await saveWorkChecklist(profile.id, items, mode === 'demo');
    },
    [profile.id, mode]
  );

  const handleSaveLog = useCallback(
    async (
      payload: Omit<AttendanceLog, 'id' | 'user_id'> & { id?: string; originalDate?: string }
    ) => {
      const currentInternshipId = activeInternship?.id || activeInternshipId || null;
      const validInternshipUuid = isValidUuid(currentInternshipId) ? currentInternshipId : null;

      // 1. Optimistic Local Record Creation
      const optimisticLog: AttendanceLog = {
        id: payload.id || `local-log-${Date.now()}`,
        user_id: profile.id,
        internship_id: validInternshipUuid,
        date: payload.date,
        time_in: payload.time_in,
        time_out: payload.time_out,
        hours_worked: payload.hours_worked,
        tasks_selected: payload.tasks_selected || [],
        custom_tasks: payload.custom_tasks || '',
        ai_summary: payload.ai_summary || '',
        ai_provider: payload.ai_provider || 'manual',
      };

      // 2. Immediate React State & Local Storage Update (0ms UI latency)
      setLogs((prev) => {
        const filtered = prev.filter(
          (l) => l.date !== payload.date && (!payload.originalDate || l.date !== payload.originalDate)
        );
        const updated = [optimisticLog, ...filtered];
        saveLocalAttendanceLogs(profile.id, updated);
        saveDemoLogs(updated);
        return updated;
      });

      try {
        const syncedEntries = await syncCalendarEntryWithLog({
          userId: profile.id,
          date: payload.date,
          originalDate: payload.originalDate,
          description: payload.ai_summary || payload.custom_tasks || '',
          internshipId: validInternshipUuid,
          mode,
          currentEntries: calendarEntriesRef.current,
        });
        setCalendarEntries(syncedEntries);
      } catch (syncCalErr) {
        console.warn('Failed to sync calendar entry with saved log:', syncCalErr);
        refreshCalendarEntries();
      }

      if (mode === 'supabase') {
        // 3. Queue item for cloud sync
        enqueueOfflinePunch(profile.id, {
          user_id: profile.id,
          internship_id: validInternshipUuid,
          action: payload.time_out ? 'time-out' : 'time-in',
          payload: {
            id: optimisticLog.id,
            date: payload.date,
            time_in: payload.time_in,
            time_out: payload.time_out,
            hours_worked: payload.hours_worked,
            tasks_selected: payload.tasks_selected || [],
            custom_tasks: payload.custom_tasks || '',
            ai_summary: payload.ai_summary || '',
            ai_provider: payload.ai_provider || 'manual',
            originalDate: payload.originalDate,
          },
        });
        setPendingSyncCount(getOfflineQueue(profile.id).length);

        // 4. If online, trigger debounced background sync (1000ms)
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          if (cloudSyncDebounceRef.current) {
            clearTimeout(cloudSyncDebounceRef.current);
          }
          cloudSyncDebounceRef.current = setTimeout(() => {
            triggerCloudSync();
          }, 1000);
        }
      }
    },
    [activeInternship?.id, activeInternshipId, profile.id, mode, refreshCalendarEntries, triggerCloudSync]
  );

  const handleDeleteLog = useCallback(
    async (id: string) => {
      const targetLog = logs.find((l) => l.id === id);
      if (targetLog && profile.id) {
        const calEntry = calendarEntries.find((e) => e.date === targetLog.date);
        try {
          await deleteCalendarEntry(profile.id, targetLog.date, calEntry?.image_url);
          setCalendarEntries((prev) => prev.filter((e) => e.date !== targetLog.date));
        } catch (calErr) {
          console.error('Failed to delete calendar entry on log deletion:', calErr);
        }
      }

      if (mode === 'supabase') {
        const supabase = createClient();
        if (isValidUuid(id)) {
          await supabase.from('attendance_logs').delete().eq('id', id);
        } else if (targetLog?.date && profile.id) {
          await supabase.from('attendance_logs').delete().match({ user_id: profile.id, date: targetLog.date });
        }
        setLogs((prev) => {
          const updated = prev.filter((l) => l.id !== id && l.date !== targetLog?.date);
          saveLocalAttendanceLogs(profile.id, updated);
          saveDemoLogs(updated);
          return updated;
        });

        // Clear any pending offline punch for this deleted log
        if (profile.id && targetLog?.date) {
          const queue = getOfflineQueue(profile.id);
          const queueItem = queue.find((q) => q.payload.date === targetLog.date);
          if (queueItem) {
            removeOfflineQueueItem(profile.id, queueItem.id);
            setPendingSyncCount(getOfflineQueue(profile.id).length);
          }
        }
        return;
      }

      setLogs((prev) => {
        const updated = prev.filter((l) => l.id !== id);
        saveLocalAttendanceLogs(profile.id, updated);
        saveDemoLogs(updated);
        return updated;
      });
    },
    [logs, profile.id, calendarEntries, mode]
  );

  const handleSaveProfile = useCallback(
    async (updated: UserProfile) => {
      setProfile(updated);
      if (typeof window !== 'undefined' && updated.id) {
        localStorage.setItem(
          'ojt_offline_sync_enabled_' + updated.id,
          String(updated.offline_sync !== false)
        );
      }

      // Also synchronize current active internship record
      if (activeInternshipId) {
        const internshipUpdates = {
          company_name: updated.company_name,
          branch_department: updated.branch_department,
          supervisor_name: updated.supervisor_name,
          supervisor_position: updated.supervisor_position,
          trainor_name: updated.trainor_name,
          start_date: updated.start_date || new Date().toISOString().slice(0, 10),
          target_hours: updated.target_hours,
          daily_start_time: updated.daily_start_time,
          daily_end_time: updated.daily_end_time,
          lunch_break_minutes: updated.lunch_break_minutes,
          auto_time_out: updated.auto_time_out !== false,
          academic_term: updated.academic_term,
        };
        await updateInternshipRecord(
          activeInternshipId,
          updated.id,
          internshipUpdates,
          mode === 'demo'
        );
        setInternships((prev) =>
          prev.map((i) => (i.id === activeInternshipId ? { ...i, ...internshipUpdates } : i))
        );
      } else if (updated.company_name?.trim()) {
        // Create first internship if none existed
        const created = await createInternshipRecord(
          {
            user_id: updated.id,
            title: `Internship 1 (${updated.company_name})`,
            company_name: updated.company_name,
            branch_department: updated.branch_department,
            supervisor_name: updated.supervisor_name,
            supervisor_position: updated.supervisor_position,
            trainor_name: updated.trainor_name,
            start_date: updated.start_date,
            target_hours: updated.target_hours,
            daily_start_time: updated.daily_start_time,
            daily_end_time: updated.daily_end_time,
            lunch_break_minutes: updated.lunch_break_minutes,
            auto_time_out: updated.auto_time_out !== false,
            academic_term: updated.academic_term,
            status: 'active',
          },
          mode === 'demo'
        );
        setInternships([created]);
        setActiveInternshipId(created.id);
      }

      if (mode === 'supabase' && isValidUuid(updated.id)) {
        const supabase = createClient();
        const baseRecord: Record<string, any> = {
          id: updated.id,
          full_name: updated.full_name,
          student_id: updated.student_id,
          program: updated.program,
          company_name: updated.company_name,
          branch_department: updated.branch_department,
          supervisor_name: updated.supervisor_name,
          supervisor_position: updated.supervisor_position,
          trainor_name: updated.trainor_name,
          start_date: updated.start_date || null,
          target_hours: updated.target_hours,
          daily_start_time: updated.daily_start_time,
          daily_end_time: updated.daily_end_time,
          lunch_break_minutes: updated.lunch_break_minutes,
          academic_term: updated.academic_term,
        };

        const targetInternshipId = activeInternshipId || updated.active_internship_id;
        if (targetInternshipId && isValidUuid(targetInternshipId)) {
          baseRecord.active_internship_id = targetInternshipId;
        }

        let { error } = await supabase.from('profiles').upsert({
          ...baseRecord,
          auto_time_out: updated.auto_time_out !== false,
          offline_sync: updated.offline_sync !== false,
        });

        if (error) {
          // Fallback: strip optional columns if schema migration hasn't been applied yet
          const safeRecord = { ...baseRecord };
          delete safeRecord.active_internship_id;
          delete safeRecord.auto_time_out;
          delete (safeRecord as any).offline_sync;
          await supabase.from('profiles').upsert(safeRecord);
        }
        return;
      }
      saveDemoProfile(updated);
    },
    [activeInternshipId, mode]
  );

  const handleSignOut = useCallback(async () => {
    if (mode === 'supabase') {
      const supabase = createClient();
      await supabase.auth.signOut();
    } else {
      setDemoSession(null);
    }
    router.push('/login');
  }, [mode, router]);

  return (
    <div
      className={`relative min-h-[100dvh] pb-36 sm:pb-12 lg:pb-6 pb-[calc(env(safe-area-inset-bottom)+7.5rem)] lg:pb-6 ${
        navLayout === 'rail' ? 'lg:flex' : ''
      }`}
    >
      <div className="no-print">
        <ShapeGrid />
      </div>

      {/* Desktop Left Side Navigation Rail */}
      {navLayout === 'rail' && (
        <aside className="no-print hidden lg:flex flex-col fixed left-0 top-0 bottom-0 w-64 bg-white/95 backdrop-blur-md border-r border-slate-200/90 h-screen p-4 justify-between z-30 select-none shadow-xs">
          <div className="flex-1 min-h-0 flex flex-col space-y-4">
            {/* Brand Wordmark Only (OJT.SYS) */}
            <div className="px-1 py-1 shrink-0 flex items-center justify-between gap-2">
              <BrandMark href="/dashboard" showIcon={false} onClick={() => setActiveTab('clock')} />
              {shortcutsEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    playSound('click');
                    setShowShortcutsGuide((prev) => !prev);
                  }}
                  aria-label="Keyboard Shortcuts Cheat Sheet"
                  title="Keyboard Shortcuts"
                  className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:border-[#C44900] hover:text-[#C44900] text-slate-400 inline-flex items-center justify-center cursor-pointer transition-colors"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Navigation items (scrollable if viewport height is small) */}
            <nav className="flex-1 overflow-y-auto no-scrollbar space-y-1.5 pt-1" aria-label="Side rail navigation">
              <div ref={railNavRef} className="relative space-y-1.5">
                <div
                  aria-hidden="true"
                  style={railIndicator}
                  className="pointer-events-none absolute rounded-2xl bg-[#C44900] shadow-xs transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] z-0"
                />
                {NAV_ITEMS.map((item) => {
                  const isActive = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      data-tab-key={item.key}
                      type="button"
                      onClick={() => {
                        playSound('nav');
                        setActiveTab(item.key);
                      }}
                      className={`relative z-10 w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl font-mono text-xs font-bold transition-colors cursor-pointer ${
                        isActive
                          ? 'text-white'
                          : 'text-slate-600 hover:text-black hover:bg-slate-100/70'
                      }`}
                      title={item.label}
                    >
                      <span className="shrink-0">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Sound Toggle Switch directly below Profile */}
              <div className="pt-2 mt-2 border-t border-slate-100">
                <div className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-slate-50/80 border border-slate-200/80">
                  <span className="inline-flex items-center gap-2.5 font-mono text-xs font-bold text-slate-700">
                    {soundMuted ? (
                      <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-[#C44900] shrink-0" />
                    )}
                    <span>Sound</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={!soundMuted}
                    aria-label={soundMuted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
                    onClick={handleToggleSoundMuted}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#C44900] focus:ring-offset-1 ${
                      !soundMuted ? 'bg-[#C44900]' : 'bg-slate-300'
                    }`}
                    title={soundMuted ? 'Sound muted (click to unmute)' : 'Sound on (click to mute)'}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                        !soundMuted ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </nav>
          </div>

          {/* Bottom rail: Active Program (above hr) & user info, status & Sign Out */}
          <div className="shrink-0 pt-3 relative space-y-3">
            {/* Internship Programs Switcher - placed directly above the hr of the name */}
            {internships.length > 0 && (
              <div className="relative">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-400 font-bold mb-1.5 px-1">
                  Active Program
                </span>
                <InternshipSelector
                  internships={internships}
                  activeInternshipId={activeInternshipId}
                  onSelectInternship={handleSelectInternship}
                  onAddNewInternship={handleRequestAddInternship}
                  onEditInternship={(i) => setEditingInternship(i)}
                  onDeleteInternship={(i) => setDeletingInternship(i)}
                  getInternshipHours={getInternshipHours}
                  variant="railway"
                />
              </div>
            )}

            {/* Bottom rail user info, status & Sign Out */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              {!isOnline ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-700 font-mono text-[10px] font-bold w-full justify-start">
                  <WifiOff className="w-3 h-3 text-amber-600 shrink-0" />
                  <span>Offline</span>
                </span>
              ) : isSyncing ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-700 font-mono text-[10px] font-bold w-full justify-start">
                  <RefreshCw className="w-3 h-3 text-blue-600 animate-spin shrink-0" />
                  <span>Syncing...</span>
                </span>
              ) : null}

              <div className="px-1">
                <span className="text-[10.5px] font-mono text-slate-400 block truncate font-medium">
                  {effectiveProfile.full_name}
                </span>
                {effectiveProfile.company_name && (
                  <span className="text-[10px] font-mono text-slate-400 block truncate">
                    {effectiveProfile.company_name}
                  </span>
                )}
              </div>

              {/* Dedicated Railway Sign Out Button */}
              <button
                type="button"
                onClick={() => {
                  playSound('click');
                  setShowSignOutConfirm(true);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl font-mono text-xs font-bold text-slate-600 hover:text-red-600 hover:bg-red-50 border border-slate-200/80 hover:border-red-200 transition-colors cursor-pointer"
                title="Sign Out"
              >
                <LogOut className="w-4 h-4 text-slate-400 shrink-0" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Main Content Area */}
      <div className={`flex-1 min-w-0 ${navLayout === 'rail' ? 'lg:pl-64' : ''}`}>
        {/* Top Sticky Header (shown when top nav layout is selected) */}
        {navLayout === 'top' && (
          <header className="no-print hidden sm:block sticky top-0 z-30 bg-[#f8f8f8]/90 backdrop-blur-md border-b border-slate-200/80 px-4 py-3 safe-top">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <BrandMark href="/dashboard" showIcon={false} onClick={() => setActiveTab('clock')} />
                {internships.length > 0 && (
                  <div className="hidden sm:flex items-center border-l border-slate-200 pl-3">
                    <InternshipSelector
                      internships={internships}
                      activeInternshipId={activeInternshipId}
                      onSelectInternship={handleSelectInternship}
                      onAddNewInternship={handleRequestAddInternship}
                      onEditInternship={(i) => setEditingInternship(i)}
                      onDeleteInternship={(i) => setDeletingInternship(i)}
                      getInternshipHours={getInternshipHours}
                      variant="header"
                    />
                  </div>
                )}
              </div>

              {/* Desktop Navigation Pills (shown when top nav layout is selected) */}
              <div className="hidden sm:flex items-center gap-3">
                {!isOnline ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-700 font-mono text-[10px] font-bold">
                    <WifiOff className="w-3 h-3 text-amber-600" />
                    <span>Offline</span>
                  </span>
                ) : isSyncing ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-700 font-mono text-[10px] font-bold">
                    <RefreshCw className="w-3 h-3 text-blue-600 animate-spin" />
                    <span>Syncing...</span>
                  </span>
                ) : null}

                <nav
                  ref={topNavRef}
                  className="relative flex items-center gap-1 bg-white border border-slate-200 rounded-2xl p-1 shadow-xs"
                >
                  <div
                    aria-hidden="true"
                    style={topIndicator}
                    className="pointer-events-none absolute rounded-xl bg-[#C44900] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] z-0"
                  />
                  {NAV_ITEMS.map((item) => (
                    <button
                      key={item.key}
                      data-tab-key={item.key}
                      type="button"
                      onClick={() => {
                        playSound('nav');
                        setActiveTab(item.key);
                      }}
                      className={`relative z-10 px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        activeTab === item.key
                          ? 'text-white'
                          : 'text-slate-600 hover:text-black'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </nav>
                {shortcutsEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      playSound('click');
                      setShowShortcutsGuide((prev) => !prev);
                    }}
                    aria-label="Keyboard Shortcuts Cheat Sheet"
                    title="Keyboard Shortcuts"
                    className="hidden lg:inline-flex w-8 h-8 rounded-xl border border-slate-200 bg-white hover:border-[#C44900] hover:text-[#C44900] text-slate-500 items-center justify-center cursor-pointer transition-colors shadow-xs"
                  >
                    <HelpCircle className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </header>
        )}

      {/* Main Content */}
      <main
        ref={scrollContainerRef}
        className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-6 space-y-5"
      >
        {/* Mobile Program Switcher (shown on mobile since header is hidden per R1) */}
        {internships.length > 0 && (
          <div className="sm:hidden">
            <InternshipSelector
              internships={internships}
              activeInternshipId={activeInternshipId}
              onSelectInternship={handleSelectInternship}
              onAddNewInternship={handleRequestAddInternship}
              onEditInternship={(i) => setEditingInternship(i)}
              onDeleteInternship={(i) => setDeletingInternship(i)}
              getInternshipHours={getInternshipHours}
              variant="mobile-strip"
            />
          </div>
        )}

        {/* Announcement / What's New Dialog (dismissable modal, 1-time display) */}
        <WhatsNewModal />
        <ApkUpdateModal />

        {/* Compact Cumulative OJT Hours Progress Strip */}
        <section className="no-print bg-white border-2 border-slate-200/80 rounded-2xl sm:rounded-3xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400 font-bold truncate">
                {effectiveProfile.full_name}
                {effectiveProfile.company_name ? ` · ${effectiveProfile.company_name}` : ''}
              </p>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="font-clash-semibold text-2xl sm:text-3xl font-bold text-[#C44900]">
                  <AnimatedNumber value={totalHoursServed} suffix="h" />
                </span>
                <span className="font-mono text-xs text-slate-500">
                  / {effectiveProfile.target_hours}h ({progressPct}%)
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Offline / Syncing / Synced Status Badge */}
              {!isOnline ? (
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-700 font-mono text-[10px] font-bold"
                  title="You are currently offline. Punches are saved locally and will sync when connection returns."
                >
                  <WifiOff className="w-3 h-3 text-amber-600" />
                  <span>Offline{pendingSyncCount > 0 ? ` (${pendingSyncCount} saved)` : ''}</span>
                </span>
              ) : isSyncing ? (
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-700 font-mono text-[10px] font-bold"
                  title="Syncing attendance with cloud..."
                >
                  <RefreshCw className="w-3 h-3 text-blue-600 animate-spin" />
                  <span>Syncing{pendingSyncCount > 0 ? ` (${pendingSyncCount})` : ''}...</span>
                </span>
              ) : pendingSyncCount > 0 ? (
                <button
                  type="button"
                  onClick={triggerCloudSync}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-50 border border-orange-200 text-[#C44900] font-mono text-[10px] font-bold hover:bg-orange-100 transition-colors cursor-pointer"
                  title="Click to sync pending punches"
                >
                  <RefreshCw className="w-3 h-3 text-[#C44900]" />
                  <span>{pendingSyncCount} pending sync</span>
                </button>
              ) : (
                <span
                  className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-slate-400 font-mono text-[10px]"
                  title="All logs synchronized with cloud"
                >
                  <Check className="w-3 h-3 text-emerald-500" />
                  <span>Synced</span>
                </span>
              )}

              {todayLog?.time_in && !todayLog?.time_out && liveInProgressHours > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-50 border border-orange-200 text-[#C44900] font-mono text-[10px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#C44900] animate-pulse" />
                  +{liveInProgressHours}h active
                </span>
              )}
              <span className="font-mono text-[11px] px-3 py-1.5 rounded-full bg-slate-100 text-slate-700 font-semibold shrink-0">
                {Math.max(0, effectiveProfile.target_hours - totalHoursServed)}h left
              </span>
            </div>
          </div>

          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden mt-3">
            <div
              className="h-full bg-[#C44900] rounded-full transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </section>

        {loading ? (
          <DashboardSkeleton />
        ) : (
          <>
            <div className={activeTab === 'clock' ? 'block' : 'hidden'}>
              <PunchClockCard
                profile={effectiveProfile}
                todayLog={todayLog}
                onSaveLog={handleSaveLog}
                onCalendarUpdated={refreshCalendarEntries}
                onUpdateChecklist={handleUpdateChecklist}
                isOnline={isOnline}
                pendingSyncCount={pendingSyncCount}
                isSyncing={isSyncing}
              />
            </div>
            {activeTab === 'calendar' && (
              <CalendarTab
                profile={effectiveProfile}
                logs={activeLogs}
                calendarEntries={activeCalendarEntries}
                onCalendarUpdated={refreshCalendarEntries}
                onSaveLog={handleSaveLog}
                mode={mode}
              />
            )}
            {activeTab === 'logs' && (
              <LogsTab
                profile={effectiveProfile}
                logs={activeLogs}
                calendarEntries={activeCalendarEntries}
                onSaveLog={handleSaveLog}
                onDeleteLog={handleDeleteLog}
                onCalendarUpdated={(updated) => {
                  if (updated) {
                    setCalendarEntries(updated);
                  } else {
                    refreshCalendarEntries();
                  }
                }}
                mode={mode}
              />
            )}
            {activeTab === 'reports' && (
              <ReportsTab profile={effectiveProfile} logs={activeLogs} />
            )}
            {activeTab === 'checklist' && <ChecklistTab userId={effectiveProfile.id} />}
            {activeTab === 'profile' && (
              <ProfileTab
                profile={effectiveProfile}
                onSaveProfile={handleSaveProfile}
                onSignOut={handleSignOut}
                navLayout={navLayout}
              />
            )}
          </>
        )}
      </main>

      {/* First-Time Onboarding Modal (Step 2 shown after signup & first sign-in) */}
      {needsOnboarding && (
        <InternshipSetupModal
          profile={effectiveProfile}
          onComplete={handleSaveProfile}
        />
      )}

      {/* Warning Dialog when creating new internship while current is incomplete */}
      <ConfirmModal
        isOpen={showIncompleteWarning}
        title="Current Internship Incomplete"
        description={`You have completed only ${totalHoursServed} of ${effectiveProfile.target_hours} required hours (${Math.max(0, effectiveProfile.target_hours - totalHoursServed)}h remaining) for "${activeInternship?.title || effectiveProfile.company_name}". Are you sure you want to create a new internship record now?`}
        confirmLabel="Proceed to Create"
        cancelLabel="Stay on Current"
        variant="primary"
        onConfirm={() => {
          setShowIncompleteWarning(false);
          setShowCreateInternshipModal(true);
        }}
        onCancel={() => setShowIncompleteWarning(false)}
      />

      {/* Modal for Creating a New Internship Program */}
      {showCreateInternshipModal && (
        <InternshipSetupModal
          mode="create"
          defaultTitle={`Internship ${internships.length + 1}`}
          profile={effectiveProfile}
          onCreateInternship={handleCreateInternship}
          onClose={() => setShowCreateInternshipModal(false)}
        />
      )}

      {/* Modal for Editing an Internship Program */}
      {editingInternship && (
        <InternshipSetupModal
          mode="edit"
          initialData={editingInternship}
          profile={effectiveProfile}
          onUpdateInternship={handleUpdateInternship}
          onClose={() => setEditingInternship(null)}
        />
      )}

      {/* Modal for Password-Protected Internship Deletion */}
      <ProtectedDeleteModal
        isOpen={deletingInternship !== null}
        title="Delete Internship Program"
        targetLabel="Target Program:"
        targetValue={
          deletingInternship
            ? `${deletingInternship.title} (${deletingInternship.company_name})`
            : ''
        }
        description="Deleting this internship program will permanently delete all associated attendance logs and calendar entries. This action cannot be undone. Please confirm your identity with your account password."
        userEmail={profile.email}
        loading={isDeletingInternship}
        onConfirm={handleConfirmedDeleteInternship}
        onCancel={() => setDeletingInternship(null)}
      />

      {/* Modal for Railway Sign Out Confirmation */}
      <ConfirmModal
        isOpen={showSignOutConfirm}
        loading={isSigningOut}
        variant="danger"
        title="Sign Out"
        description="Are you sure you want to sign out of OJT.SYS? Your saved attendance logs and calendar records will remain safely stored."
        confirmLabel="Sign Out"
        onConfirm={async () => {
          setIsSigningOut(true);
          await handleSignOut();
          setIsSigningOut(false);
          setShowSignOutConfirm(false);
        }}
        onCancel={() => setShowSignOutConfirm(false)}
      />
      </div>

      {/* Desktop Keyboard Shortcuts Cheat-Sheet Popover */}
      {showShortcutsGuide && shortcutsEnabled && (
        <div
          role="dialog"
          aria-label="Keyboard Shortcuts"
          onClick={() => setShowShortcutsGuide(false)}
          className="hidden lg:flex fixed inset-0 z-[95] items-end justify-end p-6 bg-black/15"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-80 bg-white border-2 border-slate-200 rounded-3xl p-5 shadow-2xl space-y-3 animate-in fade-in-0 zoom-in-95 duration-150"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="font-clash-semibold text-sm font-bold text-slate-900">
                Keyboard Shortcuts
              </span>
              <button
                type="button"
                onClick={() => setShowShortcutsGuide(false)}
                className="text-xs font-mono text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="space-y-2 text-xs font-mono">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Time-In / Out &amp; Confirm</span>
                <kbd className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-300 font-bold text-slate-800">
                  {punchShortcutLabel}
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Toggle Tasks 1–8</span>
                <kbd className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-300 font-bold text-slate-800">
                  Alt+1–8
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Cycle Navigation</span>
                <kbd className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-300 font-bold text-slate-800">
                  {cycleShortcutLabel}
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Close Modal</span>
                <kbd className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-300 font-bold text-slate-800">
                  {closeLabel}
                </kbd>
              </div>
            </div>
            <p className="text-[10.5px] font-mono text-slate-400 pt-1 border-t border-slate-100">
              Customize or disable anytime in Profile → Keyboard Shortcuts.
            </p>
          </div>
        </div>
      )}

      {/* Mobile Sticky Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print sm:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1.5 pt-2 pb-1 safe-bottom"
      >
        <div ref={mobileNavRef} className="relative grid grid-cols-6 gap-0.5 max-w-lg mx-auto">
          <div
            aria-hidden="true"
            style={mobileIndicator}
            className="pointer-events-none absolute rounded-xl bg-[#C44900]/10 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] z-0"
          />
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                data-tab-key={item.key}
                type="button"
                onClick={() => {
                  playSound('nav');
                  setActiveTab(item.key);
                }}
                className={`relative z-10 py-1.5 px-0.5 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  active ? 'text-[#C44900]' : 'text-slate-500'
                }`}
              >
                {item.icon}
                <span className="font-mono text-[8.5px] sm:text-[9.5px] font-bold uppercase tracking-tight truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
