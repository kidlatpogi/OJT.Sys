import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import type { CalendarEntry } from '@/types/ojt';
import { isValidUuid } from '@/lib/internship-service';

const CALENDAR_STORAGE_BUCKET = 'calendar-images';
export const DEMO_CALENDAR_KEY = 'ojt_demo_calendar_entries_v1';
export const LOCAL_CALENDAR_PREFIX = 'ojt_local_calendar_entries_';

function getDemoCalendarEntries(): CalendarEntry[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(DEMO_CALENDAR_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('Failed to parse demo calendar entries cache:', err);
    return [];
  }
}

function saveDemoCalendarEntries(entries: CalendarEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(DEMO_CALENDAR_KEY, JSON.stringify(entries));
  } catch (err) {
    console.warn('LocalStorage quota warning for calendar entries:', err);
  }
}

export function getLocalCalendarEntries(userId: string): CalendarEntry[] {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    const raw = localStorage.getItem(`${LOCAL_CALENDAR_PREFIX}${userId}`);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch (err) {
    console.warn('Failed to parse local calendar entries cache:', err);
    return [];
  }
}

export function saveLocalCalendarEntries(userId: string, entries: CalendarEntry[]): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    localStorage.setItem(`${LOCAL_CALENDAR_PREFIX}${userId}`, JSON.stringify(entries));
  } catch (err) {
    console.warn('Failed to persist local calendar entries cache:', err);
  }
}

function isAuthError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const status = Number(error.status || 0);
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST301' ||
    status === 401 ||
    msg.includes('401') ||
    msg.includes('jwt') ||
    msg.includes('unauthorized') ||
    msg.includes('token expired')
  );
}

/**
 * Client-side canvas image compressor.
 * Downscales images to max 1600px width/height and compresses to 0.85 JPEG quality.
 */
export async function compressImage(file: File): Promise<Blob> {
  // If file is not an image or running on server/test without DOM
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) {
    return file;
  }

  return new Promise((resolve) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        let { width, height } = img;

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');

        if (!ctx) {
          resolve(file);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            resolve(blob || file);
          },
          'image/jpeg',
          0.85
        );
      };

      img.onerror = () => resolve(file);
      img.src = e.target?.result as string;
    };

    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}

/**
 * Fetch all calendar entries for a given user.
 */
export async function fetchCalendarEntries(
  userId: string,
  internshipId?: string | null
): Promise<CalendarEntry[]> {
  // If offline, return immediately from local storage cache
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const local = getLocalCalendarEntries(userId);
    if (internshipId) {
      return local.filter((e) => e.internship_id === internshipId);
    }
    return local;
  }

  if (isSupabaseConfigured() && isValidUuid(userId)) {
    try {
      const supabase = createClient();

      // Proactive session check: verify session validity before querying
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const session = sessionData?.session;
        if (!session || (session.expires_at && session.expires_at * 1000 - Date.now() < 60000)) {
          await supabase.auth.refreshSession();
        }
      } catch (authCheckErr) {
        console.warn('Proactive auth check failed:', authCheckErr);
      }

      let query = supabase
        .from('calendar_entries')
        .select('*')
        .eq('user_id', userId);

      if (internshipId && isValidUuid(internshipId)) {
        query = query.eq('internship_id', internshipId);
      }

      let { data, error } = await query.order('date', { ascending: false });

      // If 401 / PGRST301 error, attempt ONE session refresh and retry query
      if (error && isAuthError(error)) {
        console.warn('Received 401 Unauthorized from calendar_entries, attempting session refresh and retry...');
        try {
          const { data: refreshData, error: refreshErr } = await supabase.auth.refreshSession();
          if (!refreshErr && refreshData?.session) {
            let retryQuery = supabase
              .from('calendar_entries')
              .select('*')
              .eq('user_id', userId);
            if (internshipId && isValidUuid(internshipId)) {
              retryQuery = retryQuery.eq('internship_id', internshipId);
            }
            const retryRes = await retryQuery.order('date', { ascending: false });
            data = retryRes.data;
            error = retryRes.error;
          }
        } catch (refreshCatchErr) {
          console.warn('Session refresh retry attempt failed:', refreshCatchErr);
        }
      }

      if (error && internshipId && !isAuthError(error)) {
        console.warn('Calendar entries query with internship_id failed, falling back:', error);
        const fallback = await supabase
          .from('calendar_entries')
          .select('*')
          .eq('user_id', userId)
          .order('date', { ascending: false });
        data = fallback.data;
        error = fallback.error;
      }

      if (error) {
        console.warn('Gracefully handling calendar entries query error, falling back to local cache:', error.message || error);
        const local = getLocalCalendarEntries(userId);
        if (local.length > 0) {
          if (internshipId) {
            return local.filter((e) => e.internship_id === internshipId);
          }
          return local;
        }
        return [];
      }

      const results = (data as CalendarEntry[]) || [];
      // On successful network query, update local cache (even if empty when !internshipId)
      if (!internshipId) {
        saveLocalCalendarEntries(userId, results);
      } else {
        const existingLocal = getLocalCalendarEntries(userId);
        const resultDates = new Set(results.map((r) => r.date));
        const preservedOther = existingLocal.filter(
          (item) => item.internship_id !== internshipId && !resultDates.has(item.date)
        );
        saveLocalCalendarEntries(userId, [...results, ...preservedOther]);
      }
      return results;
    } catch (err) {
      console.warn('Unexpected error fetching calendar entries, falling back to local cache:', err);
      const local = getLocalCalendarEntries(userId);
      if (local.length > 0) {
        if (internshipId) {
          return local.filter((e) => e.internship_id === internshipId);
        }
        return local;
      }
      return [];
    }
  }

  // Demo mode fallback
  if (typeof window === 'undefined') return [];
  const demoEntries = getDemoCalendarEntries();
  const entries = demoEntries !== null ? demoEntries : getLocalCalendarEntries(userId);
  if (internshipId) {
    return entries.filter((e) => e.internship_id === internshipId);
  }
  return entries;
}

/**
 * Fetch a single calendar entry by user ID and date (YYYY-MM-DD).
 */
export async function fetchCalendarEntryByDate(
  userId: string,
  date: string,
  internshipId?: string | null
): Promise<CalendarEntry | null> {
  // If offline, check local cache first
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const local = getLocalCalendarEntries(userId);
    return local.find((e) => e.date === date && (!internshipId || e.internship_id === internshipId)) || null;
  }

  if (isSupabaseConfigured() && isValidUuid(userId)) {
    try {
      const supabase = createClient();

      // Proactive session check
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const session = sessionData?.session;
        if (!session || (session.expires_at && session.expires_at * 1000 - Date.now() < 60000)) {
          await supabase.auth.refreshSession();
        }
      } catch {}

      let query = supabase
        .from('calendar_entries')
        .select('*')
        .eq('user_id', userId)
        .eq('date', date);

      if (internshipId && isValidUuid(internshipId)) {
        query = query.eq('internship_id', internshipId);
      }

      let { data, error } = await query.maybeSingle();

      if (error && isAuthError(error)) {
        try {
          const { data: refreshData, error: refreshErr } = await supabase.auth.refreshSession();
          if (!refreshErr && refreshData?.session) {
            let retryQuery = supabase
              .from('calendar_entries')
              .select('*')
              .eq('user_id', userId)
              .eq('date', date);
            if (internshipId && isValidUuid(internshipId)) {
              retryQuery = retryQuery.eq('internship_id', internshipId);
            }
            const retryRes = await retryQuery.maybeSingle();
            data = retryRes.data;
            error = retryRes.error;
          }
        } catch {}
      }

      if (error && internshipId && !isAuthError(error)) {
        console.warn('Calendar single query with internship_id failed, retrying without filter:', error);
        const fallback = await supabase
          .from('calendar_entries')
          .select('*')
          .eq('user_id', userId)
          .eq('date', date)
          .maybeSingle();
        data = fallback.data;
        error = fallback.error;
      }

      if (error) {
        console.warn('Error fetching calendar entry by date, falling back to local cache:', error.message || error);
        const local = getLocalCalendarEntries(userId);
        return local.find((e) => e.date === date && (!internshipId || e.internship_id === internshipId)) || null;
      }
      return (data as CalendarEntry) || null;
    } catch (err) {
      console.warn('Unexpected error fetching calendar entry by date, falling back to local cache:', err);
      const local = getLocalCalendarEntries(userId);
      return local.find((e) => e.date === date && (!internshipId || e.internship_id === internshipId)) || null;
    }
  }

  // Demo mode fallback
  const entries = await fetchCalendarEntries(userId, internshipId);
  return entries.find((e) => e.date === date) || null;
}

/**
 * Upload calendar activity image to Supabase Storage bucket 'calendar-images'.
 * Falls back to base64 Data URL in demo mode.
 */
export async function uploadCalendarImage(
  userId: string,
  date: string,
  file: File
): Promise<string> {
  const compressedBlob = await compressImage(file);

  if (isSupabaseConfigured() && isValidUuid(userId)) {
    const supabase = createClient();
    const timestamp = Date.now();
    const filePath = `${userId}/${date}_${timestamp}.jpg`;

    const { error: uploadError } = await supabase.storage
      .from(CALENDAR_STORAGE_BUCKET)
      .upload(filePath, compressedBlob, {
        contentType: 'image/jpeg',
        cacheControl: '3600',
        upsert: true,
      });

    if (uploadError) {
      throw new Error(`Storage upload failed: ${uploadError.message}`);
    }

    const { data } = supabase.storage.from(CALENDAR_STORAGE_BUCKET).getPublicUrl(filePath);
    return data.publicUrl;
  }

  // Demo mode: Return compressed base64 data URL
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(compressedBlob);
  });
}

/**
 * Save or update calendar entry for a user and date.
 */
export async function saveCalendarEntry(
  userId: string,
  date: string,
  imageUrl: string,
  description = '',
  title = 'What did you work on?',
  internshipId?: string | null
): Promise<CalendarEntry> {
  const trimmedDesc = description.trim();
  const trimmedTitle = title.trim() || 'What did you work on?';

  // Optimistic local cache update for fast offline reactivity
  const existingLocal = getLocalCalendarEntries(userId);
  const optimisticLocalEntry: CalendarEntry = {
    id: `local-cal-${Date.now()}`,
    user_id: userId,
    internship_id: internshipId || null,
    date,
    image_url: imageUrl,
    title: trimmedTitle,
    description: trimmedDesc,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  saveLocalCalendarEntries(userId, [
    optimisticLocalEntry,
    ...existingLocal.filter((item) => item.date !== date),
  ]);

  if (isSupabaseConfigured() && isValidUuid(userId)) {
    const supabase = createClient();
    const payload: Record<string, any> = {
      user_id: userId,
      date,
      image_url: imageUrl,
      title: trimmedTitle,
      description: trimmedDesc,
    };
    if (internshipId && isValidUuid(internshipId)) {
      payload.internship_id = internshipId;
    }

    let { data, error } = await supabase
      .from('calendar_entries')
      .upsert(payload, { onConflict: 'user_id,date' })
      .select()
      .single();

    if (error && payload.internship_id) {
      console.warn('Calendar upsert with internship_id failed, retrying without internship_id:', error);
      delete payload.internship_id;
      const retry = await supabase
        .from('calendar_entries')
        .upsert(payload, { onConflict: 'user_id,date' })
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      throw new Error(`Failed to save calendar entry: ${error.message}`);
    }

    const saved = data as CalendarEntry;
    // Persist confirmed server record to local cache
    const currentLocal = getLocalCalendarEntries(userId);
    saveLocalCalendarEntries(userId, [
      saved,
      ...currentLocal.filter((item) => item.date !== date),
    ]);

    return saved;
  }

  // Demo mode fallback
  const existing = await fetchCalendarEntries(userId);
  const newEntry: CalendarEntry = {
    id: `demo-cal-${Date.now()}`,
    user_id: userId,
    internship_id: internshipId || null,
    date,
    image_url: imageUrl,
    title: trimmedTitle,
    description: trimmedDesc,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const filtered = existing.filter((item) => item.date !== date);
  const updated = [newEntry, ...filtered];

  saveDemoCalendarEntries(updated);
  saveLocalCalendarEntries(userId, updated);

  return newEntry;
}

/**
 * Delete a calendar entry and cleanup its storage image.
 */
export async function deleteCalendarEntry(
  userId: string,
  date: string,
  imageUrl?: string | null,
  options?: { keepStorageFile?: boolean }
): Promise<void> {
  // Optimistically remove from local cache
  const localList = getLocalCalendarEntries(userId);
  saveLocalCalendarEntries(
    userId,
    localList.filter((item) => item.date !== date)
  );

  const keepStorageFile = options?.keepStorageFile === true;

  if (isSupabaseConfigured() && isValidUuid(userId)) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }

    try {
      const supabase = createClient();

      let fileUrlToDelete = imageUrl || undefined;
      if (!keepStorageFile && !fileUrlToDelete) {
        try {
          const { data } = await supabase
            .from('calendar_entries')
            .select('image_url')
            .match({ user_id: userId, date })
            .maybeSingle();
          fileUrlToDelete = data?.image_url;
        } catch (e) {
          console.warn('Could not query calendar_entries image_url prior to deletion:', e);
        }
      }

      // 1. Delete database row
      const { error: dbError } = await supabase
        .from('calendar_entries')
        .delete()
        .match({ user_id: userId, date });

      if (dbError) {
        console.error('Error deleting calendar row:', dbError);
      }

      // 2. Delete storage file unless caller explicitly preserves it (e.g., date move)
      if (
        !keepStorageFile &&
        fileUrlToDelete &&
        fileUrlToDelete.includes(`/${CALENDAR_STORAGE_BUCKET}/`)
      ) {
        try {
          const parts = fileUrlToDelete.split(`/${CALENDAR_STORAGE_BUCKET}/`);
          if (parts[1]) {
            const objectPath = parts[1].split('?')[0];
            await supabase.storage.from(CALENDAR_STORAGE_BUCKET).remove([objectPath]);
          }
        } catch (storageErr) {
          console.warn('Failed to delete image object from storage:', storageErr);
        }
      }
    } catch (err) {
      console.warn('Unexpected error deleting calendar entry remotely:', err);
    }

    return;
  }

  // Demo mode fallback
  if (typeof window === 'undefined') return;
  try {
    const existing = await fetchCalendarEntries(userId);
    const updated = existing.filter((item) => item.date !== date);
    saveDemoCalendarEntries(updated);
    saveLocalCalendarEntries(userId, updated);
  } catch (e) {
    console.error('Failed to delete demo calendar entry:', e);
  }
}

/**
 * Synchronize calendar entries when an attendance log is created, edited, or moved to another date.
 * Updates both local/demo caches (preserving entries across all internships) and Supabase when online.
 */
export async function syncCalendarEntryWithLog(params: {
  userId: string;
  date: string;
  originalDate?: string;
  description: string;
  title?: string;
  internshipId?: string | null;
  mode: 'supabase' | 'demo';
  currentEntries: CalendarEntry[];
}): Promise<CalendarEntry[]> {
  const {
    userId,
    date,
    originalDate,
    description,
    title,
    internshipId,
    mode,
    currentEntries,
  } = params;

  const trimmedDesc = description.trim();
  const localAll = getLocalCalendarEntries(userId);
  const demoAll = mode === 'demo' ? getDemoCalendarEntries() ?? [] : [];

  const matchesInternship = (e: CalendarEntry): boolean =>
    !internshipId || !e.internship_id || e.internship_id === internshipId;

  const findEntryByDate = (targetDate: string): CalendarEntry | undefined =>
    currentEntries.find((e) => e.date === targetDate && matchesInternship(e)) ||
    localAll.find((e) => e.date === targetDate && matchesInternship(e)) ||
    demoAll.find((e) => e.date === targetDate && matchesInternship(e));

  const isOnline = typeof navigator === 'undefined' || navigator.onLine;
  const canUseSupabase =
    mode === 'supabase' && isSupabaseConfigured() && isValidUuid(userId);

  // Case A: Date was changed and an entry exists on originalDate -> shift it to date
  if (originalDate && originalDate !== date) {
    const sourceEntry = findEntryByDate(originalDate);
    if (sourceEntry && matchesInternship(sourceEntry)) {
      const matchesActiveInternship = matchesInternship(sourceEntry);
      const movedEntry: CalendarEntry = {
        ...sourceEntry,
        date,
        description: trimmedDesc,
        title: title?.trim() || sourceEntry.title || 'What did you work on?',
        internship_id:
          internshipId !== undefined
            ? (internshipId ?? sourceEntry.internship_id ?? null)
            : (sourceEntry.internship_id ?? null),
        updated_at: new Date().toISOString(),
      };

      const filteredCurrent = currentEntries.filter(
        (e) => e.date !== originalDate && e.date !== date
      );
      const nextEntries = matchesActiveInternship
        ? [movedEntry, ...filteredCurrent]
        : filteredCurrent;

      const updatedLocal = [
        movedEntry,
        ...localAll.filter((e) => e.date !== originalDate && e.date !== date),
      ];
      saveLocalCalendarEntries(userId, updatedLocal);

      if (mode === 'demo') {
        const demoBase = demoAll.length > 0 ? demoAll : localAll;
        saveDemoCalendarEntries([
          movedEntry,
          ...demoBase.filter((e) => e.date !== originalDate && e.date !== date),
        ]);
      }

      if (canUseSupabase && isOnline && movedEntry.image_url) {
        try {
          const saved = await saveCalendarEntry(
            userId,
            date,
            movedEntry.image_url,
            trimmedDesc,
            movedEntry.title || 'What did you work on?',
            movedEntry.internship_id
          );
          await deleteCalendarEntry(userId, originalDate, sourceEntry.image_url, {
            keepStorageFile: true,
          });
          return matchesActiveInternship
            ? [saved, ...filteredCurrent]
            : filteredCurrent;
        } catch (err) {
          console.warn('Failed to sync moved calendar entry to Supabase:', err);
        }
      }

      return nextEntries;
    }
  }

  // Case B: Entry exists on target date -> sync description (and metadata)
  const existingEntry = findEntryByDate(date);
  if (existingEntry && matchesInternship(existingEntry)) {
    const matchesActiveInternship = matchesInternship(existingEntry);
    const updatedEntry: CalendarEntry = {
      ...existingEntry,
      description: trimmedDesc,
      title: title?.trim() || existingEntry.title || 'What did you work on?',
      internship_id:
        internshipId !== undefined
          ? (internshipId ?? existingEntry.internship_id ?? null)
          : (existingEntry.internship_id ?? null),
      updated_at: new Date().toISOString(),
    };

    const hasInCurrent = currentEntries.some(
      (e) => e.date === date && matchesInternship(e)
    );
    const nextEntries = hasInCurrent
      ? currentEntries.map((e) =>
          e.date === date && matchesInternship(e) ? updatedEntry : e
        )
      : matchesActiveInternship
      ? [updatedEntry, ...currentEntries]
      : currentEntries;

    saveLocalCalendarEntries(userId, [
      updatedEntry,
      ...localAll.filter((e) => e.date !== date),
    ]);

    if (mode === 'demo') {
      const demoBase = demoAll.length > 0 ? demoAll : localAll;
      saveDemoCalendarEntries([
        updatedEntry,
        ...demoBase.filter((e) => e.date !== date),
      ]);
    }

    if (canUseSupabase && isOnline && updatedEntry.image_url) {
      try {
        const saved = await saveCalendarEntry(
          userId,
          date,
          updatedEntry.image_url,
          trimmedDesc,
          updatedEntry.title || 'What did you work on?',
          updatedEntry.internship_id
        );
        return hasInCurrent
          ? currentEntries.map((e) =>
              e.date === date && matchesInternship(e) ? saved : e
            )
          : matchesActiveInternship
          ? [saved, ...currentEntries]
          : currentEntries;
      } catch (err) {
        console.warn('Failed to sync updated calendar entry to Supabase:', err);
      }
    }

    return nextEntries;
  }

  // Case C: No calendar entry exists on originalDate or date -> do not create dummy empty-image row
  return currentEntries;
}
