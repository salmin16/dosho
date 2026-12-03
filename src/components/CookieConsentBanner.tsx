'use client';

import { useEffect, useState } from 'react';
import { Cookie, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import { useLanguageUi } from '../i18n';

export const COOKIE_CONSENT_STORAGE_KEY = 'mineconnect_cookie_consent_v1';
export const OPEN_COOKIE_SETTINGS_EVENT = 'mineconnect:open-cookie-settings';
export const COOKIE_CONSENT_UPDATED_EVENT = 'mineconnect:cookie-consent-updated';

export interface CookieConsentPreferences {
  strictlyNecessary: true;
  preferences: boolean;
  analytics: boolean;
  updatedAt: string;
  version: '1.0';
}

export function getCookieConsent(): CookieConsentPreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsentPreferences>;
    if (typeof parsed.updatedAt !== 'string') return null;
    return {
      strictlyNecessary: true,
      preferences: Boolean(parsed.preferences),
      analytics: Boolean(parsed.analytics),
      updatedAt: parsed.updatedAt,
      version: '1.0',
    };
  } catch {
    return null;
  }
}

export function hasAnalyticsConsent(): boolean {
  return Boolean(getCookieConsent()?.analytics);
}

export function hasPreferencesConsent(): boolean {
  return Boolean(getCookieConsent()?.preferences);
}

function clearNonEssentialPreferenceStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem('mineconnect.currency.v1');
    window.localStorage.removeItem('dosho_preferred_currency');
    document.cookie = 'mc_currency=; path=/; max-age=0; SameSite=Lax';
  } catch {
    // ignore storage errors
  }
}

export function openCookieSettings(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_COOKIE_SETTINGS_EVENT));
  }
}

function saveCookieConsent(next: {
  preferences: boolean;
  analytics: boolean;
}): CookieConsentPreferences {
  const record: CookieConsentPreferences = {
    strictlyNecessary: true,
    preferences: next.preferences,
    analytics: next.analytics,
    updatedAt: new Date().toISOString(),
    version: '1.0',
  };
  if (typeof window !== 'undefined') {
    try {
      if (!next.preferences) {
        clearNonEssentialPreferenceStorage();
      }
      window.localStorage.setItem(
        COOKIE_CONSENT_STORAGE_KEY,
        JSON.stringify(record)
      );
      window.dispatchEvent(
        new CustomEvent(COOKIE_CONSENT_UPDATED_EVENT, { detail: record })
      );
    } catch {
      // ignore storage errors
    }
  }
  return record;
}

export default function CookieConsentBanner() {
  const { ui } = useLanguageUi();
  const [visible, setVisible] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [allowPreferences, setAllowPreferences] = useState(true);
  const [allowAnalytics, setAllowAnalytics] = useState(false);

  useEffect(() => {
    const existing = getCookieConsent();
    if (!existing) {
      setVisible(true);
    } else {
      setAllowPreferences(existing.preferences);
      setAllowAnalytics(existing.analytics);
    }

    const handleOpenSettings = () => {
      const latest = getCookieConsent();
      setAllowPreferences(latest ? latest.preferences : true);
      setAllowAnalytics(latest ? latest.analytics : false);
      setShowPreferences(true);
      setVisible(true);
    };

    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, handleOpenSettings);
    return () => {
      window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, handleOpenSettings);
    };
  }, []);

  if (!visible) return null;

  const handleAcceptAll = () => {
    saveCookieConsent({ preferences: true, analytics: true });
    setAllowPreferences(true);
    setAllowAnalytics(true);
    setShowPreferences(false);
    setVisible(false);
  };

  const handleRejectOptional = () => {
    saveCookieConsent({ preferences: false, analytics: false });
    setAllowPreferences(false);
    setAllowAnalytics(false);
    setShowPreferences(false);
    setVisible(false);
  };

  const handleSaveCustom = () => {
    saveCookieConsent({
      preferences: allowPreferences,
      analytics: allowAnalytics,
    });
    setShowPreferences(false);
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-modal={showPreferences ? 'true' : 'false'}
      aria-label="Cookie and Storage Preferences"
      className="fixed inset-x-0 bottom-0 z-[70] p-3 sm:p-5"
    >
      <div className="mx-auto w-full max-w-[1920px] px-0 sm:px-2 lg:px-4">
        <div className="mx-auto max-w-6xl rounded-2xl border border-[#D6CEC0] bg-[#FAF8F5] text-[#1C1917] shadow-[0_20px_50px_-20px_rgba(28,25,23,0.22)]">
          {!showPreferences ? (
            <div className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-3.5">
                <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] text-[#B85D19]">
                  <Cookie size={19} />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-lg font-medium text-[#1C1917]">
                    {ui(
                      'Cookie and Storage Preferences',
                      'Mapendeleo ya Vidakuzi na Hifadhi',
                      'Preferencias de Cookies y Almacenamiento',
                    )}
                  </h2>
                  <p className="max-w-2xl text-sm leading-relaxed text-[#3F3F46]">
                    {ui(
                      'MineConnect uses essential session and security storage to keep your account signed in and protect platform integrity. Optional preference and analytics storage stays off unless you choose to enable it.',
                      'MineConnect hutumia hifadhi muhimu ya usalama na kikao ili kulinda akaunti yako na uaminifu wa jukwaa. Hifadhi ya hiari ya mapendeleo na takwimu inabaki imezimwa hadi utakapochagua kuiwasha.',
                      'MineConnect utiliza almacenamiento esencial de sesión y seguridad para mantener su cuenta protegida. El almacenamiento opcional permanece desactivado salvo que decida habilitarlo.',
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:shrink-0">
                <button
                  type="button"
                  onClick={handleRejectOptional}
                  className="min-h-[44px] rounded-xl border border-[#D6CEC0] bg-white px-4 py-2.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917] hover:bg-[#F3EFE6]"
                >
                  {ui('Reject Optional', 'Kataa ya Hiari', 'Rechazar Opcionales')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowPreferences(true)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#B85D19]/45 bg-[#F3EFE6] px-4 py-2.5 text-xs font-semibold text-[#B85D19] transition hover:border-[#B85D19] hover:bg-[#B85D19]/10"
                >
                  <SlidersHorizontal size={14} />
                  <span>{ui('Preferences', 'Mapendeleo', 'Preferencias')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleAcceptAll}
                  className="min-h-[44px] rounded-xl bg-[#B85D19] px-5 py-2.5 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
                >
                  {ui('Accept All', 'Kubali Zote', 'Aceptar Todo')}
                </button>
              </div>
            </div>
          ) : (
            <div className="p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4 border-b border-[#E6DFD3] pb-4">
                <div>
                  <div className="flex items-center gap-2 text-[#B85D19]">
                    <ShieldCheck size={16} />
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-wider">
                      {ui('Storage Controls', 'Udhibiti wa Hifadhi', 'Controles de Almacenamiento')}
                    </span>
                  </div>
                  <h2 className="mt-1 font-display text-xl font-medium text-[#1C1917]">
                    {ui(
                      'Manage Cookie and Browser Storage Preferences',
                      'Simamia Mapendeleo ya Vidakuzi na Hifadhi',
                      'Gestionar Preferencias de Cookies y Almacenamiento',
                    )}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowPreferences(false);
                    if (getCookieConsent()) setVisible(false);
                  }}
                  aria-label={ui('Close cookie preferences', 'Funga mapendeleo', 'Cerrar preferencias')}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#D6CEC0] bg-white text-[#57534E] transition hover:border-[#1C1917] hover:text-[#1C1917]"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="mt-4 space-y-3">
                {/* Essential Session & Security */}
                <div className="flex items-start justify-between gap-4 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6]/70 p-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#1C1917]">
                        {ui(
                          'Essential Session, Language and Security',
                          'Kikao Muhimu, Lugha na Usalama',
                          'Sesión Esencial, Idioma y Seguridad',
                        )}
                      </span>
                      <span className="rounded-full border border-[#B7D7C4] bg-[#E7F3EC] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#14532D]">
                        {ui('Always Active', 'Hai Wakati Wote', 'Siempre Activo')}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#3F3F46]">
                      {ui(
                        'Required to keep your signed-in session and selected interface language active, prevent automated abuse, and protect core account and checkout security.',
                        'Inahitajika kuweka akaunti yako na lugha uliyochagua hai, kuzuia matumizi mabaya na kulinda usalama wa akaunti na malipo.',
                        'Necesario para mantener su sesión e idioma seleccionados, prevenir abusos y proteger la seguridad de cuenta y pagos.',
                      )}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked
                    disabled
                    aria-label="Essential session and security storage always active"
                    className="mt-1 h-5 w-5 accent-[#B85D19] opacity-65"
                  />
                </div>

                {/* Preferences */}
                <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-[#DDD4C4] bg-white p-4 transition hover:border-[#B85D19]/50">
                  <div>
                    <span className="text-sm font-semibold text-[#1C1917]">
                      {ui('Display Currency Preferences', 'Mapendeleo ya Sarafu', 'Preferencias de Moneda')}
                    </span>
                    <p className="mt-1 text-xs leading-relaxed text-[#3F3F46]">
                      {ui(
                        'Remembers your preferred display currency (TZS, USD, EUR) across visits.',
                        'Hukumbuka sarafu unayopendelea (TZS, USD, EUR) unaporudi kwenye jukwaa.',
                        'Recuerda su moneda de visualización preferida (TZS, USD, EUR) entre visitas.',
                      )}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={allowPreferences}
                    onChange={(e) => setAllowPreferences(e.target.checked)}
                    className="mt-1 h-5 w-5 accent-[#B85D19]"
                  />
                </label>

                {/* Analytics */}
                <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-[#DDD4C4] bg-white p-4 transition hover:border-[#B85D19]/50">
                  <div>
                    <span className="text-sm font-semibold text-[#1C1917]">
                      {ui(
                        'Performance and Reliability Analytics',
                        'Takwimu za Utendaji na Uaminifu',
                        'Analítica de Rendimiento y Fiabilidad',
                      )}
                    </span>
                    <p className="mt-1 text-xs leading-relaxed text-[#3F3F46]">
                      {ui(
                        'Helps us measure marketplace performance and improve reliability. Disabled by default until you choose to enable it.',
                        'Hutusaidia kupima utendaji wa jukwaa na kuboresha huduma. Imezimwa kwa chaguomsingi hadi utakapoiwasha.',
                        'Nos ayuda a medir el rendimiento y mejorar la fiabilidad. Desactivado por defecto hasta que lo habilite.',
                      )}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={allowAnalytics}
                    onChange={(e) => setAllowAnalytics(e.target.checked)}
                    className="mt-1 h-5 w-5 accent-[#B85D19]"
                  />
                </label>
              </div>

              <div className="mt-5 flex flex-col justify-end gap-2 border-t border-[#E6DFD3] pt-4 sm:flex-row">
                <button
                  type="button"
                  onClick={handleRejectOptional}
                  className="min-h-[44px] rounded-xl border border-[#D6CEC0] bg-white px-4 py-2.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917] hover:bg-[#F3EFE6]"
                >
                  {ui('Reject Optional', 'Kataa ya Hiari', 'Rechazar Opcionales')}
                </button>
                <button
                  type="button"
                  onClick={handleSaveCustom}
                  className="min-h-[44px] rounded-xl border border-[#B85D19]/55 bg-[#F3EFE6] px-4 py-2.5 text-xs font-semibold text-[#B85D19] transition hover:border-[#B85D19] hover:bg-[#B85D19]/10"
                >
                  {ui('Save Preferences', 'Hifadhi Mapendeleo', 'Guardar Preferencias')}
                </button>
                <button
                  type="button"
                  onClick={handleAcceptAll}
                  className="min-h-[44px] rounded-xl bg-[#B85D19] px-5 py-2.5 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
                >
                  {ui('Accept All', 'Kubali Zote', 'Aceptar Todo')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
