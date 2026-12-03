import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react'
import { useLanguageUi } from '../i18n'
import { StackedBrandLockup } from '../components/Header'
import TurnstileWidget, {
  isTurnstileEnabled,
  type TurnstileWidgetHandle,
} from '../components/TurnstileWidget'
import {
  requestPasswordResetEmail,
  signInWithEmail,
  useAuthState,
} from '../lib/supabaseAuth'
import { formatSafeUserError } from '../lib/verifyTurnstileClient'

const RESET_COOLDOWN_KEY = 'mineconnect_pwd_reset_cooldown_until'
const RESET_COOLDOWN_SECONDS = 60

function readRemainingCooldownSeconds(): number {
  if (typeof window === 'undefined') return 0
  try {
    const raw = window.sessionStorage.getItem(RESET_COOLDOWN_KEY)
    if (!raw) return 0
    const until = Number(raw)
    if (!Number.isFinite(until)) return 0
    return Math.max(0, Math.ceil((until - Date.now()) / 1000))
  } catch {
    return 0
  }
}

function writeCooldownWindow(seconds: number): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(
      RESET_COOLDOWN_KEY,
      String(Date.now() + seconds * 1000)
    )
  } catch {
    // ignore storage errors
  }
}

export const Route = createFileRoute('/login')({
  validateSearch: (
    s: Record<string, unknown>
  ): { next?: string; reason?: string; mode?: 'signin' | 'forgot'; reset?: string } => ({
    next: typeof s.next === 'string' && s.next.startsWith('/') ? s.next : undefined,
    reason: typeof s.reason === 'string' ? s.reason : undefined,
    mode: s.mode === 'forgot' ? 'forgot' : undefined,
    reset: typeof s.reset === 'string' ? s.reset : undefined,
  }),
  component: LoginRouteComponent,
})

function LoginRouteComponent() {
  const navigate = useNavigate()
  const { lang, ui } = useLanguageUi()
  const { session, passwordRecovery, loading: authLoading, configured } = useAuthState()
  const { next, reason, mode: initialMode, reset } = Route.useSearch()

  const [mode, setMode] = useState<'signin' | 'forgot'>(
    initialMode === 'forgot' ? 'forgot' : 'signin'
  )
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaTimedOut, setCaptchaTimedOut] = useState(false)
  const [turnstileResetKey, setTurnstileResetKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const turnstileRef = useRef<TurnstileWidgetHandle | null>(null)
  const turnstileEnabled = isTurnstileEnabled()

  const triggerTurnstileReset = () => {
    setCaptchaToken('')
    setCaptchaTimedOut(false)
    if (turnstileRef.current) {
      turnstileRef.current.reset()
    } else {
      setTurnstileResetKey((k) => k + 1)
    }
  }

  // Forgot-password state + 60s anti-abuse cooldown
  const [resetSending, setResetSending] = useState(false)
  const [resetSent, setResetSent] = useState(false)
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(() =>
    readRemainingCooldownSeconds()
  )

  const targetDestination =
    next && next !== '/login' && next !== '/signup' ? next : '/dashboard'

  useEffect(() => {
    if (initialMode === 'forgot') {
      setMode('forgot')
      setCaptchaToken('')
      turnstileRef.current?.reset()
    }
  }, [initialMode])

  useEffect(() => {
    if (!authLoading && session && !passwordRecovery) {
      navigate({ to: targetDestination as '/dashboard' })
    }
  }, [authLoading, session, passwordRecovery, navigate, targetDestination])

  useEffect(() => {
    if (cooldownSeconds <= 0) return
    const timer = window.setInterval(() => {
      setCooldownSeconds(readRemainingCooldownSeconds())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldownSeconds])

  const isSubmitDisabled = submitting || !email.trim() || !password

  const isResetSubmitDisabled =
    resetSending || !email.trim() || cooldownSeconds > 0

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.')
      return
    }

    // Supabase Auth CAPTCHA protection requires a fresh Turnstile token; do not send a tokenless call
    if (turnstileEnabled && !captchaToken) {
      setError(
        captchaTimedOut
          ? 'Security verification could not issue a token in this browser. Tap Retry Verification below or open MineConnect in Chrome / Safari to sign in.'
          : 'Waiting for the security check below to complete (usually 1–2 seconds). Please wait or tap Retry Verification.',
      )
      return
    }

    setSubmitting(true)
    let shouldResetCaptcha = false
    try {
      const res = await signInWithEmail({
        email,
        password,
        ...(captchaToken ? { captchaToken } : {}),
      })
      if (res.error) {
        setError(
          formatSafeUserError(
            res.error,
            'Invalid email or password. Please try again.',
          ),
        )
        shouldResetCaptcha = Boolean(captchaToken)
      } else {
        navigate({ to: targetDestination as '/dashboard' })
      }
    } catch (err) {
      setError(
        formatSafeUserError(
          err instanceof Error ? err.message : undefined,
          'Unexpected sign-in error. Please try again.',
        ),
      )
      shouldResetCaptcha = Boolean(captchaToken)
    } finally {
      setSubmitting(false)
      if (shouldResetCaptcha) {
        triggerTurnstileReset()
      }
    }
  }

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    const trimmedEmail = email.trim()
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.')
      return
    }

    if (cooldownSeconds > 0) {
      return
    }

    if (turnstileEnabled && !captchaToken) {
      setError(
        captchaTimedOut
          ? 'Security verification could not issue a token in this browser. Tap Retry Verification below or open MineConnect in Chrome / Safari.'
          : 'Waiting for the security check below to complete before sending your reset link.',
      )
      return
    }

    setResetSending(true)
    try {
      const res = await requestPasswordResetEmail(
        trimmedEmail,
        captchaToken || undefined,
      )
      if (!res.ok && res.error) {
        setError(
          formatSafeUserError(
            res.error,
            'Unable to send reset link. Please try again.',
          ),
        )
        return
      }
      setResetSent(true)
      writeCooldownWindow(RESET_COOLDOWN_SECONDS)
      setCooldownSeconds(RESET_COOLDOWN_SECONDS)
    } catch {
      // Security-safe neutral state even on unexpected transient failures
      setResetSent(true)
      writeCooldownWindow(RESET_COOLDOWN_SECONDS)
      setCooldownSeconds(RESET_COOLDOWN_SECONDS)
    } finally {
      setResetSending(false)
      if (captchaToken) {
        triggerTurnstileReset()
      }
    }
  }

  const switchToForgot = () => {
    setError(null)
    setResetSent(false)
    triggerTurnstileReset()
    setCooldownSeconds(readRemainingCooldownSeconds())
    setMode('forgot')
  }

  const switchToSignIn = () => {
    setError(null)
    triggerTurnstileReset()
    setMode('signin')
  }

  const reasonBanner =
    reason === 'admin_auth_required'
      ? ui(
          'Administrative Clearance Required: Sign in with a verified MineConnect administrator account.',
          'Ruhusa ya Msimamizi Inahitajika: Ingia kwa akaunti ya msimamizi iliyothibitishwa ya MineConnect.',
          'Se requiere autorización administrativa: Inicie sesión con una cuenta de administrador verificada.',
        )
      : reason === 'list_project'
        ? ui(
            'Mandatory Membership: You must be signed in as a verified member to list a mining project.',
            'Uanachama Unahitajika: Lazima uingie kama mwanachama ili kuchapisha mradi wa madini.',
            'Membresía obligatoria: Inicie sesión para publicar un proyecto minero.',
          )
        : reason === 'request_quote'
          ? ui(
              'Mandatory Membership: Please sign in to request a formal service quote.',
              'Uanachama Unahitajika: Tafadhali ingia ili kuomba nukuu rasmi ya huduma.',
              'Membresía obligatoria: Inicie sesión para solicitar una cotización formal.',
            )
          : reason === 'membership_required'
            ? ui(
                'Mandatory Membership: Please sign in or create a free member account to access this section.',
                'Uanachama Unahitajika: Tafadhali ingia au fungua akaunti ya bure kufikia sehemu hii.',
                'Membresía obligatoria: Inicie sesión o cree una cuenta gratuita para acceder.',
              )
            : null

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-16 pt-20 text-[#1C1917] sm:pt-24"
    >
      <div className="mx-auto w-full max-w-[1920px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto w-full max-w-md min-w-0 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 shadow-sm sm:p-8">
          <StackedBrandLockup />
          {mode === 'signin' ? (
            <>
              <h1 className="font-display break-words text-3xl font-semibold text-[#1C1917]">
                {ui('Login', 'Ingia', 'Iniciar sesión')}
              </h1>
              <p className="mt-1.5 break-words text-sm text-[#57534E]">
                {ui(
                  'Access your MineConnect investor and operator workspace.',
                  'Fungua eneo lako la kazi la mwekezaji na mwendeshaji wa MineConnect.',
                  'Acceda a su espacio de trabajo de inversor y operador en MineConnect.',
                )}
              </p>

              {reset === 'success' && (
                <div
                  role="status"
                  className="mt-4 flex items-start gap-2.5 rounded-lg border border-moss/35 bg-moss-light p-3.5 text-xs font-medium text-moss"
                >
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                  <span>
                    {ui(
                      'Your password has been updated successfully. Log in below with your new password.',
                      'Nenosiri lako limesasishwa kwa mafanikio. Ingia hapa chini kwa nenosiri lako jipya.',
                      'Su contraseña se actualizó con éxito. Inicie sesión abajo con su nueva contraseña.',
                    )}
                  </span>
                </div>
              )}

              {reasonBanner && (
                <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-ochre/30 bg-ochre/10 p-3.5 text-xs font-medium text-ink">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0 text-ochre" />
                  <span>{reasonBanner}</span>
                </div>
              )}

              {!configured && (
                <div
                  role="alert"
                  className="mt-4 rounded-md border border-danger/40 bg-danger/10 px-4 py-3 text-xs font-medium text-danger"
                >
                  Supabase environment variables are not configured. Login requires an active Supabase connection.
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mt-5 rounded-md border border-danger/30 bg-danger/10 px-4 py-3 text-xs font-medium text-danger"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
                <div>
                  <label htmlFor="login-email" className="label">
                    {ui('Email', 'Barua Pepe', 'Correo electrónico')}
                  </label>
                  <div className="relative">
                    <Mail
                      size={16}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone"
                    />
                    <input
                      id="login-email"
                      type="email"
                      inputMode="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value)
                        if (error) setError(null)
                      }}
                      placeholder="name@organization.com"
                      className="field !pl-10 text-base"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="label">
                    {ui('Password', 'Nenosiri', 'Contraseña')}
                  </label>
                  <div className="relative">
                    <Lock
                      size={16}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone"
                    />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value)
                        if (error) setError(null)
                      }}
                      placeholder="••••••••"
                      className="field !bg-paper/45 !pl-10 !pr-12 text-base"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={
                        showPassword
                          ? ui('Hide password', 'Ficha nenosiri', 'Ocultar contraseña')
                          : ui('Show password', 'Onyesha nenosiri', 'Mostrar contraseña')
                      }
                      className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-stone transition hover:text-ink"
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                  <div className="mt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={switchToForgot}
                      className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-ochre transition-colors hover:text-ochre-dark hover:underline"
                    >
                      {ui('Forgot password', 'Umesahau nenosiri?', '¿Olvidó su contraseña?')}
                    </button>
                  </div>
                </div>

                {turnstileEnabled && (
                  <TurnstileWidget
                    key="turnstile-login"
                    ref={turnstileRef}
                    resetKey={turnstileResetKey}
                    timeoutMs={12000}
                    allowMobileFallback={false}
                    showOpenInBrowserHelper
                    theme="light"
                    action="login"
                    onVerify={(token) => {
                      setCaptchaToken(token)
                      setCaptchaTimedOut(false)
                      setError(null)
                    }}
                    onExpire={() => {
                      setCaptchaToken('')
                    }}
                    onRetry={() => {
                      setCaptchaToken('')
                      setCaptchaTimedOut(false)
                      setError(null)
                    }}
                    onTimeout={() => {
                      setCaptchaToken('')
                      setCaptchaTimedOut(true)
                    }}
                    onError={() => {
                      setCaptchaToken('')
                      setCaptchaTimedOut(true)
                    }}
                  />
                )}

                <button
                  type="submit"
                  disabled={isSubmitDisabled}
                  className="btn-primary w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      {ui('Logging in...', 'Inaingia...', 'Iniciando sesión...')}
                    </>
                  ) : (
                    ui('Log in', 'Ingia', 'Iniciar sesión')
                  )}
                </button>
              </form>

              <p className="mt-6 text-center text-sm text-stone">
                {ui("Don't have an account yet?", 'Huna akaunti bado?', '¿Aún no tiene cuenta?')}{' '}
                <Link
                  to="/signup"
                  search={{ next, reason } as unknown as undefined}
                  className="font-semibold text-ochre hover:text-ochre-dark hover:underline"
                >
                  {ui('Create an account', 'Fungua akaunti', 'Crear una cuenta')}
                </Link>
              </p>
            </>
          ) : (
            <>
              <h1 className="font-display text-3xl font-semibold text-ink">
                {ui('Reset Your Password', 'Weka Nenosiri Jipya', 'Restablecer Contraseña')}
              </h1>
              <p className="mt-1.5 text-sm text-stone">
                {ui(
                  'Enter your email address and we will send a single-use password recovery link.',
                  'Ingiza barua pepe yako tutakutumia kiungo cha matumizi moja cha kurejesha nenosiri.',
                  'Ingrese su correo electrónico y le enviaremos un enlace de recuperación de un solo uso.',
                )}
              </p>

              {error && (
                <div
                  role="alert"
                  className="mt-5 rounded-md border border-danger/30 bg-danger/10 px-4 py-3 text-xs font-medium text-danger"
                >
                  {error}
                </div>
              )}

              {resetSent && (
                <div
                  role="status"
                  className="mt-5 flex items-start gap-2.5 rounded-lg border border-moss/35 bg-moss-light p-4 text-xs leading-relaxed text-moss"
                >
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                  <span>
                    If an account exists for that email address, a secure password reset link has been sent. Please check your inbox and spam folder.
                  </span>
                </div>
              )}

              <form onSubmit={handleRequestReset} className="mt-6 space-y-5" noValidate>
                <div>
                  <label htmlFor="reset-email" className="label">
                    Email
                  </label>
                  <div className="relative">
                    <Mail
                      size={16}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone"
                    />
                    <input
                      id="reset-email"
                      type="email"
                      inputMode="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@organization.com"
                      className="field !pl-10 text-base"
                    />
                  </div>
                </div>

                {turnstileEnabled && (
                  <TurnstileWidget
                    key="turnstile-forgot"
                    ref={turnstileRef}
                    resetKey={turnstileResetKey}
                    timeoutMs={12000}
                    allowMobileFallback={false}
                    showOpenInBrowserHelper
                    theme="light"
                    action="forgot-password"
                    onVerify={(token) => {
                      setCaptchaToken(token)
                      setCaptchaTimedOut(false)
                      setError(null)
                    }}
                    onExpire={() => {
                      setCaptchaToken('')
                    }}
                    onRetry={() => {
                      setCaptchaToken('')
                      setCaptchaTimedOut(false)
                      setError(null)
                    }}
                    onTimeout={() => {
                      setCaptchaToken('')
                      setCaptchaTimedOut(true)
                    }}
                    onError={() => {
                      setCaptchaToken('')
                      setCaptchaTimedOut(true)
                    }}
                  />
                )}

                <button
                  type="submit"
                  disabled={isResetSubmitDisabled}
                  className="btn-primary w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {resetSending ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      {ui('Sending reset link...', 'Inatuma kiungo...', 'Enviando enlace...')}
                    </>
                  ) : cooldownSeconds > 0 ? (
                    ui(
                      `Resend available in ${cooldownSeconds}s`,
                      `Tuma tena baada ya sekunde ${cooldownSeconds}`,
                      `Reenviar en ${cooldownSeconds}s`,
                    )
                  ) : (
                    ui('Send Reset Link', 'Tuma Kiungo cha Kurejesha', 'Enviar Enlace')
                  )}
                </button>
              </form>

              <div className="mt-6 border-t border-ink/10 pt-5 text-center">
                <button
                  type="button"
                  onClick={switchToSignIn}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 text-sm font-semibold text-ochre transition hover:text-ochre-dark hover:underline"
                >
                  <ArrowLeft size={15} />
                  {ui('Back to Login', 'Rudi Kuingia', 'Volver al Inicio de Sesión')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
