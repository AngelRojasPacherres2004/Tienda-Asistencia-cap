export function filterCredentialAccounts(accounts, { store = '', role = '', search = '' } = {}) {
  const term = search.trim().toLocaleLowerCase('es');
  return accounts.filter(account =>
    (!store || (store === 'unassigned' ? account.tienda_id == null : String(account.tienda_id) === String(store))) &&
    (!role || account.rol === role) &&
    (!term || `${account.nombres} ${account.apellidos} ${account.usuario} ${account.rol}`.toLocaleLowerCase('es').includes(term)));
}
