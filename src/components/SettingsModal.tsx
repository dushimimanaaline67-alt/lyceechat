import { useState } from 'react';
import {
  Bell,
  BookOpen,
  Check,
  LogOut,
  Moon,
  Palette,
  Sun,
  User,
  X,
} from 'lucide-react';
import {
  ACCENT_PALETTES,
  type CornerStyle,
  type PersonalizationPrefs,
  type TextScale,
} from '../utils/personalization';
import {
  getNotificationPermission,
  requestNotificationPermission,
  type NotificationPrefs,
} from '../utils/notifications';
import type { AppGuideItem, UserProfile } from '../types';

export type SettingsTab = 'personalization' | 'notifications' | 'rules' | 'account';

export function SettingsModal({
  open,
  initialTab = 'personalization',
  user,
  darkMode,
  onToggleDarkMode,
  personalization,
  onChangePersonalization,
  notifPrefs,
  onChangeNotifPrefs,
  onTestNotification,
  rulesText,
  guides,
  onOpenEditProfile,
  onLogout,
  onClose,
}: {
  open: boolean;
  initialTab?: SettingsTab;
  user: UserProfile;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  personalization: PersonalizationPrefs;
  onChangePersonalization: (next: PersonalizationPrefs) => void;
  notifPrefs: NotificationPrefs;
  onChangeNotifPrefs: (next: NotificationPrefs) => void;
  onTestNotification: () => Promise<void>;
  rulesText: string;
  guides: AppGuideItem[];
  onOpenEditProfile: () => void;
  onLogout: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [permStatus, setPermStatus] = useState(getNotificationPermission());
  const [testingNotif, setTestingNotif] = useState(false);

  if (!open) return null;

  const tabs: { id: SettingsTab; label: string; icon: typeof Palette }[] = [
    { id: 'personalization', label: 'Personalization', icon: Palette },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'rules', label: 'Amategeko', icon: BookOpen },
    { id: 'account', label: 'Account', icon: User },
  ];

  async function handleEnablePermission() {
    const res = await requestNotificationPermission();
    setPermStatus(res);
    if (res === 'granted') {
      onChangeNotifPrefs({ ...notifPrefs, osEnabled: true });
    }
  }

  async function handleTest() {
    setTestingNotif(true);
    try {
      await onTestNotification();
    } finally {
      setTestingNotif(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[90vh] bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden modal-pop"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Settings
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Hindura imiterere ya Ikirezi App nk'uko ubishaka
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab strip */}
        <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800/80 flex gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#0066FF] text-white'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {tab === 'personalization' && (
            <div className="space-y-5">
              {/* Accent Palette */}
              <div className="space-y-2.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Amabara ya App (Accent Theme)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Ntibihindura Dark/Light mode urimo — bihindura gusa ibara ry'ibikorwa.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {ACCENT_PALETTES.map((pal) => {
                    const active = personalization.palette === pal.id;
                    return (
                      <button
                        key={pal.id}
                        type="button"
                        onClick={() =>
                          onChangePersonalization({ ...personalization, palette: pal.id })
                        }
                        className={`p-3 rounded-2xl border-2 flex items-center gap-3 text-left transition-all tap-bounce ${
                          active
                            ? 'border-[#0066FF] bg-blue-50/70 dark:bg-blue-950/30'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <span
                          className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center shadow-sm"
                          style={{ background: pal.swatch }}
                        >
                          {active && <Check className="w-4 h-4 text-white stroke-[3]" />}
                        </span>
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {pal.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Independent Dark/Light toggle */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {darkMode ? (
                    <Moon className="w-4 h-4 text-[#0066FF]" />
                  ) : (
                    <Sun className="w-4 h-4 text-amber-500" />
                  )}
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {darkMode ? 'Dark Mode' : 'Light Mode'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Bikora ukwabyo bitabangamiye ibara wahisemo
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className="px-3.5 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold"
                >
                  Switch
                </button>
              </div>

              {/* Corner Style */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Imiterere y'impande (Corners)
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ['crisp', 'Crisp'],
                    ['rounded', 'Rounded'],
                    ['soft', 'Soft'],
                  ] as [CornerStyle, string][]).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() =>
                        onChangePersonalization({ ...personalization, corners: id })
                      }
                      className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                        personalization.corners === id
                          ? 'bg-[#0066FF] border-[#0066FF] text-white'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Text Scale */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Ingano y'amagambo (Text Size)
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ['compact', 'Compact'],
                    ['default', 'Normal'],
                    ['large', 'Large'],
                  ] as [TextScale, string][]).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() =>
                        onChangePersonalization({ ...personalization, textScale: id })
                      }
                      className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                        personalization.textScale === id
                          ? 'bg-[#0066FF] border-[#0066FF] text-white'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'notifications' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Home & Lock Screen Alerts
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      permStatus === 'granted'
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                        : permStatus === 'denied'
                          ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400'
                          : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {permStatus === 'unsupported' ? 'Not supported' : permStatus}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Emeza notifications kugira ngo ubutumwa, likes n'amatangazo bizajye bigaragara kuri screen ya telephone (hamwe na Quick Reply na Like nka WhatsApp).
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {permStatus !== 'granted' && permStatus !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={handleEnablePermission}
                      className="px-3.5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold"
                    >
                      Enable Notifications
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={testingNotif}
                    onClick={handleTest}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold"
                  >
                    {testingNotif ? 'Sending...' : 'Test Notification'}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {([
                  ['osEnabled', 'Show system & banner alerts', 'Garagaza notifications hejuru na kuri lock screen'],
                  ['messages', 'Incoming Messages', 'Quick Reply & Like ku butumwa woherejwe'],
                  ['likes', 'Post Likes & Comments', 'Menyeshwa igihe bakunda cyangwa basubiza post yawe'],
                  ['announcements', 'School Announcements', 'Amatangazo aturutse kuri Lycée de Ruhango'],
                ] as [keyof NotificationPrefs, string, string][]).map(([key, title, desc]) => (
                  <label
                    key={key}
                    className="p-3.5 rounded-2xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {desc}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={notifPrefs[key]}
                      onChange={(e) =>
                        onChangeNotifPrefs({ ...notifPrefs, [key]: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#0066FF] shrink-0"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {tab === 'rules' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">
                  Amategeko & Amabwiriza
                </h3>
                <div className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {rulesText}
                </div>
              </div>

              {guides.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-600 dark:text-slate-400">
                    Amashusho & Video y'ubufasha (Admin Guides)
                  </h4>
                  {guides.map((g) => (
                    <div
                      key={g.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900/60"
                    >
                      {g.mediaType === 'video' ? (
                        <video src={g.mediaUrl} controls className="w-full max-h-60 bg-black" />
                      ) : (
                        <img
                          src={g.mediaUrl}
                          alt={g.title}
                          className="w-full max-h-60 object-cover bg-slate-950"
                        />
                      )}
                      <div className="p-3.5">
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          {g.title}
                        </div>
                        {g.description && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 whitespace-pre-wrap">
                            {g.description}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'account' && (
            <div className="space-y-3">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
                <div className="text-sm font-bold text-slate-900 dark:text-white">{user.name}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  @{user.username}
                  {user.email ? ` · ${user.email}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenEditProfile();
                }}
                className="w-full py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold"
              >
                Edit Profile, Photo & Cover Ratio
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
                className="w-full py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
