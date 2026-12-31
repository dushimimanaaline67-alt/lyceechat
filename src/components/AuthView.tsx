import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  Moon,
  ShieldCheck,
  Sun,
  UserCog,
  X,
} from 'lucide-react';
import { BrandEmblem } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';
import schoolLogoHq from '../assets/images/ikirezi_school_logo_hq_1798309411157.jpg';
import {
  ADMIN_EMAIL,
  formatFirebaseAuthError,
  registerWithEmail,
  sendPasswordReset,
  signInWithEmail,
  signInWithGooglePopup,
  syncUserMetaToFirestore,
} from '../lib/firebase';
import { ensurePublicProfileExists } from '../lib/firebaseSync';
import {
  buildUserProfileFromFirebase,
  loadLocalStore,
  saveLocalStore,
} from '../utils/localState';
import {
  LYCEE_COMBINATIONS,
  type UserProfile,
} from '../types';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getPasswordStrength(pw: string): { score: number; label: string; color: string } {
  if (!pw) return { score: 0, label: '', color: 'bg-slate-200 dark:bg-slate-800' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 9) score += 1;
  if (/[A-Z]/.test(pw) || /[0-9]/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) return { score: 1, label: 'Weak', color: 'bg-red-500' };
  if (score === 2) return { score: 2, label: 'Fair', color: 'bg-amber-500' };
  if (score === 3) return { score: 3, label: 'Good', color: 'bg-sky-500' };
  return { score: 4, label: 'Strong', color: 'bg-emerald-500' };
}

export function AuthView({
  theme,
  onToggleTheme,
  onAuthenticated,
  onToast,
}: {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (user: UserProfile, message?: string) => void;
  onToast: (msg: string) => void;
}) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [signupStep, setSignupStep] = useState<1 | 2>(1);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [age, setAge] = useState('');
  const [combination, setCombination] = useState('');
  const [bio, setBio] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSent, setForgotSent] = useState(false);

  const [adminOpen, setAdminOpen] = useState(false);
  const [adminEmail, setAdminEmail] = useState(ADMIN_EMAIL);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminShowPw, setAdminShowPw] = useState(false);
  const [adminIsSetup, setAdminIsSetup] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminError, setAdminError] = useState('');

  const pwStrength = useMemo(() => getPasswordStrength(password), [password]);

  function switchMode(next: 'login' | 'signup') {
    setMode(next);
    setSignupStep(1);
    setError('');
  }

  function openForgotModal() {
    setForgotEmail(email.trim());
    setForgotError('');
    setForgotSent(false);
    setForgotOpen(true);
  }

  function openAdminModal() {
    setAdminEmail(ADMIN_EMAIL);
    setAdminPassword('');
    setAdminError('');
    setAdminIsSetup(false);
    setAdminOpen(true);
  }

  function goToStep2(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim()) return setError('Please enter your full name.');
    if (!username.trim()) return setError('Please choose a username.');
    if (!EMAIL_REGEX.test(email.trim())) {
      return setError('Please enter a valid email address.');
    }
    if (password.length < 6) {
      return setError('Password must be at least 6 characters.');
    }
    if (password !== confirmPassword) {
      return setError('Passwords do not match.');
    }
    setSignupStep(2);
  }

  async function finalizeSignup(skipExtras = false) {
    setError('');
    if (honeypot.trim()) return;
    if (!EMAIL_REGEX.test(email.trim())) {
      setError('Please enter a valid email address.');
      setSignupStep(1);
      return;
    }
    setBusy(true);
    try {
      const fbUser = await registerWithEmail(email.trim(), password, name.trim());
      const store = loadLocalStore();
      const profile = buildUserProfileFromFirebase(
        fbUser,
        {
          name: name.trim(),
          username: username.trim(),
          age: skipExtras || !age.trim() ? null : Number(age),
          combination: skipExtras ? '' : combination,
          bio: skipExtras ? '' : bio.trim(),
        },
        store.users[fbUser.uid]
      );
      store.users[profile.id] = profile;
      if (!store.mailboxes[profile.id]) {
        store.mailboxes[profile.id] = { chats: {}, notifications: [] };
      }
      saveLocalStore(store);
      try {
        localStorage.setItem('ikirezi_pending_profile', JSON.stringify(profile));
      } catch {
        // Ignore storage errors
      }
      const [metaRes, profRes] = await Promise.allSettled([
        syncUserMetaToFirestore(fbUser, profile.combination || ''),
        ensurePublicProfileExists(profile),
      ]);
      if (profRes.status === 'rejected' || metaRes.status === 'rejected') {
        onToast('Account created. Syncing your profile to campus directory...');
      }
      onAuthenticated(profile, 'Account created! Check your email to verify.');
    } catch (err) {
      const msg = formatFirebaseAuthError(err);
      if (msg) setError(msg);
      setSignupStep(1);
    } finally {
      setBusy(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!EMAIL_REGEX.test(email.trim())) {
      return setError('Please enter a valid email address.');
    }
    if (!password) {
      return setError('Please enter your password.');
    }
    setBusy(true);
    try {
      const fbUser = await signInWithEmail(email.trim(), password);
      const store = loadLocalStore();
      const profile = buildUserProfileFromFirebase(
        fbUser,
        undefined,
        store.users[fbUser.uid]
      );
      store.users[profile.id] = profile;
      if (!store.mailboxes[profile.id]) {
        store.mailboxes[profile.id] = { chats: {}, notifications: [] };
      }
      saveLocalStore(store);
      try {
        localStorage.setItem('ikirezi_pending_profile', JSON.stringify(profile));
      } catch {
        // Ignore storage errors
      }
      const [, profRes] = await Promise.allSettled([
        syncUserMetaToFirestore(fbUser, profile.combination || ''),
        ensurePublicProfileExists(profile),
      ]);
      if (profRes.status === 'rejected') {
        onToast('Signed in. Retrying profile sync...');
      }
      onAuthenticated(profile, `Welcome back, ${profile.name}`);
    } catch (err) {
      const msg = formatFirebaseAuthError(err);
      if (msg) setError(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleAdminSubmit(e: FormEvent) {
    e.preventDefault();
    setAdminError('');
    if (!EMAIL_REGEX.test(adminEmail.trim())) {
      return setAdminError('Please enter a valid admin email address.');
    }
    if (adminPassword.length < 6) {
      return setAdminError('Password must be at least 6 characters.');
    }
    setAdminBusy(true);
    try {
      const fbUser = adminIsSetup
        ? await registerWithEmail(adminEmail.trim(), adminPassword, 'Lycée de Ruhango')
        : await signInWithEmail(adminEmail.trim(), adminPassword);
      const store = loadLocalStore();
      const profile = buildUserProfileFromFirebase(
        fbUser,
        undefined,
        store.users[fbUser.uid]
      );
      store.users[profile.id] = profile;
      if (!store.mailboxes[profile.id]) {
        store.mailboxes[profile.id] = { chats: {}, notifications: [] };
      }
      saveLocalStore(store);
      try {
        localStorage.setItem('ikirezi_pending_profile', JSON.stringify(profile));
      } catch {
        // Ignore storage errors
      }
      await Promise.allSettled([
        syncUserMetaToFirestore(fbUser, profile.combination || ''),
        ensurePublicProfileExists(profile),
      ]);
      setAdminOpen(false);
      onAuthenticated(
        profile,
        profile.isAdmin
          ? 'Welcome to Ikirezi Admin Console.'
          : `Signed in as ${profile.name}`
      );
    } catch (err) {
      const msg = formatFirebaseAuthError(err);
      if (msg) setAdminError(msg);
    } finally {
      setAdminBusy(false);
    }
  }

  async function handleGoogleSignIn() {
    setError('');
    setBusy(true);
    try {
      const { user: fbUser } = await signInWithGooglePopup();
      const store = loadLocalStore();
      const profile = buildUserProfileFromFirebase(
        fbUser,
        undefined,
        store.users[fbUser.uid]
      );
      store.users[profile.id] = profile;
      if (!store.mailboxes[profile.id]) {
        store.mailboxes[profile.id] = { chats: {}, notifications: [] };
      }
      saveLocalStore(store);
      try {
        localStorage.setItem('ikirezi_pending_profile', JSON.stringify(profile));
      } catch {
        // Ignore storage errors
      }
      const [, profRes] = await Promise.allSettled([
        syncUserMetaToFirestore(fbUser, profile.combination || ''),
        ensurePublicProfileExists(profile),
      ]);
      if (profRes.status === 'rejected') {
        onToast('Google sign-in worked. Retrying profile sync...');
      }
      onAuthenticated(profile, `Welcome, ${profile.name}`);
    } catch (err) {
      const msg = formatFirebaseAuthError(err);
      setError(msg || '');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    setForgotError('');
    setForgotSent(false);
    if (!EMAIL_REGEX.test(forgotEmail.trim())) {
      return setForgotError('Please enter a valid email address.');
    }
    setForgotBusy(true);
    try {
      await sendPasswordReset(forgotEmail.trim());
      setForgotSent(true);
      onToast('Password reset email sent. Check your inbox.');
    } catch (err) {
      const msg = formatFirebaseAuthError(err);
      setForgotError(msg || 'Could not send reset email.');
    } finally {
      setForgotBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070A10] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xl grid grid-cols-1 lg:grid-cols-12 items-stretch modal-pop">
        {/* Left school identity panel with HQ logo */}
        <div className="hidden lg:flex lg:col-span-6 relative min-h-[620px] bg-gradient-to-br from-[#06122B] via-[#0B2252] to-[#0052CC] flex-col justify-between p-10 text-white overflow-hidden">
          <div className="flex items-center gap-3 relative z-10">
            <BrandEmblem className="w-11 h-11" />
            <span className="font-display text-xl font-bold tracking-tight">Ikirezi App</span>
          </div>

          <div className="relative z-10 flex flex-col items-center justify-center my-6">
            <div className="w-full max-w-[340px] aspect-square rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-white/20 flex items-center justify-center">
              <img
                src={schoolLogoHq}
                alt="Lycée de Ruhango Ikirezi & Emeru Intwari TVET School official logo"
                className="w-full h-full object-contain"
              />
            </div>
          </div>

          <div className="space-y-2.5 max-w-md relative z-10">
            <h1 className="font-display text-3xl font-bold leading-tight text-balance">
              Lycée de Ruhango Ikirezi
            </h1>
            <p className="text-sm text-blue-100/90 leading-relaxed">
              Education For Development — connect with classmates, share 24-hour stories, photo & video posts, and official campus updates.
            </p>
          </div>
        </div>

        {/* Right form panel */}
        <div className="lg:col-span-6 p-6 sm:p-10 flex flex-col justify-center relative">
          {/* Small Admin person icon + Theme toggle */}
          <div className="absolute top-5 right-5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={openAdminModal}
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-slate-500 hover:text-[#0066FF] dark:text-slate-400 dark:hover:text-[#60A5FA] flex items-center justify-center tap-bounce"
              aria-label="Admin sign in"
              title="Admin Sign In"
            >
              <UserCog className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center tap-bounce"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-[#0066FF]" />
              )}
            </button>
          </div>

          <div className="flex flex-col items-center mb-5 lg:hidden">
            <div className="w-28 h-28 rounded-2xl bg-white p-2 shadow-md ring-1 ring-slate-200 dark:ring-slate-700 flex items-center justify-center mb-3">
              <img
                src={schoolLogoHq}
                alt="Lycée de Ruhango Ikirezi official logo"
                className="w-full h-full object-contain"
              />
            </div>
            <span className="font-display text-lg font-bold text-slate-900 dark:text-white tracking-tight">
              Ikirezi App
            </span>
          </div>

          <div className="mb-5">
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              {mode === 'login'
                ? 'Welcome to Ikirezi App'
                : signupStep === 1
                  ? 'Create your account'
                  : 'Complete your profile'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
              {mode === 'login' ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-[#0066FF] shrink-0" />
                  <span>Protected sign-in for Lycée de Ruhango</span>
                </>
              ) : signupStep === 1 ? (
                <span>Step 1 of 2 · Account credentials</span>
              ) : (
                <span>Step 2 of 2 · Optional details to find classmates</span>
              )}
            </p>
          </div>

          {/* Mode tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl mb-5">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap tap-bounce ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#111622] text-[#0066FF] dark:text-[#60A5FA] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap tap-bounce ${
                mode === 'signup'
                  ? 'bg-white dark:bg-[#111622] text-[#0066FF] dark:text-[#60A5FA] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  autoComplete="email"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-transparent focus:border-[#0066FF] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none transition-colors"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={openForgotModal}
                    className="text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    className="w-full pl-3.5 pr-11 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-transparent focus:border-[#0066FF] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none transition-colors"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 rounded-xl">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-3 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-semibold text-sm shadow-sm tap-bounce"
              >
                {busy ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          ) : signupStep === 1 ? (
            <form onSubmit={goToStep2} className="space-y-3.5">
              <input
                type="text"
                name="website"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                className="hidden"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Aline Uwimana"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-transparent focus:border-[#0066FF] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Username
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="aline_rl"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-transparent focus:border-[#0066FF] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  autoComplete="email"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-transparent focus:border-[#0066FF] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Password (min 6 chars)
                  </label>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create password"
                      autoComplete="new-password"
                      className="w-full pl-3.5 pr-9 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-transparent focus:border-[#0066FF] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                      aria-label={showPw ? 'Hide password' : 'Show password'}
                    >
                      {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Confirm Password
                  </label>
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    autoComplete="new-password"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-transparent focus:border-[#0066FF] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                    required
                  />
                </div>
              </div>

              {password && (
                <div className="space-y-1">
                  <div className="flex gap-1 h-1.5">
                    {[1, 2, 3, 4].map((lvl) => (
                      <div
                        key={lvl}
                        className={`flex-1 rounded-full transition-colors ${
                          lvl <= pwStrength.score
                            ? pwStrength.color
                            : 'bg-slate-200 dark:bg-slate-800'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Password strength: <span className="font-semibold">{pwStrength.label}</span>
                  </p>
                </div>
              )}

              {error && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 rounded-xl">
                  {error}
                </p>
              )}

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white font-semibold text-sm flex items-center justify-center gap-2 tap-bounce"
              >
                <span>Continue</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <div className="space-y-4 modal-pop">
              <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 flex items-start gap-2.5">
                <GraduationCap className="w-5 h-5 text-[#0066FF] shrink-0 mt-0.5" />
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  These details are optional. Adding your combination helps us connect you with classmates in your trade or level.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Age (optional)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={99}
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    placeholder="e.g. 17"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-transparent focus:border-[#0066FF] text-sm text-slate-900 dark:text-slate-100 focus:outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Combination / Class (optional)
                  </label>
                  <select
                    value={combination}
                    onChange={(e) => setCombination(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-transparent focus:border-[#0066FF] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                  >
                    <option value="">Select combination...</option>
                    {LYCEE_COMBINATIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Short Bio (optional)
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Tell classmates a little about you..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-transparent focus:border-[#0066FF] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                />
              </div>

              {error && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 rounded-xl">
                  {error}
                </p>
              )}

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSignupStep(1)}
                  className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 tap-bounce"
                  aria-label="Back"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => finalizeSignup(true)}
                  className="px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs whitespace-nowrap tap-bounce"
                >
                  Skip for now
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => finalizeSignup(false)}
                  className="flex-1 py-3 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-semibold text-sm tap-bounce"
                >
                  {busy ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </div>
          )}

          {mode === 'login' && (
            <>
              <div className="flex items-center gap-3 my-5">
                <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs text-slate-400">or</span>
                <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-slate-800 dark:text-slate-100 font-medium text-sm flex items-center justify-center gap-2.5 tap-bounce"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
                  <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
                </svg>
                <span>{busy ? 'Connecting to Google...' : 'Continue with Google'}</span>
              </button>
              <PWAInstallButton variant="auth" />
            </>
          )}
        </div>
      </div>

      {/* Admin Login Modal */}
      {adminOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-2xl modal-pop">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] flex items-center justify-center">
                  <UserCog className="w-4 h-4" />
                </div>
                <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                  {adminIsSetup ? 'Activate Admin Account' : 'Admin Sign In'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAdminOpen(false)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 leading-relaxed">
              {adminIsSetup
                ? 'First-time setup: create the official school admin login on Firebase using your chosen password (min 6 characters).'
                : 'Sign in with the official Lycée de Ruhango administrator email to manage users, posts, verification, and announcements.'}
            </p>
            <form onSubmit={handleAdminSubmit} className="space-y-3">
              <input
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder={ADMIN_EMAIL}
                autoComplete="email"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
                required
              />
              <div className="relative">
                <input
                  type={adminShowPw ? 'text' : 'password'}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Enter admin password"
                  autoComplete={adminIsSetup ? 'new-password' : 'current-password'}
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
                  required
                />
                <button
                  type="button"
                  onClick={() => setAdminShowPw((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                  aria-label="Toggle password visibility"
                >
                  {adminShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {adminError && (
                <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 rounded-xl">
                  {adminError}
                </p>
              )}
              <button
                type="submit"
                disabled={adminBusy}
                className="w-full py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-semibold text-sm tap-bounce"
              >
                {adminBusy
                  ? 'Please wait...'
                  : adminIsSetup
                    ? 'Create Admin Account'
                    : 'Sign In as Admin'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdminIsSetup((v) => !v);
                  setAdminError('');
                }}
                className="w-full text-[11px] font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline pt-1"
              >
                {adminIsSetup
                  ? 'Already registered? Sign in instead'
                  : 'First time? Register admin account on Firebase'}
              </button>
            </form>

            <div className="flex items-center gap-3 my-4">
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              <span className="text-[11px] text-slate-400">or use Google directly</span>
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
            </div>

            <button
              type="button"
              disabled={adminBusy}
              onClick={async () => {
                setAdminOpen(false);
                await handleGoogleSignIn();
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-slate-800 dark:text-slate-100 font-medium text-xs flex items-center justify-center gap-2 tap-bounce"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
                <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
              </svg>
              <span>Continue with Google ({ADMIN_EMAIL})</span>
            </button>
          </div>
        </div>
      )}

      {/* Password Reset Modal */}
      {forgotOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-2xl modal-pop">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Reset Password
              </h3>
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 leading-relaxed">
              Enter your account email and we will send you a password reset link.
            </p>
            <form onSubmit={handleResetPassword} className="space-y-3">
              <input
                type="email"
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                placeholder="name@example.com"
                autoComplete="email"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
                required
              />
              {forgotSent && (
                <div className="flex items-start gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Password reset email sent. Check your inbox (and spam folder).</span>
                </div>
              )}
              {forgotError && (
                <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 rounded-xl">
                  {forgotError}
                </p>
              )}
              <button
                type="submit"
                disabled={forgotBusy}
                className="w-full py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-semibold text-sm tap-bounce"
              >
                {forgotBusy ? 'Sending...' : 'Send Reset Link'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
