import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Eye, EyeOff, Loader2, Lock, Mail, User } from 'lucide-react'
import { useLanguageUi } from '../i18n'
import { StackedBrandLockup } from '../components/Header'
import { signUpWithEmail, useAuthState } from '../lib/supabaseAuth'
import { formatSafeUserError } from '../lib/verifyTurnstileClient'
import { validateSignUpPayload } from '../lib/validations/auth'
import PasswordStrengthChecklist from '../components/PasswordStrengthChecklist'
import TurnstileWidget, {
  isTurnstileEnabled,
  type TurnstileWidgetHandle,
} from '../components/TurnstileWidget'

export const Route = createFileRoute('/signup')({
  validateSearch: (s: Record<string, unknown>): { next?: string; reason?: string } => ({
    next: typeof s.next === 'string' && s.next.startsWith('/') ? s.next : undefined,
    reason: typeof s.reason === 'string' ? s.reason : undefined,
  }),
  component: SignUpRouteComponent,
})

function SignUpRouteComponent() {
  const navigate = useNavigate()
  const { lang, ui } = useLanguageUi()
  const { session, loading: authLoading, configured } = useAuthState()
  const { next, reason } = Route.useSearch()

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaTimedOut, setCaptchaTimedOut] = useState(false)
  const [turnstileResetKey, setTurnstileResetKey] = useState(0)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const turnstileRef = useRef<TurnstileWidgetHandle | null>(null)
  const turnstileEnabled = isTurnstileEnabled()

  // Never lock out Create Account while Turnstile initializes or runs in mobile fallback mode
  const isSubmitDisabled =
    submitting ||
    !email.trim() ||
    !password ||
    !confirmPassword ||
    !acceptedTerms

  const targetDestination = next && next !== '/login' && next !== '/signup' ? next : '/dashboard'

  useEffect(() => {
    if (!authLoading && session) {
      navigate({ to: targetDestination as '/dashboard' })
    }
  }, [authLoading, session, navigate, targetDestination])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)

    const validation = validateSignUpPayload({
      fullName,
      email,
      password,
      confirmPassword,
    })
    if (!validation.success) {
      setError(validation.error)
      return
    }

    if (!acceptedTerms) {
      setError('You must agree to the Mine Connect Terms of Use and Privacy Policy to create an account.')
      return
    }

    if (turnstileEnabled && !captchaToken) {
      setError(
        captchaTimedOut
          ? 'Security verification could not issue a token in this browser. Tap Retry Verification below or open MineConnect in Chrome / Safari to create your account.'
          : 'Waiting for the security check below to complete (usually 1–2 seconds). Please wait or tap Retry Verification.',
      )
      return
    }

    setSubmitting(true)
    let shouldResetCaptcha = false
    try {
      const res = await signUpWithEmail({
        fullName: validation.data.fullName,
        email: validation.data.email,
        password: validation.data.password,
        confirmPassword,
        termsAcceptedAt: new Date().toISOString(),
        ...(captchaToken ? { captchaToken } : {}),
      })
      if (res.confirmationRequired) {
        setNotice(
          res.error ||
            'Account created! Please check your email inbox to confirm your address, then log in.'
        )
        setPassword('')
        setConfirmPassword('')
        shouldResetCaptcha = Boolean(captchaToken)
      } else if (res.error) {
        setError(formatSafeUserError(res.error, 'Unable to create your account. Please try again.'))
        shouldResetCaptcha = Boolean(captchaToken)
      } else {
        navigate({ to: targetDestination as '/dashboard' })
      }
    } catch (err) {
      setError(
        formatSafeUserError(
          err instanceof Error ? err.message : undefined,
          'Unexpected sign-up error. Please try again.'
        )
      )
      shouldResetCaptcha = Boolean(captchaToken)
    } finally {
      setSubmitting(false)
      if (shouldResetCaptcha) {
        setCaptchaToken('')
        setCaptchaTimedOut(false)
        if (turnstileRef.current) {
          turnstileRef.current.reset()
        } else {
          setTurnstileResetKey((k) => k + 1)
        }
      }
    }
  }

  const reasonBanner =
    reason === 'list_project'
      ? ui(
          'Mandatory Membership Required: Please create a member account or sign in before listing a mining project.',
          'Uanachama Unahitajika: Tafadhali fungua akaunti ya mwanachama au ingia kabla ya kuchapisha mradi wa madini.',
          'Membresía obligatoria: Cree una cuenta o inicie sesión antes de publicar un proyecto minero.',
        )
      : reason === 'request_quote'
        ? ui(
            'Mandatory Membership Required: Please create a member account or sign in to request a service quote.',
            'Uanachama Unahitajika: Tafadhali fungua akaunti ya mwanachama au ingia ili kuomba nukuu ya huduma.',
            'Membresía obligatoria: Cree una cuenta o inicie sesión para solicitar una cotización.',
          )
        : reason === 'membership_required'
          ? ui(
              'Mandatory Membership Required: Access to MineConnect marketplace streams, maps, and due-diligence tools requires an authenticated member account.',
              'Uanachama Unahitajika: Kufikia fursa, ramani na zana za uhakiki za MineConnect kunahitaji akaunti iliyothibitishwa.',
              'Membresía obligatoria: El acceso a MineConnect requiere una cuenta de miembro autenticada.',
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
          <h1 className="font-display break-words text-3xl font-semibold text-[#1C1917]">
            {ui('Create an account', 'Fungua akaunti', 'Crear una cuenta')}
          </h1>
          <p className="mt-1.5 break-words text-sm text-[#57534E]">
            {ui(
              'Create your private mining and investment due-diligence workspace.',
              'Fungua eneo lako binafsi la madini, fursa na uhakiki wa uwekezaji.',
              'Cree su espacio privado de minería e inversión en MineConnect.',
            )}
          </p>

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
              Supabase environment variables (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`) are not configured. Account creation requires an active Supabase connection.
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mt-5 rounded-md border border-moss/40 bg-moss-light px-4 py-3 text-xs font-medium text-moss"
            >
              {notice}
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
            <div className="field-group">
              <label htmlFor="signup-name" className="label">
                {ui('Full Name / Organization', 'Jina Kamili / Kampuni', 'Nombre Completo / Organización')}
              </label>
              <div className="relative">
                <User
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone"
                />
                <input
                  id="signup-name"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={ui(
                    'Enter your full name or registered organization',
                    'Ingiza jina lako kamili au jina la kampuni',
                    'Ingrese su nombre completo u organización',
                  )}
                  className="field !bg-paper/45 !pl-10 text-base"
                />
              </div>
            </div>

            <div>
              <label htmlFor="signup-email" className="label">
                {ui('Email', 'Barua Pepe', 'Correo electrónico')}
              </label>
              <div className="relative">
                <Mail
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone"
                />
                <input
                  id="signup-email"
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

            <div>
              <label htmlFor="signup-password" className="label">
                {ui('Password', 'Nenosiri', 'Contraseña')}
              </label>
              <div className="relative">
                <Lock
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone"
                />
                <input
                  id="signup-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={ui(
                    'Create a strong password (8–64 chars)',
                    'Tengeneza nenosiri imara (herufi 8–64)',
                    'Cree una contraseña segura (8–64 caracteres)',
                  )}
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
              <PasswordStrengthChecklist
                password={password}
                confirmPassword={confirmPassword}
              />
            </div>

            <div>
              <label htmlFor="signup-confirm" className="label">
                {ui('Confirm Password', 'Thibitisha Nenosiri', 'Confirmar Contraseña')}
              </label>
              <div className="relative">
                <Lock
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone"
                />
                <input
                  id="signup-confirm"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={ui(
                    'Re-enter your password',
                    'Ingiza tena nenosiri lako',
                    'Vuelva a ingresar su contraseña',
                  )}
                  className="field !bg-paper/45 !pl-10 !pr-12 text-base"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  aria-label={
                    showConfirmPassword
                      ? 'Hide confirm password'
                      : 'Show confirm password'
                  }
                  className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-stone transition hover:text-ink"
                >
                  {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            {turnstileEnabled && (
              <div className="pt-1">
                <TurnstileWidget
                  ref={turnstileRef}
                  resetKey={turnstileResetKey}
                  timeoutMs={12000}
                  allowMobileFallback={false}
                  showOpenInBrowserHelper
                  theme="light"
                  action="signup"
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
              </div>
            )}

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-ink/12 bg-paper/60 p-3 text-xs leading-relaxed text-ink-3">
              <input
                type="checkbox"
                required
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-ochre"
              />
              <span>
                {ui('I agree to the MineConnect', 'Ninakubaliana na', 'Acepto los')}{' '}
                <a
                  href="/legal/terms-of-use"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-ochre underline hover:text-ochre-dark"
                >
                  {ui('Terms of Use', 'Masharti ya Matumizi', 'Términos de Uso')}
                </a>{' '}
                {ui('and', 'na', 'y')}{' '}
                <a
                  href="/legal/privacy-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-ochre underline hover:text-ochre-dark"
                >
                  {ui('Privacy Policy', 'Sera ya Faragha', 'Política de Privacidad')}
                </a>
                .
              </span>
            </label>

            <button
              type="submit"
              disabled={isSubmitDisabled}
              className="btn-primary mt-2 w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  {ui('Creating account...', 'Inaunda akaunti...', 'Creando cuenta...')}
                </>
              ) : (
                ui('Create an account', 'Fungua akaunti', 'Crear una cuenta')
              )}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-stone">
            {ui('Already have an account?', 'Tayari una akaunti?', '¿Ya tiene una cuenta?')}{' '}
            <Link
              to="/login"
              search={{ next, reason } as unknown as undefined}
              className="font-semibold text-ochre hover:text-ochre-dark hover:underline"
            >
              {ui('Login', 'Ingia', 'Iniciar sesión')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
