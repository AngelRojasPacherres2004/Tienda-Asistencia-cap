export const SECURITY_APP_ID = 'pe.almacenremates.seguridad';
export const SECURITY_APP_BUCKET = 'security-app';
export const SECURITY_APP_MANIFEST = 'android/current.json';
export const MAX_APK_BYTES = 40 * 1024 * 1024;

export function validVersionCode(value) {
  return /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0 && Number(value) <= 2100000000;
}

export function validateSecurityRelease(value) {
  if (!value || value.application_id !== SECURITY_APP_ID
    || !validVersionCode(value.version_code) || !validVersionCode(value.min_version_code)
    || Number(value.min_version_code) > Number(value.version_code)
    || !/^\d+\.\d+\.\d+$/.test(value.version_name || '')
    || !/^[a-f0-9]{64}$/.test(value.sha256 || '')
    || !Number.isSafeInteger(value.size_bytes) || value.size_bytes < 1 || value.size_bytes > MAX_APK_BYTES
    || value.apk_path !== `android/${value.version_code}/seguridad.apk`) {
    throw new Error('La versión de Seguridad no tiene un manifiesto válido.');
  }
  return value;
}

export function requiresSecurityUpdate(release, installedCode) {
  return !validVersionCode(installedCode) || Number(installedCode) < Number(release.min_version_code);
}
