import { sectionsForRole } from '../../shared/section-catalog.js';
import { useEffect, useMemo, useRef, useState } from "react";
import { KeyRound, Search } from "lucide-react";
import { api } from "../lib/api";
import { resetSelectedCredentials } from "../lib/resetSelectedCredentials";
import { filterCredentialAccounts } from "../lib/credentialAccountFilters";
import { Loading, Notice, PageHeader } from "../components/UI";
import "./credential-permissions.css";


export default function CredentialPermissions() {
  const [accounts, setAccounts] = useState([]);
  const [search, setSearch] = useState("");
  const [storeFilter, setStoreFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyAccounts, setBusyAccounts] = useState({});
  const [accessDrafts, setAccessDrafts] = useState({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const bulkLock = useRef(false);

  useEffect(() => {
    let active = true;
    api("/systems/credential-permissions")
      .then(result => { if (active) setAccounts(result.accounts || []); })
      .catch(failure => { if (active) setError(failure.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const stores = useMemo(() => [...new Map(accounts.filter(account => account.tienda_id != null).map(account => [String(account.tienda_id), { id: String(account.tienda_id), name: account.tiendas?.nombre || `Tienda ${account.tienda_id}` }])).values()].sort((a, b) => a.name.localeCompare(b.name, "es")), [accounts]);
  const roles = useMemo(() => [...new Set(accounts.map(account => account.rol).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")), [accounts]);
  const filtered = useMemo(() => filterCredentialAccounts(accounts, { store: storeFilter, role: roleFilter, search }), [accounts, search, storeFilter, roleFilter]);

  function changeStore(value) {
    setStoreFilter(value);
    setRoleFilter("");
    setSearch("");
    setSelectedIds([]);
  }

  const setAccountBusy = (id, action) => setBusyAccounts(previous => ({ ...previous, [id]: action }));
  const mergeAccount = updated => setAccounts(previous => previous.map(item => item.id === updated.id ? { ...item, ...updated } : item));
  const anyBusy = bulkBusy || Object.values(busyAccounts).some(Boolean);
  const allVisibleSelected = filtered.length > 0 && filtered.every(account => selectedIds.includes(account.id));

  async function resetSelection() {
    if (bulkLock.current || anyBusy || !selectedIds.length) return;
    const selected = accounts.filter(account => selectedIds.includes(account.id));
    bulkLock.current = true;
    setBulkBusy(true);
    try {
      const result = await resetSelectedCredentials(selected, {
        confirm: text => window.confirm(text),
        reset: async account => {
          const result = await api(`/systems/credential-permissions/${account.id}`, {
            method: "PATCH", body: { enabled: true },
          });
          return result.account;
        },
        onSuccess: mergeAccount,
      });
      if (!result) return;
      setMessage(result.succeeded.length ? `${result.succeeded.length} cuenta(s) restablecidas. La clave temporal es 123; deberán cambiar usuario y contraseña al ingresar.` : "");
      setError(result.failed.length ? `No se restablecieron: ${result.failed.map(item => `${item.account.usuario}: ${item.message}`).join("; ")}` : "");
      setSelectedIds(result.failed.map(item => item.account.id));
    } finally {
      bulkLock.current = false;
      setBulkBusy(false);
    }
  }

  async function saveModuleAccess(account) {
    const sections = Object.hasOwn(accessDrafts, account.id) ? accessDrafts[account.id] : account.secciones_permitidas ?? (account.acceso_solo_resumen_comercial ? ["dashboard"] : null);
    if (bulkLock.current || busyAccounts[account.id] || JSON.stringify(sections) === JSON.stringify(account.secciones_permitidas ?? null)) return;
    setAccountBusy(account.id, "save"); setError(""); setMessage("");
    try {
      const { account: updated } = await api(`/systems/module-permissions/${account.id}`, {
        method: "PATCH", body: { sections },
      });
      mergeAccount(updated);
      setAccessDrafts(previous => {
        const next = { ...previous };
        delete next[account.id];
        return next;
      });
      setMessage(`Secciones actualizadas para ${account.usuario}: ${updated.secciones_permitidas ? "secciones seleccionadas" : "acceso según su rol"}.`);
    } catch (failure) { setError(failure.message); }
    finally { setAccountBusy(account.id, null); }
  }

  async function resetCredentials(account) {
    if (bulkLock.current || busyAccounts[account.id]) return;
    if (!window.confirm(`Se restablecerá el acceso de ${account.usuario} a la clave temporal 123. Al ingresar deberá cambiar usuario y contraseña. ¿Continuar?`)) return;
    setAccountBusy(account.id, "reset"); setError(""); setMessage("");
    try {
      const { account: updated } = await api(`/systems/credential-permissions/${account.id}`, {
        method: "PATCH", body: { enabled: true },
      });
      mergeAccount(updated);
      setMessage(`Acceso restablecido para ${account.usuario}. La clave temporal es 123; al iniciar sesión deberá cambiar usuario y contraseña.`);
    } catch (failure) { setError(failure.message); }
    finally { setAccountBusy(account.id, null); }
  }

  return <div className="credential-permissions">
    <PageHeader eyebrow="Sistemas" title="Acceso y credenciales" />
    {error && <Notice type="error" onClose={() => setError("")}>{error}</Notice>}
    {message && <Notice onClose={() => setMessage("")}>{message}</Notice>}
    <section className="credential-permissions__card">
      <div className="credential-permissions__heading"><KeyRound size={22}/><h2>Permisos por cuenta</h2></div>
      <p>Elige <strong>Según su rol</strong> o marca las secciones que podrá usar cada cuenta. Solo se ofrecen funciones de su rol. Guarda el cambio en la fila de la persona.</p>
      <p className="credential-permissions__help">Si habilitas únicamente Resumen comercial, el dashboard queda en modo lectura. Sistemas conserva Acceso y credenciales para evitar bloquear su administración. Guardar secciones conserva su usuario y contraseña. El botón «Restablecer a 123» cambia las credenciales y exige renovarlas en el siguiente ingreso.</p>
      <label className="credential-permissions__search"><Search size={18}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar persona, usuario o rol" aria-label="Buscar cuenta"/></label>
      <div className="credential-permissions__filters">
        <label>Tienda<select value={storeFilter} disabled={loading || anyBusy} onChange={event => changeStore(event.target.value)}><option value="">Todas las tiendas</option><option value="unassigned">Sin tienda asignada</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label>Rol<select value={roleFilter} disabled={loading || bulkBusy} onChange={event => setRoleFilter(event.target.value)}><option value="">Todos los roles</option>{roles.map(role => <option key={role} value={role}>{role.replaceAll("_", " ")}</option>)}</select></label>
        <button type="button" className="button button--ghost button--small" disabled={anyBusy || (!storeFilter && !roleFilter && !search)} onClick={() => changeStore("")}>Limpiar filtros</button>
      </div>
      <div className="credential-permissions__bulk" aria-busy={bulkBusy}>
        <label><input type="checkbox" checked={allVisibleSelected} disabled={loading || anyBusy || !filtered.length} onChange={event => setSelectedIds(previous => event.target.checked ? [...new Set([...previous, ...filtered.map(account => account.id)])] : previous.filter(id => !filtered.some(account => account.id === id)))}/>Seleccionar resultados visibles ({filtered.length})</label>
        <span role="status">{selectedIds.length} seleccionada(s){bulkBusy ? " · Restableciendo…" : ""}</span>
        <button type="button" className="button button--ghost button--small" disabled={anyBusy || !selectedIds.length} onClick={() => setSelectedIds([])}>Limpiar selección</button>
        <button type="button" className="button button--primary button--small" disabled={loading || anyBusy || !selectedIds.length} onClick={resetSelection}>Restablecer seleccionadas a 123</button>
        <small>Se pedirá confirmación dos veces. Al cambiar de tienda se limpian la búsqueda, el rol y la selección. Al buscar o filtrar por rol, la selección incluye también las cuentas seleccionadas que no estén visibles.</small>
      </div>
      {loading ? <Loading /> : <div className="credential-permissions__table-wrap"><table>
        <thead><tr><th>Seleccionar</th><th>Persona</th><th>Usuario</th><th>Tienda</th><th>Rol</th><th>Estado</th><th>Secciones permitidas</th><th>Credenciales</th></tr></thead>
        <tbody>{filtered.map(account => {
          const saved = account.secciones_permitidas ?? (account.acceso_solo_resumen_comercial ? ["dashboard"] : null);
          const draft = Object.hasOwn(accessDrafts, account.id) ? accessDrafts[account.id] : saved;
          const changed = JSON.stringify(draft) !== JSON.stringify(saved);
          const busy = bulkBusy ? "bulk" : busyAccounts[account.id];
          return <tr key={account.id}>
            <td data-label="Seleccionar"><input type="checkbox" aria-label={`Seleccionar ${account.usuario}`} checked={selectedIds.includes(account.id)} disabled={anyBusy} onChange={event => setSelectedIds(previous => event.target.checked ? [...previous, account.id] : previous.filter(id => id !== account.id))}/></td>
            <td data-label="Persona">{account.nombres} {account.apellidos}</td><td data-label="Usuario">{account.usuario}</td><td data-label="Tienda">{account.tiendas?.nombre || (account.tienda_id == null ? "Sin tienda asignada" : `Tienda ${account.tienda_id}`)}</td><td data-label="Rol">{account.rol.replaceAll("_", " ")}</td>
            <td data-label="Estado">{account.cambio_credenciales_pendiente ? "Cambio obligatorio pendiente" : "Activo"}</td>
            <td data-label="Secciones permitidas"><div className="credential-permissions__access">
              <select aria-label={`Modo de acceso de ${account.usuario}`} value={draft === null ? "role" : "custom"} disabled={Boolean(busy)} onChange={event => setAccessDrafts(previous => ({ ...previous, [account.id]: event.target.value === "role" ? null : sectionsForRole(account.rol).map(item => item.id) }))}>
                <option value="role">Según su rol</option><option value="custom">Elegir secciones</option>
              </select>
              {draft !== null && <fieldset className="credential-permissions__sections"><legend>Secciones de {account.usuario}</legend>{sectionsForRole(account.rol).map(section => <label key={section.id}><input type="checkbox" checked={draft.includes(section.id)} disabled={Boolean(busy) || (account.rol === "sistemas" && section.id === "sistemas-credenciales")} onChange={event => setAccessDrafts(previous => ({...previous, [account.id]: event.target.checked ? [...draft, section.id] : draft.filter(id => id !== section.id)}))}/>{section.label}</label>)}</fieldset>}
              <button type="button" className="button button--primary button--small" disabled={!changed || Boolean(busy) || draft?.length === 0} aria-label={`Guardar secciones de ${account.usuario}`} onClick={() => saveModuleAccess(account)}>{busy === "save" ? "Guardando…" : "Guardar"}</button>
              {changed && <small className="credential-permissions__pending">Cambio sin guardar</small>}
            </div></td>
            <td data-label="Credenciales"><button type="button" className="button button--ghost button--small" disabled={Boolean(busy)} onClick={() => resetCredentials(account)}>{busy === "reset" ? "Restableciendo…" : "Restablecer a 123"}</button></td>
          </tr>;
        })}</tbody>
      </table>{!filtered.length && <p className="credential-permissions__empty">No hay cuentas que coincidan.</p>}</div>}
    </section>
  </div>;
}
