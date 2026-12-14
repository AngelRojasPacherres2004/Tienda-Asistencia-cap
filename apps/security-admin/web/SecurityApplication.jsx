import { useEffect, useState } from 'react';
import SecurityAdmin from '../../../src/pages/SecurityAdmin';
import { api, clearApiCache } from '../../../src/lib/api';
import { Loading, Notice } from '../../../src/components/UI';
import '../../../src/styles.css';
import { ExternalLink, LogOut, BellRing, ArrowRight, Menu, X, Activity, MessageSquareText, AlertTriangle, Users, ClipboardList } from 'lucide-react';
import version from '../version.json';
import appLogo from './app-logo.svg';
import './security-app.css';

export default function SecurityApplication() {
  const [section, setSection] = useState('trafico'), [drawerOpen, setDrawerOpen] = useState(false);
  const navigation = [['trafico','Tráfico',Activity],['observaciones','Observaciones de tienda',MessageSquareText],['incidencias','Incidencias',AlertTriangle],['todo','Resumen de registros',ClipboardList],['personal','Personal de seguridad',Users]];
  const [user, setUser] = useState(null), [checking, setChecking] = useState(true);
  const [username, setUsername] = useState(''), [password, setPassword] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api('/auth/me').then(result => { if(active) setUser(result.user); }).catch(() => {}).finally(() => { if(active) setChecking(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { const ended = () => { clearApiCache(); setUser(null); setError('Tu sesión terminó. Inicia sesión nuevamente.'); }; window.addEventListener('security-session-ended', ended); return () => window.removeEventListener('security-session-ended', ended); }, []);
  const login = async event => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const result = await api('/auth/login', { method: 'POST', body: { usuario: username, password }, retry: false });
      if (!window.AsisteSecurity.saveToken(result.token, result.user.id)) throw new Error('No se pudo guardar la sesión de forma segura.');
      setPassword(''); clearApiCache(); setUser(result.user); window.AsisteSecurity.sessionChanged();
    } catch(reason) { setError(reason.message); }
    finally { setBusy(false); }
  };
  const logout = () => { window.AsisteSecurity.clearSession(); clearApiCache(); setUser(null); setError(''); };
  const openWebsite = () => window.AsisteSecurity.openWebsite();
  if(checking) return <Loading />;
  return <div className={`security-shell ${user ? "security-shell--sidebar" : ""}`}>
    {user && <><button type="button" className={`security-drawer-backdrop ${drawerOpen ? "is-open" : ""}`} aria-label="Cerrar menú" onClick={()=>setDrawerOpen(false)}/><aside className={`security-sidebar ${drawerOpen ? "is-open" : ""}`} aria-label="Menú principal"><div className="security-sidebar-brand"><img src={appLogo} alt="Asiste" width="36" height="36"/><div><strong>Asiste</strong><small>SEGURIDAD</small></div><button type="button" aria-label="Cerrar menú" onClick={()=>setDrawerOpen(false)}><X size={21}/></button></div><span className="security-nav-label">SUPERVISIÓN</span><nav>{navigation.map(([id,label,Icon])=><button key={id} type="button" className={section===id?"active":""} aria-current={section===id?"page":undefined} onClick={()=>{setSection(id);setDrawerOpen(false);window.scrollTo(0,0);}}><Icon size={21}/><span>{label}</span></button>)}</nav><div className="security-sidebar-bottom"><button type="button" onClick={()=>window.AsisteSecurity?.openOptions?.()}>Opciones de la aplicación</button><button type="button" onClick={openWebsite}><ExternalLink size={19}/>Abrir página web</button><div className="security-sidebar-user"><span>{user.nombres?.slice(0,1)||"A"}</span><div><strong>{user.nombres}</strong><small>Administrador de Seguridad</small></div></div><button type="button" onClick={logout}><LogOut size={19}/>Cerrar sesión</button><small className="security-sidebar-version">Asiste Seguridad · v{version.version_name}</small></div></aside></>}
    <header className="security-shell-header">
      <div className="security-brand">{user && <button type="button" className="security-menu-toggle" aria-label="Abrir menú" aria-expanded={drawerOpen} onClick={()=>setDrawerOpen(true)}><Menu size={23}/></button>}<span className="security-brand-icon"><img src={appLogo} alt="Asiste" width="32" height="32"/></span><div><strong>ASISTE <span>SEGURIDAD</span></strong><small>Centro de supervisión de tiendas</small></div></div>
      <button type="button" className="security-web-button" onClick={openWebsite}><ExternalLink size={17}/><span>Abrir página web</span></button>
    </header>
    <main className="security-shell-main">
      {user ? <>
        <section className="security-welcome"><div><span className="security-kicker">CONTROL CENTRAL</span><h1>Tu centro de seguridad</h1><p>Tráfico, incidencias y observaciones de todas las tiendas.</p></div><div className="security-account"><div><strong>{user.nombres} {user.apellidos}</strong><small>Administrador de Seguridad · v{version.version_name}</small></div><button type="button" onClick={logout} aria-label="Cerrar sesión"><LogOut size={19}/></button></div></section>
        <div className="security-monitor-note"><BellRing size={19}/><span>Las alertas y los requerimientos nuevos se muestran con su tienda de origen. El estado del monitoreo aparece en la barra superior.</span></div>
        <SecurityAdmin user={user} selectedKind={section} onKindChange={setSection} sidebarNavigation/>
      </> : <section className="security-login-layout">
        <div className="security-login-intro"><span className="security-kicker">ALMACÉN DE REMATES</span><h1>Todo bajo<br/>supervisión.</h1><p>La información de tus tiendas, organizada para responder a tiempo.</p><div className="security-login-feature"><BellRing size={21}/><div><strong>Atención a lo importante</strong><span>Alertas, requerimientos e incidencias en un solo lugar.</span></div></div><span className="security-version">Aplicación de Seguridad · v{version.version_name}</span></div>
        <form onSubmit={login} className="security-login-card">
          <span className="security-login-shield"><img src={appLogo} alt="Asiste" width="36" height="36"/></span><h2>Bienvenido</h2><p>Ingresa con tu cuenta de administrador de Seguridad.</p>
          {error && <Notice type="error">{error}</Notice>}
          <label>Usuario<input value={username} onChange={event=>setUsername(event.target.value)} autoComplete="username" autoCapitalize="none" placeholder="Tu usuario" required maxLength={49}/></label>
          <label>Contraseña<input type="password" value={password} onChange={event=>setPassword(event.target.value)} autoComplete="current-password" placeholder="Tu contraseña" required maxLength={256}/></label>
          <button className="security-login-submit" disabled={busy}>{busy?'Ingresando…':'Ingresar al panel'}<ArrowRight size={18}/></button>
          <div className="security-login-hint"><BellRing size={15}/><span>Notificaciones habilitadas para recibir avisos de las tiendas.</span></div>
        </form>
      </section>}
    </main>
    <footer className="security-shell-footer"><span>Almacén de Remates · Seguridad</span><button type="button" onClick={openWebsite}>Ir a la página principal <ExternalLink size={13}/></button></footer>
  </div>;
}
