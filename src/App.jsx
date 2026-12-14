import MarketingSettings from './pages/MarketingSettings';
import { canAccessSection, firstAllowedSection } from '../shared/section-catalog.js';
import { isCommercialSummaryOnly } from '../shared/commercial-summary-only.js';
import { Component, Fragment, lazy, Suspense, useEffect, useRef, useState } from "react";
import { api, clearApiCache, lockStoreContext, setStoreContext } from "./lib/api";
import { consumeStoreNavigation, restartStoreNavigation } from "./lib/storeNavigation";
import Layout from "./components/Layout";
import { Loading, Notice } from "./components/UI";
import RequiredCredentialChange from "./components/RequiredCredentialChange";

const Login = lazy(() => import("./pages/Login"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const CommercialPersonnel = lazy(() => import("./pages/CommercialPersonnel"));
const MetasComerciales = lazy(() => import("./pages/MetasComerciales"));
const CommercialPortal = lazy(() => import("./pages/CommercialPortal"));
const Usuarios = lazy(() => import("./pages/Usuarios"));
const Tiendas = lazy(() => import("./pages/Tiendas"));
const Cursos = lazy(() => import("./pages/Cursos"));
const Documentos = lazy(() => import("./pages/Documentos"));
const Asistencias = lazy(() => import("./pages/Asistencias"));
const Capacitaciones = lazy(() => import("./pages/Capacitaciones"));
const MiAsistencia = lazy(() => import("./pages/MiAsistencia"));
const StoreTraining = lazy(() => import("./pages/StoreTraining"));
const MisCapacitaciones = lazy(() => import("./pages/MisCapacitaciones"));
const Profile = lazy(() => import("./pages/Profile"));
const GestionTienda = lazy(() => import("./pages/GestionTienda"));
const TraficoSeguridad = lazy(() => import("./pages/TraficoSeguridad"));
const SecurityLogs = lazy(() => import("./pages/SecurityLogs"));
const IncidenciasSeguridad = lazy(() => import("./pages/IncidenciasSeguridad"));
const MiTienda = lazy(() => import("./pages/MiTienda"));
const Clusters = lazy(() => import("./pages/Clusters"));
const CoberturasEspeciales = lazy(() => import("./pages/CoberturasEspeciales"));
const MiTiendaGestion = lazy(() => import("./pages/MiTiendaGestion"));
const Personal = lazy(() => import("./pages/Personal"));
const ZonalModule = lazy(() => import("./pages/ZonalModule"));
const Reportes = lazy(() => import("./pages/Reportes"));
const CoachSalesReports = lazy(() => import("./pages/CoachSalesReports"));
const HistorialMovimientos = lazy(() => import("./pages/HistorialMovimientos"));
const AjustesZonal = lazy(() => import("./pages/AjustesZonal"));
const Marketing = lazy(() => import("./pages/Marketing"));
const RmsBatchUpload = lazy(() => import("./pages/RmsBatchUpload"));
const SecurityAdmin = lazy(() => import("./pages/SecurityAdmin"));
const CredentialPermissions = lazy(() => import("./pages/CredentialPermissions"));
const SystemsMaintenance = lazy(() => import("./pages/SystemsMaintenance"));

const homePageByRole = {
  gerencia_general: "dashboard", gerente_comercial: "dashboard", administrador_seguridad: "seguridad-central", sistemas: "sistemas", asistente_comercial: "sistemas", marketing: "marketing-inicio", coach: "dashboard", jefe_zonal: "dashboard",
  jefe_tienda: "dashboard", asistente_tienda: "dashboard", trabajador: "mi-asistencia", vendedor: "mi-asistencia", asistente: "mi-asistencia", caja: "mi-asistencia", almacenero: "mi-asistencia", jefe_area: "mi-asistencia", seguridad: "seguridad-trafico", jefe_seguridad: "seguridad-trafico",
};

class PageErrorBoundary extends Component {
  state = { error: null, retry: 0 };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error("Error al cargar la sección:", error); }
  render() {
    if (this.state.error) return <div className="notice notice--error" role="alert"><span>No se pudo abrir esta sección.</span><button type="button" className="button button--ghost button--small" onClick={() => this.setState((state) => ({ error: null, retry: state.retry + 1 }))}>Reintentar</button></div>;
    return <Fragment key={this.state.retry}>{this.props.children}</Fragment>;
  }
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [page, setPage] = useState("dashboard");
  const [switchingStore, setSwitchingStore] = useState(false);
  const [sessionNotice, setSessionNotice] = useState("");
  const sessionRequest = useRef(0);

  useEffect(() => { window.AsisteSecurity?.sessionChanged(); }, [user?.id]);

  useEffect(() => {
    let active = true;
    api("/auth/me")
      .then(({ user: account }) => {
        if (!active) return;
        setStoreContext(account);
        setUser(account);
        const navigation = consumeStoreNavigation(account);
        const nextPage = navigation?.page === "seguridad" && ["seguridad", "jefe_seguridad"].includes(account.rol)
          ? "seguridad-trafico" : navigation?.page;
        setPage(canAccessSection(account, nextPage) ? nextPage : firstAllowedSection(account));
        setSessionNotice(navigation?.notice || "");
      })
      .catch(() => { if (active) setUser(null); })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user?.id || switchingStore) return;
    let active = true, pending = false;
    const refresh = async event => {
      if (pending) return;
      pending = true;
      const request = ++sessionRequest.current;
      try {
        const { user: account } = await api("/auth/me");
        if (!active || request !== sessionRequest.current) return;
        if (user.rol === "jefe_tienda" && Number(account.tienda_id) !== Number(user.tienda_id)) {
          lockStoreContext();
          restartStoreNavigation(account, page, event?.detail || (account.apoyo_revocado ? "El apoyo se deshabilitó. Se ha restablecido tu tienda principal." : "La tienda activa cambió en otra ventana. Se actualizó esta vista."));
          return;
        }
        if (JSON.stringify(account.secciones_permitidas) !== JSON.stringify(user.secciones_permitidas) || isCommercialSummaryOnly(account) !== isCommercialSummaryOnly(user)) {
          clearApiCache();
          setPage(firstAllowedSection(account));
          setSessionNotice("Sistemas actualizó tu acceso a las secciones.");
        }
        setStoreContext(account);
        setUser(current => JSON.stringify(current) === JSON.stringify(account) ? current : account);
        if (account.apoyo_revocado || event?.detail) setSessionNotice(event?.detail || "El apoyo se deshabilitó. Se ha restablecido tu tienda principal.");
      } catch (err) {
        if (active && request === sessionRequest.current && err.status === 401) { setStoreContext(null); setUser(null); }
      } finally { pending = false; }
    };
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("account-access-changed", refresh);
    window.addEventListener("store-access-changed", refresh);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("focus", refresh); window.removeEventListener("account-access-changed", refresh); window.removeEventListener("store-access-changed", refresh); };
  }, [user, page, switchingStore]);

  const login = (account) => {
    setStoreContext(account);
    setUser(account);
    setPage(firstAllowedSection(account) || homePageByRole[account.rol]);
  };
  const logout = async () => {
    ++sessionRequest.current;
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    setStoreContext(null);
  };
  const changeStore = async storeId => {
    if (switchingStore || Number(storeId) === Number(user.tienda_id)) return;
    ++sessionRequest.current;
    lockStoreContext();
    setSwitchingStore(true); setSessionNotice("");
    let restarting = false;
    try {
      const { user: account } = await api("/auth/tienda", { method: "POST", body: { tienda_id: Number(storeId) } });
      // A fresh page prevents an old upload/save continuation from inheriting the new store.
      restarting = true;
      restartStoreNavigation(account, page);
    } catch (err) {
      setSessionNotice(err.message);
      // A grant may have been revoked while the selector was open.
      const result = await api("/auth/me").catch(() => null);
      if (result && Number(result.user.tienda_id) !== Number(user.tienda_id)) {
        restarting = true;
        restartStoreNavigation(result.user, page, err.message);
      } else {
        setStoreContext(result?.user || user);
        if (result) setUser(result.user);
      }
    } finally { if (!restarting) setSwitchingStore(false); }
  };

  if (checking) return <div className="splash"><Loading label="Preparando tu espacio…" /></div>;
  if (!user) return <Suspense fallback={<div className="splash"><Loading /></div>}><Login onLogin={login} /></Suspense>;
  if (user.cambio_credenciales_pendiente) return <RequiredCredentialChange user={user} onComplete={account => { setStoreContext(account); setUser(account); }} onLogout={logout} />;

  const isStoreManagement = ["jefe_tienda", "asistente_tienda"].includes(user.rol);
  const storeHome = isStoreManagement
    ? <CommercialPortal user={user} onNavigate={setPage} storeContextId={user.tienda_id} onStoreChange={changeStore} switchingStore={switchingStore} />
    : <MiTienda user={user} onNavigate={setPage} />;
  const permittedPage = canAccessSection(user, page) ? page : firstAllowedSection(user);
  const content = {
    transferencia: ["gerente_comercial", "jefe_zonal", "jefe_tienda", "asistente_tienda"].includes(user.rol)
      ? <CommercialPortal key="transferencia" transferOnly user={user} onNavigate={setPage} storeContextId={isStoreManagement ? user.tienda_id : null} onStoreChange={changeStore} switchingStore={switchingStore} /> : <Dashboard user={user} />,
    dashboard: ["gerencia_general", "gerente_comercial", "jefe_zonal", "jefe_tienda", "asistente_tienda", "coach"].includes(user.rol)
      ? <CommercialPortal user={user} onNavigate={setPage} storeContextId={isStoreManagement ? user.tienda_id : null} onStoreChange={changeStore} switchingStore={switchingStore} /> : ["sistemas", "asistente_comercial"].includes(user.rol) ? <RmsBatchUpload /> : <Dashboard user={user} />,
    "asiste-operativo": user.rol === "gerente_comercial" ? <CommercialPortal user={user} onNavigate={setPage} /> : user.rol === "jefe_zonal" || isStoreManagement ? storeHome : <Dashboard user={user} />,
    "metas-comerciales": user.rol === "gerente_comercial" ? <MetasComerciales /> : <Dashboard user={user} />,
    documentos: <Documentos />,
    usuarios: user.rol === "gerente_comercial" ? <CommercialPersonnel user={user} /> : isStoreManagement ? <Personal user={user} /> : <Usuarios user={user} />,
    tiendas: <Tiendas user={user} />,
    clusters: <Clusters />,
    cursos: <Cursos user={user} />,
    asistencias: <Asistencias user={user} />,
    capacitaciones: isStoreManagement ? <StoreTraining key="equipo" user={user} /> : <Capacitaciones user={user} />,
    "mi-asistencia": <MiAsistencia />,
    "mis-capacitaciones": isStoreManagement ? <StoreTraining key="mis" user={user} initialView="mis" /> : <MisCapacitaciones />,
    profile: <Profile />,
    gestion: <GestionTienda user={user} />,
    "seguridad-central": user.rol === "administrador_seguridad" ? <SecurityAdmin user={user} /> : <Dashboard user={user} />,
    "seguridad-trafico": <TraficoSeguridad user={user} />,
    "seguridad-incidencias": <IncidenciasSeguridad user={user} />,
    "seguridad-control-personal": <SecurityLogs key="personal" kind="personal" />,
    "seguridad-observaciones": <SecurityLogs key="observaciones" kind="observaciones" />,
    "seguridad-transporte": <SecurityLogs key="transporte" kind="transporte" />,
    "mi-tienda": isStoreManagement ? storeHome : <Dashboard user={user} />,
    "mi-tienda-gestion": isStoreManagement ? <MiTiendaGestion /> : storeHome,
    "incidencias-tienda": isStoreManagement ? storeHome : <Dashboard user={user} />,
    coberturas: <CoberturasEspeciales />,
    "zonal-personal": <Usuarios user={user} zonalTeam />,
    "zonal-asistencia": <ZonalModule section="asistencia" user={user} />,
    "zonal-supervisiones": <ZonalModule section="supervisiones" user={user} />,
    "zonal-incidencias": <ZonalModule section="incidencias" user={user} />,
    reportes: user.rol === "coach" ? <CoachSalesReports user={user}/> : <Reportes user={user} />,
    historial: <HistorialMovimientos user={user} />,
    "ajustes-zonal": ["jefe_zonal", "gerencia_general", "gerente_comercial"].includes(user.rol) ? <AjustesZonal general={["gerencia_general", "gerente_comercial"].includes(user.rol)} /> : <Profile />,
    "marketing-inicio": <Marketing section="inicio" />,
    "marketing-personal": <Marketing section="personal" />,
    "marketing-asistencia": <Marketing section="asistencia" />,
    "marketing-validacion": <Marketing section="validacion" />,
    "marketing-incidencias": <Marketing section="incidencias" />,
    "marketing-capacitaciones": <Marketing section="capacitaciones" />,
    "marketing-campanas": <Marketing section="campanas" />,
    "marketing-ajustes": <MarketingSettings />,
    "marketing-seguidores": <Marketing section="seguidores" />,
    "marketing-servicios": <Marketing section="servicios" />,
    sistemas: ["sistemas", "asistente_comercial"].includes(user.rol) ? <RmsBatchUpload /> : <Dashboard user={user} />,
    "sistemas-credenciales": user.rol === "sistemas" ? <CredentialPermissions /> : <Dashboard user={user} />,
    "sistemas-registros": user.rol === "sistemas" ? <SystemsMaintenance /> : <Dashboard user={user} />,
  }[permittedPage] || <Dashboard user={user} />;

  return (
    <Layout user={user} page={permittedPage} onNavigate={setPage} onLogout={logout} onStoreChange={changeStore} switchingStore={switchingStore}>
      {sessionNotice && <Notice type="error" onClose={() => setSessionNotice("")}>{sessionNotice}</Notice>}
      {switchingStore ? <Loading label="Cambiando de tienda…" /> : <PageErrorBoundary key={`${user.id}:${user.tienda_id}:${page}`}><Suspense fallback={<Loading />}>{content}</Suspense></PageErrorBoundary>}
    </Layout>
  );
}
