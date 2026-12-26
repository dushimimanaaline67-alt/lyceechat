import { useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({
  variant = 'sidebar',
}: {
  variant?: 'sidebar' | 'compact' | 'auth';
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  async function handleClick() {
    if (isInstallable) {
      const ok = await install();
      if (!ok) return;
      return;
    }
    setShowGuide(true);
  }

  return (
    <>
      {variant === 'compact' && (
        <button
          type="button"
          onClick={handleClick}
          className="w-10 h-10 rounded-full hover:bg-blue-50 dark:hover:bg-blue-950/40 text-[#0066FF] dark:text-[#60A5FA] flex items-center justify-center tap-bounce"
          aria-label="Install app on phone"
          title="Install App"
        >
          <Download className="w-4.5 h-4.5" />
        </button>
      )}

      {variant === 'sidebar' && (
        <button
          type="button"
          onClick={handleClick}
          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-950/70 text-sm font-semibold text-[#0066FF] dark:text-[#60A5FA] tap-bounce"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>Install App</span>
        </button>
      )}

      {variant === 'auth' && (
        <button
          type="button"
          onClick={handleClick}
          className="mt-3 w-full py-2.5 px-4 rounded-xl bg-blue-50/80 dark:bg-blue-950/35 hover:bg-blue-100 dark:hover:bg-blue-950/60 text-[#0066FF] dark:text-[#60A5FA] font-semibold text-xs flex items-center justify-center gap-2 tap-bounce"
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>Install App on Phone</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl modal-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="App icon"
                  className="w-10 h-10 rounded-xl shadow-sm"
                />
                <div>
                  <h3 className="font-display font-bold text-base text-slate-900 dark:text-white leading-tight">
                    Install App
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Lycée de Ruhango
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 tap-bounce"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-3 text-xs text-slate-700 dark:text-slate-300 my-4 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Kanda kuri <strong className="inline-flex items-center gap-1"><Share className="w-3.5 h-3.5 inline" /> Share</strong> hasi muri Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Manuka hasi ukande <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <span>
                    Kanda <strong>Add</strong> hejuru iburyo — irahita ijya muri phone nka app!
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-xs text-slate-700 dark:text-slate-300 my-4 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Fungura iyi link muri <strong>Chrome</strong> cyangwa <strong>Edge</strong> (atari muri browser y&apos;indi app).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Kanda utudomo dutatu <MoreVertical className="w-3.5 h-3.5 inline" /> hejuru iburyo.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <span>
                    Hitamo <strong>Install app</strong> cyangwa <strong>Add to Home screen</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold tap-bounce"
            >
              Sawa, nabyumvise
            </button>
          </div>
        </div>
      )}
    </>
  );
}
