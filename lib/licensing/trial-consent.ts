import type { Locale } from "@/lib/i18n";

export const TRIAL_TRAINING_CONSENT_VERSION = "2026-12-05-beta";

export function isTrialTrainingConsentComplete(
  metadataConsent?: boolean,
  audioConsent?: boolean,
  chatConsent?: boolean,
): boolean {
  return metadataConsent === true && audioConsent === true && chatConsent === true;
}

export type TrialConsentValidation =
  | { ok: true }
  | { ok: false; code: "consent_required" };

export function validateTrialTrainingConsent(
  metadataConsent?: boolean,
  audioConsent?: boolean,
  chatConsent?: boolean,
): TrialConsentValidation {
  if (isTrialTrainingConsentComplete(metadataConsent, audioConsent, chatConsent)) return { ok: true };
  return { ok: false, code: "consent_required" };
}

export function trialConsentRequiredMessage(locale: Locale): string {
  if (locale === "ar") {
    return "يلزم الموافقة على مشاركة بيانات الأداء والمقاطع الصوتية القصيرة ومحادثات Neyora لتفعيل التجربة المجانية.";
  }
  return "You must agree to share performance metadata, short audio clips, and Neyora chat data to start the free trial.";
}