export interface ChangelogItem {
  id: string;
  title: string;
  badge: string;
  iconName:
    | 'Smartphone'
    | 'RefreshCw'
    | 'CloudLightning'
    | 'SlidersHorizontal'
    | 'Clock'
    | 'Layers'
    | 'ShieldCheck'
    | 'Download'
    | 'CalendarCheck'
    | 'Maximize2'
    | 'Eye'
    | 'Volume2'
    | 'Keyboard'
    | 'Type';
  description: string;
}

export const WHATS_NEW_STORAGE_KEY = 'ojt_whats_new_v1_7_0_dismissed';

export const CHANGELOG_ITEMS: ChangelogItem[] = [
  {
    id: 'accurate-fractional-hours',
    title: 'Accurate Fractional Shift Hours',
    badge: 'Fix',
    iconName: 'Clock',
    description:
      'Shift calculations now preserve exact fractional hours (such as 8.25h or 8.5h for shifts like 7:30 AM – 4:45 PM) across Logs, Calendar, and Reports instead of rounding to whole numbers.',
  },
  {
    id: 'ios-pwa-auto-timeout',
    title: 'iOS Home Screen Auto Time-Out',
    badge: 'Fix',
    iconName: 'Smartphone',
    description:
      'Added visibility and resume catch-up checks so iOS Safari "Add to Home Screen" PWAs automatically complete your pending Shift End Time-Out as soon as you reopen the app.',
  },
  {
    id: 'save-photo-without-timeout',
    title: 'Save Photo Without Timing Out',
    badge: 'New',
    iconName: 'CalendarCheck',
    description:
      'Added a "Save Photo Now (Keep Shift Running)" button under Photo Attachment (Optional) so you can attach and sync today’s photo to your Calendar anytime during your shift.',
  },
  {
    id: 'monthly-weekly-summary',
    title: 'Summarized Monthly Weekly Accomplishments',
    badge: 'Reports',
    iconName: 'Layers',
    description:
      'Monthly Accomplishment Reports now condense and deduplicate daily logs into concise weekly summaries while preserving all key tasks and deliverables.',
  },
];
