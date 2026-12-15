// Confirm the complete, fixed selection before sending any request.
export async function resetSelectedCredentials(accounts, { confirm, reset, onSuccess }) {
  if (!accounts.length) return null;
  const names = accounts.map(account => account.usuario).join(', ');
  if (!confirm(`Primera confirmación: restablecer ${accounts.length} cuenta(s): ${names}. La clave temporal será 123 y deberán cambiar usuario y contraseña al ingresar. ¿Continuar?`)) return null;
  if (!confirm(`Segunda confirmación: ¿confirmas restablecer las ${accounts.length} cuenta(s) indicadas? Sus contraseñas actuales dejarán de funcionar. Esta acción no se puede deshacer.`)) return null;
  const succeeded = [];
  const failed = [];
  // Sequential requests avoid flooding the API and preserve individual results.
  for (const account of accounts) {
    try {
      const updated = await reset(account);
      succeeded.push(account);
      onSuccess(updated);
    } catch (error) {
      failed.push({ account, message: error.message || 'No se pudo restablecer' });
    }
  }
  return { succeeded, failed };
}
