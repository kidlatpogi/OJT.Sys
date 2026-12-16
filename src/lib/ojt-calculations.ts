import type { AttendanceLog } from '../types/ojt';

/**
 * Computes net working hours between two ISO timestamps,
 * preserving fractional hours (rounded to 2 decimal places, e.g. 8.25, 8.5).
 */
export function calculateShiftHours(
  timeInIso: string | null,
  timeOutIso: string | null,
  lunchBreakMinutes = 0
): number {
  if (!timeInIso || !timeOutIso) return 0;
  const start = new Date(timeInIso).getTime();
  const end = new Date(timeOutIso).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;

  // Use whole minutes so seconds past the hour don't inflate an exact shift
  const grossMinutes = Math.floor((end - start) / 60000);
  const deduction = grossMinutes >= 300 ? Math.max(0, lunchBreakMinutes) : 0;
  const netMinutes = Math.max(0, grossMinutes - deduction);
  if (netMinutes === 0) return 0;

  return Math.round((netMinutes / 60) * 100) / 100;
}

export function formatHoursWhole(hours: number): string {
  const clean = Math.round(Math.max(0, Number(hours) || 0) * 100) / 100;
  return `${clean}h`;
}

export const formatWholeHours = formatHoursWhole;

/**
 * Converts local date (YYYY-MM-DD) and 24h time (HH:MM) to a standard UTC ISO 8601 string.
 * Optionally rolls to the next day for overnight shifts.
 */
export function formatLocalToIso(dateStr: string, timeStr: string, isNextDay = false): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (timeStr || '00:00').split(':').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0);
  if (isNextDay) {
    dt.setDate(dt.getDate() + 1);
  }
  return dt.toISOString();
}

/**
 * Extracts 24h 'HH:MM' in the user's local timezone from an ISO string, naive string, or raw time.
 */
export function isoToLocalHHMM(iso: string | null, fallback = '08:00'): string {
  if (!iso) return fallback;
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(iso)) {
    const [h, m] = iso.split(':');
    return `${h.padStart(2, '0')}:${m.slice(0, 2)}`;
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    const match = iso.match(/T(\d{2}:\d{2})/);
    return match ? match[1] : fallback;
  }
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatTimeDisplay(isoOrTime: string | null): string {
  if (!isoOrTime) return '--:--';
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(isoOrTime)) {
    const [hStr, mStr] = isoOrTime.split(':');
    const h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10);
    const period = h >= 12 ? 'PM' : 'AM';
    const displayH = h % 12 === 0 ? 12 : h % 12;
    return `${String(displayH).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
  }
  const d = new Date(isoOrTime);
  if (Number.isNaN(d.getTime())) return isoOrTime;
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Manila',
  });
}

/**
 * Formats YYYY-MM-DD as "November 11, 2026".
 */
export function formatReportDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatShortDate(dateStr: string): string {
  return formatReportDate(dateStr);
}

export function formatCompactDate(dateStr: string): string {
  return formatReportDate(dateStr);
}

export function getMonthLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return 'CURRENT MONTH';
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
}

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWeekBounds(dateStr: string): { start: string; end: string; label: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const base = new Date(y, (m || 1) - 1, d || 1);
  const day = base.getDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  const monday = new Date(base);
  monday.setDate(base.getDate() + diffToMon);
  const friday = new Date(monday);
  friday.setDate(monday.getDate() + 4);

  const toIsoDate = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

  const start = toIsoDate(monday);
  const end = toIsoDate(friday);

  const monMonth = monday.toLocaleDateString('en-US', { month: 'long' });
  const friMonth = friday.toLocaleDateString('en-US', { month: 'long' });
  const label =
    monMonth === friMonth
      ? `${monMonth} ${monday.getDate()} – ${friday.getDate()}, ${friday.getFullYear()}`
      : `${monMonth} ${monday.getDate()} – ${friMonth} ${friday.getDate()}, ${friday.getFullYear()}`;

  return { start, end, label };
}

export interface MonthlyWeekRollup {
  weekStart: string;
  weekEnd: string;
  dateRangeLabel: string;
  weeklyAccomplishments: string;
  totalHours: number;
}

/**
 * Condenses a week's daily accomplishment lines into a concise, non-redundant
 * weekly summary without losing any distinct tasks or topics.
 */
export function summarizeWeeklyAccomplishments(lines: string[]): string {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const raw of lines) {
    const cleaned = raw.replace(/^[•\-*]\s*/, '').replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase().replace(/[.,;:!?]+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(cleaned);
  }

  if (unique.length === 0) {
    return '• Completed assigned weekly internship deliverables.';
  }

  // If 4 or fewer distinct items, keep them concise
  if (unique.length <= 4) {
    return unique.map((line) => `• ${line}`).join('\n');
  }

  // Group into concise summary bullets (up to 4 bullets) so all topics are preserved
  const chunkSize = Math.ceil(unique.length / 4);
  const summarized: string[] = [];
  for (let i = 0; i < unique.length; i += chunkSize) {
    const group = unique.slice(i, i + chunkSize).map((item) => item.replace(/\.+$/, ''));
    summarized.push(`• ${group.join('; ')}.`);
  }
  return summarized.join('\n');
}

export function buildMonthlyRollups(logs: AttendanceLog[], yearMonth: string): MonthlyWeekRollup[] {
  const monthLogs = logs
    .filter((l) => l.date.startsWith(yearMonth))
    .sort((a, b) => a.date.localeCompare(b.date));

  const map = new Map<string, { start: string; end: string; label: string; items: AttendanceLog[] }>();
  for (const log of monthLogs) {
    const bounds = getWeekBounds(log.date);
    const existing = map.get(bounds.start);
    if (existing) {
      existing.items.push(log);
    } else {
      map.set(bounds.start, { start: bounds.start, end: bounds.end, label: bounds.label, items: [log] });
    }
  }

  return Array.from(map.values()).map((week) => {
    const allLines: string[] = [];
    let totalHours = 0;

    for (const item of week.items) {
      totalHours += Number(item.hours_worked) || 0;
      const source = item.ai_summary || item.custom_tasks || item.tasks_selected.join(', ');
      source
        .split('\n')
        .map((line) => line.replace(/^[•\-*]\s*/, '').trim())
        .filter(Boolean)
        .forEach((line) => allLines.push(line));
    }

    return {
      weekStart: week.start,
      weekEnd: week.end,
      dateRangeLabel: week.label,
      weeklyAccomplishments: summarizeWeeklyAccomplishments(allLines),
      totalHours: Math.round(totalHours * 100) / 100,
    };
  });
}

export function computeAttendanceTotals(logs: AttendanceLog[], periodDates: string[]) {
  const periodSet = new Set(periodDates);
  const sorted = [...logs].sort((a, b) => a.date.localeCompare(b.date));
  const firstPeriodDate = [...periodSet].sort()[0] ?? '9999-12-31';

  let previousTotal = 0;
  let totalThisPeriod = 0;

  for (const log of sorted) {
    const hrs = Number(log.hours_worked) || 0;
    if (periodSet.has(log.date)) {
      totalThisPeriod += hrs;
    } else if (log.date < firstPeriodDate) {
      previousTotal += hrs;
    }
  }

  previousTotal = Math.round(previousTotal * 100) / 100;
  totalThisPeriod = Math.round(totalThisPeriod * 100) / 100;
  const totalHoursServed = Math.round((previousTotal + totalThisPeriod) * 100) / 100;

  return { previousTotal, totalThisPeriod, totalHoursServed };
}
