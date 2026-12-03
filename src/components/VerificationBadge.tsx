import { BadgeCheck, CircleSlash, Shield, ShieldAlert, ShieldCheck } from 'lucide-react'
import { type VerificationLevel } from '../data/fixtures'
import { useI18n, useLanguageUi } from '../i18n'
import {
  getVerificationSpec,
  normalizeVerificationLevel,
  VERIFICATION_LEVELS,
  type VerificationLevelCode,
} from '../lib/verificationLevels'

const TONE: Record<VerificationLevel, string> = {
  0: VERIFICATION_LEVELS.L0.badgeClasses,
  1: VERIFICATION_LEVELS.L1.badgeClasses,
  2: VERIFICATION_LEVELS.L2.badgeClasses,
  3: VERIFICATION_LEVELS.L3.badgeClasses,
  4: VERIFICATION_LEVELS.L4.badgeClasses,
}

export function levelTone(level: VerificationLevel | VerificationLevelCode) {
  const spec = getVerificationSpec(level)
  return TONE[spec.level]
}

/**
 * Standardized Verify-Once, Publish-Freely counterparty credibility badge
 * styled in the warm parchment (#F3EFE6 / #FAF8F5) and burnished copper (#B85D19) palette.
 */
export function VerifiedCounterpartyBadge({
  size = 'sm',
  label,
  className = '',
}: {
  size?: 'xs' | 'sm' | 'md'
  label?: string
  className?: string
}) {
  const { ui } = useLanguageUi()
  const resolvedLabel =
    label ||
    ui('Verified Counterparty', 'Mshirika Aliyethibitishwa', 'Contraparte Verificada')
  const sizeClasses =
    size === 'xs'
      ? 'px-2 py-0.5 text-[9.5px]'
      : size === 'md'
        ? 'px-3 py-1 text-[11px]'
        : 'px-2.5 py-0.5 text-[10px]'
  const iconSize = size === 'xs' ? 11 : size === 'md' ? 14 : 12

  return (
    <span
      className={`inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-full border border-[#B7D7C4] bg-[#E7F3EC] font-mono font-semibold uppercase tracking-[0.07em] text-[#14532D] ${sizeClasses} ${className}`}
      title={ui(
        "Verified Counterparty — One-time Admin credibility review completed under MineConnect's Verify-Once, Publish-Freely model",
        'Mshirika Aliyethibitishwa — Uhakiki wa mara moja umekamilika chini ya mfumo wa MineConnect',
        'Contraparte Verificada — Revisión única completada bajo el modelo de MineConnect',
      )}
    >
      <BadgeCheck size={iconSize} strokeWidth={2} className="shrink-0 text-[#14532D]" />
      <span className="truncate">{resolvedLabel}</span>
    </span>
  )
}

export function VerificationLimitsNotice({
  compact = false,
}: {
  level?: VerificationLevel | VerificationLevelCode
  compact?: boolean
}) {
  const { ui } = useLanguageUi()
  return (
    <div
      className={`flex w-full max-w-full min-w-0 items-start gap-2 rounded-lg border border-[#E4DDD0] bg-[#FAF8F5] text-[#44403C] ${
        compact ? 'px-2.5 py-1.5 text-[11px] leading-snug' : 'px-3.5 py-2.5 text-xs leading-relaxed'
      }`}
    >
      <CircleSlash size={compact ? 12 : 14} className="mt-0.5 shrink-0 text-[#B85D19]" />
      <p className="min-w-0 flex-1 break-words">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#1C1917]">
          {ui(
            'Counterparty Verification Scope:',
            'Wigo wa Uthibitishaji wa Mshirika:',
            'Alcance de Verificación:',
          )}
        </span>{' '}
        {ui(
          'MineConnect verifies counterparty identity, registration, or submitted mineral right records once at account level. Independent technical, geological, and Mining Commission cadastre due diligence remains the responsibility of transacting parties.',
          'MineConnect huthibitisha utambulisho, usajili au nyaraka za leseni za madini mara moja katika ngazi ya akaunti. Uhakiki huru wa kiufundi, kijiolojia na kadasta ya Tume ya Madini unabaki kuwa wajibu wa wahusika wa muamala.',
          'MineConnect verifica identidad, registro o documentos de derechos mineros una sola vez a nivel de cuenta. La debida diligencia técnica, geológica y catastral sigue siendo responsabilidad de las partes.',
        )}
      </p>
    </div>
  )
}

export default function VerificationBadge({
  level,
  size = 'sm',
  showQuota = false,
}: {
  level: VerificationLevel | VerificationLevelCode
  size?: 'sm' | 'md'
  showQuota?: boolean
}) {
  const { fixtures } = useI18n()
  const code = normalizeVerificationLevel(level)
  const spec = VERIFICATION_LEVELS[code]
  const meta = fixtures.verificationLevels[spec.level]
  const Icon = spec.level === 0 ? ShieldAlert : spec.level >= 3 ? ShieldCheck : Shield
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border font-mono font-medium uppercase tracking-[0.07em] ${TONE[spec.level]} ${
        size === 'sm' ? 'px-2.5 py-0.5 text-[10px]' : 'px-3 py-1 text-[11px]'
      }`}
      title={`${spec.code} · ${meta?.name ?? spec.title}: ${meta?.description ?? spec.description} (Pilot quota: ${spec.pilotListingQuota})`}
    >
      <Icon size={size === 'sm' ? 12 : 14} strokeWidth={1.75} className="shrink-0" />
      <span className="truncate">
        {spec.code} · {meta?.short ?? spec.short}
        {showQuota ? ` · ${spec.pilotListingQuota} slot${spec.pilotListingQuota === 1 ? '' : 's'}` : ''}
      </span>
    </span>
  )
}
