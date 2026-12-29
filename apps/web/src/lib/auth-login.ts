export type MfaRequiredLoginResponse = {
  success: false;
  mfaRequired: true;
  message?: string;
};

export function isMfaRequiredResponse(value: unknown): value is MfaRequiredLoginResponse {
  if (!value || typeof value !== 'object') return false;
  const response = value as Record<string, unknown>;
  return response.success === false && response.mfaRequired === true;
}
