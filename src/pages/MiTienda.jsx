import { attendanceDayIndex, attendancePersonId, PRESENT_STATES } from "../../shared/attendance.js";
import { employmentPeriods, rotationCounts } from "../../shared/metrics.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CalendarCheck2, ChevronLeft, ChevronRight, FileClock, SlidersHorizontal, GraduationCap, Maximize2, Minimize2, RotateCcw, Users, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, formatDate, todayISO } from "../lib/api";
import { demoTrafficTotal, demoZonalComparison, isOperationalDemo } from "../lib/operationalDemo";
import { exportExcel } from "../lib/excelExport";
import { createMouseDragScroll } from "../lib/mouseDragScroll";
import { Loading, Notice, Pagination } from "../components/UI";
import TrafficHourMatrix from "../components/TrafficHourMatrix";
import { WorkerInsightsPanels } from "./Dashboard";

export default function MiTienda({ user, onNavigate, view = "summary", renderSections, storeContextId = "all", allowedStoreIds = null }) {
  const isZonal = user.rol === "jefe_zonal";
  const isStoreAdmin = ["jefe_tienda", "asistente_tienda"].includes(user.rol);
  const showAnalytics = !isStoreAdmin || view === "commercial";
  const showSummary = view !== "commercial";
  const allowedStoreKey = JSON.stringify(allowedStoreIds);
  const [stores, setStores] = useState([]); const [storeId, setStoreId] = useState(isZonal ? storeContextId : user.tienda_id || "");
  const [zonalAlerts, setZonalAlerts] = useState(null);
  const [profile, setProfile] = useState(null); const [summary, setSummary] = useState(null); const [people, setPeople] = useState([]); const [documents, setDocuments] = useState([]); const [errors, setErrors] = useState([]); const [notice, setNotice] = useState(null);
  const [salesForecast, setSalesForecast] = useState(null); const [salesForecastError, setSalesForecastError] = useState("");
  const [dashboardKey, setDashboardKey] = useState(0); const dashboardRequestId = useRef(0);
  const currentPeriodDate = todayISO();
  const [matrixPeriod, setMatrixPeriod] = useState({ year: currentPeriodDate.slice(0, 4), monthNumber: currentPeriodDate.slice(5, 7), week: "", day: "" });
  useEffect(() => { if (dashboardKey) setMatrixPeriod({ year: currentPeriodDate.slice(0, 4), monthNumber: currentPeriodDate.slice(5, 7), week: "", day: "" }); }, [dashboardKey, currentPeriodDate]);
  const loadDashboard = useCallback(() => {
    if (isZonal && (storeId === "all" || !storeId)) return Promise.resolve();
    const requestId = ++dashboardRequestId.current;
    const suffix = isZonal ? `?tienda_id=${storeId}` : "";
    const selectedStore = stores.find((store) => String(store.id) === String(storeId));
    setSalesForecast(null); setSalesForecastError("");
    const profileRequest = isZonal ? Promise.resolve({ tienda_nombre: selectedStore?.nombre, tienda_direccion: selectedStore?.direccion, tienda_alquiler_mensual: selectedStore?.alquiler_mensual }) : api("/perfil");
    const peopleRequest = api(`/personal/resumen${suffix}`);
    const essential = Promise.all([profileRequest, api(`/operaciones/resumen${suffix}`), peopleRequest])
      .then(([p, s, team]) => { if (requestId !== dashboardRequestId.current) return; setProfile(p); setSummary(isOperationalDemo() ? { ...s, trafico_hoy: demoTrafficTotal({ id: storeId || user.tienda_id }, [todayISO()]) } : s); setPeople(team); setNotice(null); })
      .catch((e) => { if (requestId === dashboardRequestId.current) setNotice({ type: "error", text: e.message }); });
    Promise.allSettled([api(`/documentos-alertas${suffix}`), showAnalytics && !isStoreAdmin ? api(`/errores-personal${suffix}`) : Promise.resolve([]), showAnalytics ? api(`/operaciones/pronostico-ventas${suffix}`) : Promise.resolve(null)])
      .then(([docs, errorRows, forecast]) => { if (requestId !== dashboardRequestId.current) return; setDocuments(docs.status === "fulfilled" ? docs.value : []); setErrors(errorRows.status === "fulfilled" ? errorRows.value : []); if (forecast.status === "fulfilled") setSalesForecast(forecast.value); else setSalesForecastError(forecast.reason?.message || "No se pudo calcular el pronóstico de ventas."); });
    return essential;
  }, [isZonal, storeId, stores, user.tienda_id, showAnalytics, isStoreAdmin]);
  useEffect(() => { if (!isZonal) return; let active = true; const allowed = JSON.parse(allowedStoreKey); api("/tiendas").then((rows) => { if (!active) return; const scoped = allowed ? rows.filter(store => allowed.includes(String(store.id))) : rows; setStores(scoped); setStoreId(current => current === "all" || scoped.some(store => String(store.id) === String(current)) ? current : "all"); }).catch((e) => { if (active) setNotice({ type: "error", text: e.message }); }); return () => { active = false; }; }, [isZonal, allowedStoreKey]);
  useEffect(() => { if (!isZonal) return; api("/zonal/asistencia").then((attendance) => setZonalAlerts({ attendance })).catch(() => setZonalAlerts(null)); }, [isZonal]);
  useEffect(() => { loadDashboard(); }, [loadDashboard]);
  const changeStore = (value) => { dashboardRequestId.current += 1; setProfile(null); setSummary(null); setSalesForecast(null); setSalesForecastError(""); setNotice(null); setStoreId(value); };
  if (isZonal && storeId === "all") return <section className="store-dashboard-shell is-light">
    {notice && <Notice type={notice.type}>{notice.text}</Notice>}
    <ZonalStoreComparison user={user} stores={stores} refreshKey={dashboardKey} onSelectStore={changeStore} />
  </section>;
  if (!profile || !summary) { const pending = notice ? <div className="commercial-load-error"><Notice type="error">{notice.text}</Notice><button type="button" className="button button--ghost" onClick={loadDashboard}>Reintentar</button></div> : <Loading />; return renderSections ? renderSections({ demand: pending }) : pending; }
  const storeName = profile.tienda_nombre || "Tienda asignada";
  const expiring = documents
    .filter((document) => {
      if (!document.fecha_vencimiento) return false;
      const remainingDays = daysUntil(document.fecha_vencimiento);
      return remainingDays >= 0 && remainingDays <= Number(document.dias_alerta || 30);
    })
    .sort((a, b) => a.fecha_vencimiento.localeCompare(b.fecha_vencimiento));
  const exportSummary = () => exportExcel(`resumen-${storeName}.xlsx`, [{ indicador: "Tienda", valor: storeName }, { indicador: "Personal activo", valor: summary.personal_activo ?? people.filter((p) => p.estado === "activo").length }, ...(!isStoreAdmin ? [{ indicador: "Incidencias", valor: summary.incidencias }, { indicador: "Amonestaciones", valor: summary.amonestaciones }] : []), ...(!isStoreAdmin ? [{ indicador: "Errores", valor: summary.errores }] : []), { indicador: "Documentos por vencer", valor: summary.documentos_por_vencer }], "Resumen");
  const activePeople = people.filter((person) => person.estado === "activo");
  const employees = activePeople.filter((person) => ["trabajador", "vendedor", "asistente", "caja", "almacenero", "jefe_area"].includes(person.rol));
  const securityPeople = activePeople.filter((person) => ["seguridad", "jefe_seguridad"].includes(person.rol));
  const securityIncidents = summary.incidencias_seguridad || 0;
  const administrativeIncidents = summary.incidencias_administrativas || 0;
  const dashboardActions = <div className="store-dashboard-actions"><button onClick={() => onNavigate(isZonal ? "zonal-personal" : "usuarios")}><Users size={16} />{isZonal ? "Mis equipos" : "Gestionar personal"}</button>{!isZonal && <button onClick={() => onNavigate("asistencias")}><CalendarCheck2 size={16} />Registrar asistencia</button>}<button onClick={() => onNavigate("capacitaciones")}><GraduationCap size={16} />Capacitaciones</button>{!isStoreAdmin && <button onClick={() => onNavigate(isZonal ? "zonal-incidencias" : "incidencias-tienda")}><AlertTriangle size={16} />Incidencias</button>}<button onClick={exportSummary}><FileClock size={16} />Exportar resumen</button></div>;
  const storeAttendance = zonalAlerts?.attendance?.tiendas?.find((store) => String(store.id) === String(storeId));
  if (renderSections && isStoreAdmin) return renderSections({
    attendance: <AttendanceMatrix key={`${dashboardKey}-${storeId}`} people={people} errors={[]} showErrors={false} tableOnly onNavigate={onNavigate} period={matrixPeriod} onPeriodChange={setMatrixPeriod} storeId={storeId} />,
    training: <TrainingDevelopmentHome compactTitles />,
    demand: <><SalesForecastMatrix compactTitles forecast={salesForecast} error={salesForecastError} storeName={storeName} /><TrafficHourMatrix coloredHeatmap={view === "commercial"} user={user} tiendaId="" scopeName={storeName} period={matrixPeriod} /></>,
  });
  return <section className="store-dashboard-shell is-light">
    <header className="store-dashboard-hero"><div><span><Users size={28} /></span><div><h1>{view === "commercial" ? "OPERACIÓN Y EQUIPO" : isZonal ? storeName.toUpperCase() : "RESUMEN DE MI TIENDA"}</h1></div></div><div className="store-dashboard-view-controls">{isZonal && <label className="store-dashboard-store-picker"><span>Tienda</span><select value={storeId} onChange={(event) => changeStore(event.target.value)} aria-label="Seleccionar tienda"><option value="all">Todas las tiendas</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.nombre}</option>)}</select></label>}<button type="button" onClick={() => setDashboardKey((value) => value + 1)}><RotateCcw size={15} />Limpiar filtros</button></div></header>
    {notice && <Notice type={notice.type}>{notice.text}</Notice>}
    <div className="store-dashboard-body">
      {showSummary && <>
      <section className="store-dashboard-personnel-kpis"><DashboardPersonnelKpi label="Personal operativo" value={employees.length} detail="Caja, ventas, almacén, asistentes y operación" /><DashboardPersonnelKpi label="Seguridad" value={securityPeople.length} detail="Seguridad y jefe de seguridad" /><DashboardPersonnelKpi label="Administración de tienda" value={summary.administracion_tienda ?? 0} detail="Administrador y asistente de tienda" /></section>
      {isStoreAdmin ? <section className="store-dashboard-paired-kpis"><DashboardPairedKpi label="Actividad y documentos" first={{ value: Number(summary.trafico_hoy || 0).toLocaleString("es-PE"), label: "Visitas hoy" }} second={{ value: summary.documentos_por_vencer, label: "Documentos por vencer" }} /></section> : <section className="store-dashboard-paired-kpis"><DashboardPairedKpi label="Seguimiento del personal" first={{ value: administrativeIncidents, label: "Incidencias internas" }} second={{ value: summary.amonestaciones, label: "Amonestaciones" }} /><DashboardPairedKpi label="Alertas operativas" first={{ value: summary.errores, label: "Errores del personal" }} second={{ value: summary.documentos_por_vencer, label: "Documentos por vencer" }} /><DashboardPairedKpi label="Movimiento y seguridad" first={{ value: Number(summary.trafico_hoy || 0).toLocaleString("es-PE"), label: "Visitas hoy" }} second={{ value: securityIncidents, label: "Incidencias de seguridad" }} /></section>}
      {expiring.length > 0 && <section className="store-dashboard-paired-kpis store-dashboard-document-alerts"><DashboardUpcomingDocumentsKpi documents={expiring} total={summary.documentos_por_vencer} /></section>}
      {isZonal && <section className="store-dashboard-paired-kpis"><DashboardPairedKpi label="Asistencia del día" first={{ value: storeAttendance?.pendientes ?? 0, label: "Marcas pendientes" }} second={{ value: (storeAttendance?.faltas || 0) + (storeAttendance?.tardanzas || 0), label: "Faltas y tardanzas" }} /></section>}
      </>}
      {showAnalytics && <>
      {isStoreAdmin && <DashboardSection kicker="01 · Demanda y planificación" title="Venta esperada y afluencia de clientes" />}
      <SalesForecastMatrix forecast={salesForecast} error={salesForecastError} storeName={storeName} />
      {!isStoreAdmin && dashboardActions}
      <DashboardSection kicker="Afluencia de clientes" title={`Tráfico de ${storeName} por hora`} />
      <TrafficHourMatrix coloredHeatmap={view === "commercial"} user={user} tiendaId={isZonal ? storeId : ""} scopeName={storeName} period={matrixPeriod} />
      {!isStoreAdmin && <><DashboardSection kicker="Personal de tienda" title={`Asistencia y movimientos de ${storeName}`} />
      {["jefe_tienda", "jefe_zonal"].includes(user.rol) && <AttendanceMatrix key={`${dashboardKey}-${storeId}`} people={people} errors={errors} showErrors={!isStoreAdmin} onNavigate={onNavigate} tiendaId={isZonal ? storeId : null} readOnly={isZonal} period={matrixPeriod} onPeriodChange={setMatrixPeriod} isZonal={isZonal} storeId={storeId} />}
      <TrainingDevelopmentHome tiendaId={isZonal ? storeId : ""} /></>}
      </>}
      {isStoreAdmin && dashboardActions}

    </div>
  </section>;
}

function DashboardPersonnelKpi({ label, value, detail }) { return <article className="store-dashboard-personnel-kpi"><div><strong>{label}</strong><small>{detail}</small></div><b>{value}</b></article>; }
function DashboardPairedKpi({ label, first, second }) { return <article className="store-dashboard-paired-kpi"><h3>{label}</h3><div><span><strong>{first.value}</strong><small>{first.label}</small></span><span><strong>{second.value}</strong><small>{second.label}</small></span></div></article>; }
function DashboardUpcomingDocumentsKpi({ documents, total }) {
  const [expanded, setExpanded] = useState(false);
  return <article className={`store-dashboard-paired-kpi store-dashboard-documents-kpi ${expanded ? "is-expanded" : ""}`}><header><h3>Documentos próximos a vencer</h3><div><span>{total || 0} alerta{total === 1 ? "" : "s"}</span><button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>{expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}{expanded ? "Contraer" : "Ver todos"}</button></div></header><section className="store-dashboard-document-list">{documents.length ? documents.map((document) => { const remainingDays = daysUntil(document.fecha_vencimiento); return <div key={document.id}><strong>{document.nombre || document.tipo_documento || "Documento"}</strong><small>Vence {formatDate(document.fecha_vencimiento)} · {remainingDays === 0 ? "vence hoy" : `en ${remainingDays} días`}</small></div>; }) : <small>No hay documentos dentro del plazo configurado</small>}</section></article>;
}
function DashboardSection({ kicker, title }) { return <header className="store-dashboard-section"><div><span>{kicker}</span><h2>{title}</h2></div></header>; }

const forecastMoney = (value) => new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN", maximumFractionDigits: 0 }).format(Number(value) || 0);
function SalesForecastMatrix({ forecast, error, storeName, compactTitles = false }) {
  const [dayWindow, setDayWindow] = useState({ month: "", start: 0 });
  const month = forecast?.monthStart || forecast?.weekStart || "";
  const lastStart = Math.max(0, (forecast?.days.length || 0) - 7);
  const start = dayWindow.month === month ? Math.min(dayWindow.start, lastStart) : 0;
  const visibleDays = forecast?.days.slice(start, start + 7) || [];
  const moveWindow = value => setDayWindow({ month, start: Math.max(0, Math.min(lastStart, value)) });
  if (error) return <section className="sales-forecast-panel panel"><header><div>{!compactTitles && <span>Proyección comercial</span>}<h2>Venta esperada del mes</h2></div></header><Notice type="error">{error}</Notice></section>;
  if (!forecast) return <section className="sales-forecast-panel panel"><div className="sales-forecast-loading"><span className="loader" />Calculando pronóstico de venta…</div></section>;
  return <section className="sales-forecast-panel panel" aria-label={`Pronóstico de ventas de ${storeName}`}>
    <header><div>{!compactTitles && <span>Proyección comercial · corte {formatDate(forecast.salesCutoff)}</span>}<h2>Venta esperada del mes</h2><p>{formatDate(forecast.monthStart)} al {formatDate(forecast.monthEnd)} · {forecast.days.length} días</p>{!compactTitles && <p>{forecast.method}</p>}</div>{!compactTitles && <strong className="sales-forecast-confidence">Confianza {forecast.confidence}%</strong>}</header>
    <div className="sales-forecast-kpis"><article><small>Venta esperada</small><strong>{forecastMoney(forecast.expected)}</strong></article><article><small>Rango probable</small><strong>{forecastMoney(forecast.lower)} – {forecastMoney(forecast.upper)}</strong></article><article><small>Meta mensual</small><strong>{forecast.target ? forecastMoney(forecast.target) : "Sin meta"}</strong></article></div>
    <div className="sales-forecast-slider">
      <button type="button" disabled={start === 0} onClick={() => moveWindow(start - 7)} aria-label="Ver siete días anteriores"><ChevronLeft size={18} /></button>
      <label><span><strong>Días del mes</strong><output aria-live="polite">{formatDate(visibleDays[0]?.date)} al {formatDate(visibleDays.at(-1)?.date)}</output></span><input type="range" aria-label="Deslizar días de venta esperada" aria-valuetext={`Del día ${start + 1} al ${Math.min(start + 7, forecast.days.length)}`} min={0} max={lastStart} step={1} value={start} disabled={!lastStart} onChange={event => moveWindow(Number(event.target.value))} /><small>Desliza para recorrer el mes · 7 días a la vez</small></label>
      <button type="button" disabled={start === lastStart} onClick={() => moveWindow(start + 7)} aria-label="Ver siete días siguientes"><ChevronRight size={18} /></button>
    </div>
    <div className="sales-forecast-scroll"><table><thead><tr><th>Día</th><th>Venta esperada</th><th>Rango probable</th><th>Meta diaria</th></tr></thead><tbody>{visibleDays.map((day) => <tr key={day.date}><th><strong>{day.day}</strong><small>{formatDate(day.date)}</small></th><td>{forecastMoney(day.expected)}</td><td>{forecastMoney(day.lower)} – {forecastMoney(day.upper)}</td><td>{day.target ? forecastMoney(day.target) : "—"}</td></tr>)}</tbody><tfoot><tr><th>Total del mes</th><td>{forecastMoney(forecast.expected)}</td><td>{forecastMoney(forecast.lower)} – {forecastMoney(forecast.upper)}</td><td>{forecast.target ? forecastMoney(forecast.target) : "—"}</td></tr></tfoot></table></div>
  </section>;
}

function StoreWorkerInsights({ isZonal, storeId }) {
  const [insights, setInsights] = useState(null);
  const [insightsError, setInsightsError] = useState("");
  const today = todayISO();
  useEffect(() => {
    if (isZonal && (!storeId || storeId === "all")) { setInsights(null); return undefined; }
    let active = true;
    setInsights(null); setInsightsError("");
    const params = new URLSearchParams({ desde: `${today.slice(0, 7)}-01`, hasta: today, rotation_year: today.slice(0, 4), ...(isZonal ? { tienda_id: storeId } : {}) });
    api(`/dashboard?${params}`).then((result) => { if (active) setInsights(result); }).catch(error => { if (active) setInsightsError(error.message); });
    return () => { active = false; };
  }, [isZonal, storeId, today]);
  if (insightsError) return <Notice type="error">{insightsError}</Notice>;
  if (!insights) return <Loading />;
  const period = new Date(`${today}T12:00:00`).toLocaleDateString("es-PE", { month: "long", year: "numeric" });
  const periodLabel = `${period.charAt(0).toUpperCase()}${period.slice(1)}`;
  return <><DashboardSection kicker="Seguimiento del personal" title="Amonestaciones y asistencia del mes" /><section className="store-dashboard-worker-insights"><WorkerInsightsPanels warnings={insights.warningsByWorker} attendance={insights.attendanceByWorker} periodLabel={periodLabel} light compactTitles={!isZonal} /></section></>;
}

function ZonalStoreComparison({ user, stores, refreshKey, onSelectStore }) {
  const [period, setPeriod] = useState(() => { const now = todayISO(); return { year: now.slice(0, 4), monthNumber: now.slice(5, 7), week: "", day: "" }; });
  const [comparison, setComparison] = useState(null);
  const [appliedPeriod, setAppliedPeriod] = useState(period);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const now = todayISO();
  const { year, monthNumber, week, day } = period;
  const monthNames = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const lastDay = year === now.slice(0, 4) && monthNumber === now.slice(5, 7) ? Number(now.slice(8, 10)) : new Date(Number(year), Number(monthNumber), 0).getDate();
  const selectedDays = Array.from({ length: lastDay }, (_, index) => index + 1).filter((value) => (!week || Math.ceil(value / 7) === Number(week)) && (!day || value === Number(day)));
  const desde = `${year}-${monthNumber}-${String(selectedDays[0]).padStart(2, "0")}`;
  const hasta = `${year}-${monthNumber}-${String(selectedDays.at(-1)).padStart(2, "0")}`;
  const requestedLabel = desde === hasta ? formatDate(desde) : `${formatDate(desde)} al ${formatDate(hasta)}`;
  const displayedFrom = comparison?.desde || comparison?.fecha;
  const displayedTo = comparison?.hasta || comparison?.fecha;
  const displayedLabel = displayedFrom === displayedTo ? formatDate(displayedFrom) : `${formatDate(displayedFrom)} al ${formatDate(displayedTo)}`;
  const periodLabel = comparison ? displayedLabel : requestedLabel;
  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    api(`/zonal/comparativa?fecha=${hasta}&desde=${desde}&hasta=${hasta}`).then((result) => { if (active) { setComparison(isOperationalDemo() ? demoZonalComparison(result, desde, hasta) : result); setAppliedPeriod(period); } }).catch((failure) => { if (active) setError(failure.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [desde, hasta, period, refreshKey, retry]);
  const rows = (comparison?.tiendas || []).filter(row => stores.some(store => Number(store.id) === Number(row.id)));
  const totals = rows.reduce((sum, row) => ({
    personal: sum.personal + row.personal, presentes: sum.presentes + row.presentes,
    tardanzas: sum.tardanzas + row.tardanzas, faltas: sum.faltas + row.faltas,
    pendientes: sum.pendientes + row.pendientes, visitas: sum.visitas + row.visitas,
    incidencias: sum.incidencias + row.incidencias_seguridad + row.incidencias_administrativas,
    errores: sum.errores + row.errores,
    documentos: sum.documentos + row.documentos_por_vencer,
  }), { personal: 0, presentes: 0, tardanzas: 0, faltas: 0, pendientes: 0, visitas: 0, incidencias: 0, errores: 0, documentos: 0 });
  const storesWithPending = rows.filter((row) => row.pendientes > 0).length;
  const storesBelowTarget = rows.filter((row) => row.brecha_personal !== null && row.brecha_personal < 0).length;
  const hasAttendance = totals.presentes + totals.tardanzas + totals.faltas + totals.pendientes > 0;
  const hasActivity = hasAttendance || totals.visitas > 0 || totals.incidencias > 0 || totals.errores > 0;
  const chartHeight = Math.max(240, rows.length * 30 + 25);
  return <div className="store-dashboard-body zonal-comparison">
    <header className="store-dashboard-section"><div><span>{periodLabel}</span><h2>Tiendas de la zona</h2></div><label className="store-dashboard-store-picker zonal-store-select"><span>Tienda</span><select value="all" onChange={(event) => onSelectStore(event.target.value)} aria-label="Seleccionar tienda"><option value="all">Todas las tiendas</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.nombre}</option>)}</select></label></header>
    <button type="button" className={`attendance-filter-fab ${filtersOpen ? "open" : ""}`} onClick={() => setFiltersOpen((value) => !value)} aria-expanded={filtersOpen} aria-label="Filtros de período" title="Filtros de período"><SlidersHorizontal size={24} aria-hidden="true" /></button>
    {filtersOpen && <aside className="attendance-filter-popover" aria-label="Filtros de todas las tiendas">
      <div className="attendance-filter-popover__head"><div><span className="eyebrow">Periodo global</span><h3>Filtros de gráficas</h3></div><button type="button" className="icon-button" onClick={() => setFiltersOpen(false)} aria-label="Cerrar filtros"><X size={16} /></button></div>
      <label className="field"><span>Año</span><select value={year} onChange={(event) => setPeriod({ year: event.target.value, monthNumber: event.target.value === now.slice(0, 4) && Number(monthNumber) > Number(now.slice(5, 7)) ? now.slice(5, 7) : monthNumber, week: "", day: "" })}>{Array.from({ length: 6 }, (_, index) => String(Number(now.slice(0, 4)) - index)).map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label className="field"><span>Mes</span><select value={monthNumber} onChange={(event) => setPeriod({ year, monthNumber: event.target.value, week: "", day: "" })}>{monthNames.slice(0, year === now.slice(0, 4) ? Number(now.slice(5, 7)) : 12).map((name, index) => <option key={name} value={String(index + 1).padStart(2, "0")}>{name}</option>)}</select></label>
      <label className="field"><span>Semana</span><select value={week} onChange={(event) => setPeriod({ year, monthNumber, week: event.target.value, day: "" })}><option value="">Todas las semanas</option>{Array.from({ length: Math.ceil(lastDay / 7) }, (_, index) => <option key={index + 1} value={index + 1}>Semana {index + 1} ({index * 7 + 1}–{Math.min((index + 1) * 7, lastDay)})</option>)}</select></label>
      <label className="field"><span>Día</span><select value={day} onChange={(event) => setPeriod({ year, monthNumber, week: "", day: event.target.value })}><option value="">Todos los días</option>{Array.from({ length: lastDay }, (_, index) => <option key={index + 1} value={String(index + 1).padStart(2, "0")}>{index + 1}</option>)}</select></label>
      <div className="attendance-filter-summary">{requestedLabel}</div>
      <button type="button" className="button button--ghost button--small" onClick={() => setPeriod({ year: now.slice(0, 4), monthNumber: now.slice(5, 7), week: "", day: "" })}><RotateCcw size={14} />Restablecer</button>
    </aside>}
    {loading && <div className="zonal-comparison-sync" role="status">Actualizando datos para {requestedLabel}…</div>}{error && <div className="commercial-load-error"><Notice type="error">{error}</Notice><button type="button" className="button button--ghost" onClick={() => setRetry((value) => value + 1)}>Reintentar</button></div>}
    {comparison && <>
    <section className="zonal-comparison-summary" aria-label="Resumen de la zona">
      <article><small>Tiendas asignadas</small><strong>{rows.length}</strong></article>
      <article><small>Personal activo</small><strong>{totals.personal}</strong></article>
      <article className={storesBelowTarget ? "needs-attention" : ""}><small>Tiendas bajo dotación</small><strong>{storesBelowTarget}</strong></article>
      <article className={totals.documentos ? "needs-attention" : ""}><small>Documentos por vencer</small><strong>{totals.documentos}</strong></article>
      {hasActivity && <><article><small>Tráfico del período</small><strong>{totals.visitas.toLocaleString("es-PE")}</strong></article><article className={storesWithPending ? "needs-attention" : ""}><small>Tiendas con marcas pendientes</small><strong>{storesWithPending}</strong></article><article className={totals.faltas + totals.tardanzas ? "needs-attention" : ""}><small>Faltas y tardanzas</small><strong>{totals.faltas + totals.tardanzas}</strong></article><article className={totals.incidencias ? "needs-attention" : ""}><small>Incidencias</small><strong>{totals.incidencias}</strong></article></>}
    </section>
    {rows.length ? <>
      {!hasActivity && <p className="zonal-comparison-sync">Sin registros de asistencia ni tráfico en este período. Puedes elegir otra fecha en el filtro.</p>}
      <div className="zonal-comparison-charts">
        {hasAttendance && <article><header><h3>Asistencia por tienda</h3></header><div className="zonal-comparison-chart-scroll"><div className="zonal-comparison-chart" style={{ height: chartHeight }}><ResponsiveContainer width="100%" height="100%"><BarChart layout="vertical" data={rows} margin={{ top: 12, right: 8, left: 0, bottom: 8 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e0e8f0" /><XAxis type="number" allowDecimals={false} tick={{ fill: "#52667c", fontSize: 10 }} /><YAxis type="category" dataKey="nombre" width={108} tick={{ fill: "#173b60", fontSize: 10, fontWeight: 700 }} /><Tooltip /><Legend /><Bar dataKey="presentes" name="Presentes" stackId="asistencia" fill="#16a66a" /><Bar dataKey="tardanzas" name="Tardanzas" stackId="asistencia" fill="#f0ad32" /><Bar dataKey="faltas" name="Faltas" stackId="asistencia" fill="#e36a70" /><Bar dataKey="pendientes" name="Pendientes" stackId="asistencia" fill="#a7b6c6" /></BarChart></ResponsiveContainer></div></div></article>}
        {totals.visitas > 0 && <article><header><h3>Tráfico por tienda</h3></header><div className="zonal-comparison-chart-scroll"><div className="zonal-comparison-chart" style={{ height: chartHeight }}><ResponsiveContainer width="100%" height="100%"><BarChart layout="vertical" data={rows} margin={{ top: 12, right: 8, left: 0, bottom: 8 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e0e8f0" /><XAxis type="number" allowDecimals={false} tick={{ fill: "#52667c", fontSize: 10 }} /><YAxis type="category" dataKey="nombre" width={108} tick={{ fill: "#173b60", fontSize: 10, fontWeight: 700 }} /><Tooltip formatter={(value) => Number(value).toLocaleString("es-PE")} /><Bar dataKey="visitas" name="Tráfico" fill="#0d6fa1" radius={[0, 5, 5, 0]} /></BarChart></ResponsiveContainer></div></div></article>}
        {totals.incidencias + totals.errores > 0 && <article><header><h3>Incidencias y errores</h3></header><div className="zonal-comparison-chart-scroll"><div className="zonal-comparison-chart" style={{ height: chartHeight }}><ResponsiveContainer width="100%" height="100%"><BarChart layout="vertical" data={rows} margin={{ top: 12, right: 8, left: 0, bottom: 8 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e0e8f0" /><XAxis type="number" allowDecimals={false} tick={{ fill: "#52667c", fontSize: 10 }} /><YAxis type="category" dataKey="nombre" width={108} tick={{ fill: "#173b60", fontSize: 10, fontWeight: 700 }} /><Tooltip /><Legend /><Bar dataKey="incidencias_administrativas" name="Operación" stackId="incidencias" fill="#e6a23c" /><Bar dataKey="incidencias_seguridad" name="Seguridad" stackId="incidencias" fill="#d75b66" /><Bar dataKey="errores" name="Errores" fill="#4b86bb" radius={[0, 5, 5, 0]} /></BarChart></ResponsiveContainer></div></div></article>}
      </div>
      <section className="zonal-comparison-traffic"><TrafficHourMatrix user={user} scopeName="todas las tiendas" period={appliedPeriod} comparisonStores={rows} allowedStoreIds={stores.map(store => String(store.id))} refreshKey={refreshKey} /></section>
      <section className="zonal-comparison-table-card"><header><h3>Pulso operativo por tienda</h3></header><div className="zonal-comparison-table-scroll"><table><thead><tr><th>Tienda</th><th title="Colaboradores frente a la dotación planificada para el período">Dotación / meta</th><th>Brecha</th><th>Tráfico / persona</th><th>Novedades de asistencia</th><th>Alertas</th></tr></thead><tbody>{rows.map((row) => { const attendanceIssues=row.faltas+row.tardanzas+row.pendientes; const alerts=row.incidencias_administrativas+row.incidencias_seguridad+row.errores+row.documentos_por_vencer; return <tr key={row.id}><th><button type="button" onClick={() => onSelectStore(String(row.id))}>{row.nombre}</button></th><td title={row.meta_campana ? "Meta de campaña" : "Meta base"}>{row.personal}{row.meta_personal === null ? " / —" : ` / ${row.meta_personal}`}</td><td className={row.brecha_personal < 0 ? "is-short" : ""}>{row.brecha_personal === null ? "—" : row.brecha_personal < 0 ? `Faltan ${-row.brecha_personal}` : row.brecha_personal ? `+${row.brecha_personal}` : "Completa"}</td><td>{row.visitas&&row.personal ? (row.visitas/row.personal).toLocaleString("es-PE", { maximumFractionDigits: 1 }) : "—"}</td><td title="Faltas, tardanzas y marcas pendientes">{attendanceIssues || "—"}</td><td title={`${row.incidencias_administrativas+row.incidencias_seguridad} incidencias · ${row.errores} errores · ${row.documentos_por_vencer} documentos por vencer`}>{alerts || "—"}</td></tr>; })}</tbody></table></div></section>
    </> : <p className="zonal-comparison-empty">No hay tiendas asignadas a tu zona.</p>}
    </>}
  </div>;
}

function TrainingDevelopmentHome({ compactTitles = false, tiendaId = "" }) {
  const [courses, setCourses] = useState([]); const [courseId, setCourseId] = useState(""); const [people, setPeople] = useState([]); const [status, setStatus] = useState("todos"); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [selectedWorkerId, setSelectedWorkerId] = useState(null);
  const [page, setPage] = useState(1);
  useEffect(() => { api("/cursos").then((rows) => { setCourses(rows.filter((row) => row.activo)); }).catch(err => { setError(err.message); setLoading(false); }); }, []);
  useEffect(() => {
    if (!courses.length) { setPeople([]); setLoading(false); return; }
    let current = true;
    setLoading(true); setError(""); setPeople([]);
    const selectedCourses = courseId ? courses.filter((course) => String(course.id) === String(courseId)) : courses;
    Promise.all(selectedCourses.map((course) => api(`/capacitaciones/trabajadores?curso_id=${course.id}&estado=activo`).then((rows) => rows.map((person) => ({ ...person, trabajador_id:person.id, id:`${course.id}-${person.id}`, curso_id:course.id, curso_nombre:course.nombre })))))
      .then((groups) => { if (current) setPeople(groups.flat()); })
      .catch((err) => { if (current) { setPeople([]); setError(err.message || "No se pudo cargar el avance de capacitaciones."); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [courseId, courses]);
  const selectedCourse = courses.find((course) => String(course.id) === String(courseId));
  const scopedPeople = tiendaId ? people.filter(person => String(person.tienda_id) === String(tiendaId)) : people;
  const filteredByStatus = scopedPeople.filter((person) => status === "todos" || person.progreso_estado === status);
  const workerRows = new Map();
  for (const person of filteredByStatus) { const current = workerRows.get(person.trabajador_id) || { ...person, total:0, completados:0, en_curso:0 }; current.total += 1; current.completados += person.progreso_estado === "completado" ? 1 : 0; current.en_curso += person.progreso_estado === "en_curso" ? 1 : 0; workerRows.set(person.trabajador_id, current); }
  const selectableWorkers = [...workerRows.values()];
  const visible = selectedWorkerId ? scopedPeople.filter((person) => String(person.trabajador_id) === String(selectedWorkerId)) : filteredByStatus;
  const completed = visible.filter((person) => person.progreso_estado === "completado").length;
  const pages = Math.max(1, Math.ceil(visible.length / 6));
  const visiblePage = visible.slice((page - 1) * 6, page * 6);
  useEffect(() => setPage(1), [courseId, status, selectedWorkerId]);
  const stateLabel = (value) => ({ completado: "Completado", en_curso: "En curso", pendiente: "Pendiente" }[value] || "Pendiente");
  const selectedWorker = selectableWorkers.find((person) => String(person.trabajador_id) === String(selectedWorkerId));
  if (compactTitles) return <section className="training-development training-development--chart-only" aria-label="Avance de capacitaciones">
    {error && <Notice type="error">{error}</Notice>}
    <div className="training-development-grid"><article>
      <header><h3>Avance de capacitaciones</h3><strong>{people.length ? Math.round(people.filter(person => person.progreso_estado === 'completado').length * 100 / people.length) : 0}% completado</strong></header>
      <div className="training-development-bars">{loading ? <Loading /> : selectableWorkers.length ? selectableWorkers.map(person => {
        const done = person.total > 0 && person.completados === person.total;
        const state = done ? 'completado' : person.en_curso || person.completados ? 'en_curso' : 'pendiente';
        return <div className="training-worker" key={person.trabajador_id}>
          <strong title={person.nombres + ' ' + person.apellidos}>{person.nombres} {person.apellidos}</strong>
          <span className="training-progress" data-state={state} role="progressbar" aria-label={person.nombres + ' ' + person.apellidos} aria-valuemin={0} aria-valuemax={person.total} aria-valuenow={person.completados} aria-valuetext={stateLabel(state) + ': ' + person.completados + ' de ' + person.total}>
            <i style={{ width: (person.completados * 100 / person.total) + '%' }} /><b>{person.completados}/{person.total}</b>
          </span>
          <span className={'training-status training-status--' + state}>{stateLabel(state)}</span>
        </div>;
      }) : <p className="training-development-empty">No hay capacitaciones asignadas al equipo.</p>}</div>
    </article></div>
  </section>;
  return <section className="training-development"><header><div><span>Desarrollo</span><h2>{compactTitles ? "Capacitación" : "Capacitación y desarrollo"}</h2></div><p>Avance y estado de cursos asignados al personal.</p></header><div className="training-development-filters"><label>Curso<select value={courseId} onChange={(event) => { setCourseId(event.target.value); setSelectedWorkerId(null); }}><option value="">Todos</option>{courses.map((course) => <option key={course.id} value={course.id}>{course.nombre}</option>)}</select></label><label>Estado<select value={status} onChange={(event) => { setStatus(event.target.value); setSelectedWorkerId(null); }}><option value="todos">Todos</option><option value="completado">Completado</option><option value="en_curso">En curso</option><option value="pendiente">Pendiente</option></select></label></div>{error && <Notice type="error">{error}</Notice>}<div className="training-development-grid"><article><header><h3>Avance de capacitaciones</h3><strong>{selectedWorker ? `${selectedWorker.nombres} ${selectedWorker.apellidos}` : `${visible.length ? Math.round(completed * 100 / visible.length) : 0}% completado`}</strong></header><div className="training-development-legend"><span><i />Completado</span><span><i />En curso</span><span><i />Pendiente</span></div><div className="training-development-bars">{loading ? <Loading /> : selectableWorkers.length ? selectableWorkers.map((person) => { const state = person.completados === person.total ? "completado" : person.en_curso ? "en_curso" : "pendiente"; const active = String(person.trabajador_id) === String(selectedWorkerId); return <button type="button" key={person.trabajador_id} className={`training-worker ${active ? "is-selected" : ""}`} onClick={() => { setSelectedWorkerId(active ? null : person.trabajador_id); setStatus("todos"); }} aria-pressed={active}><strong title={`${person.nombres} ${person.apellidos}`}>{person.nombres} {person.apellidos}</strong><span className="training-progress" data-state={state}><i style={{ width: `${person.total ? person.completados * 100 / person.total : 0}%` }} /><b>{person.completados}/{person.total}</b></span></button>; }) : <p className="training-development-empty">No hay personas que coincidan con este filtro.</p>}</div>{selectedWorker && <button type="button" className="training-clear-worker" onClick={() => setSelectedWorkerId(null)}>Quitar selección</button>}</article><article><header><h3>Historial de capacitaciones</h3><strong>{visible.length} asignaciones</strong></header><div className="training-history"><div className="training-history-head"><span>Trabajador</span><span>Curso</span><span>Estado</span></div>{loading ? <div className="training-history-empty">Cargando asignaciones...</div> : visible.length ? visiblePage.map((person) => <div key={person.id}><strong title={`${person.nombres} ${person.apellidos}`}>{person.nombres} {person.apellidos}</strong><span title={person.curso_nombre || selectedCourse?.nombre || ""}>{person.curso_nombre || selectedCourse?.nombre || "Sin capacitación seleccionada"}</span><span className={`training-status training-status--${person.progreso_estado || "pendiente"}`}>{stateLabel(person.progreso_estado)}</span></div>) : <div className="training-history-empty">No hay asignaciones para este filtro.</div>}</div></article></div><Pagination page={page} pages={pages} onChange={setPage}/></section>;
}

const attendanceCodes = {
  presente: { code: "A", label: "Asistencia" },
  tardanza: { code: "T", label: "Tardanza" },
  medio_turno: { code: "M", label: "Medio turno" },
  apoyo: { code: "AS", label: "Apoyo (salida)" },
  apoyo_ingreso: { code: "AI", label: "Apoyo (ingreso)" },
  descanso: { code: "D", label: "Descanso" },
  falta: { code: "F", label: "Falta" },
  permiso: { code: "P", label: "Permiso" },
  descanso_medico: { code: "DM", label: "Descanso médico" },
  suspension: { code: "S", label: "Suspensión" },
};

export function AttendanceMatrix({ people, errors, onNavigate, tiendaId, readOnly = false, period, onPeriodChange, isZonal = false, storeId, showErrors = true, showPeriodFilter = true, tableOnly = false, inlineFilters = false }) {
  const dragScroll = useMemo(() => createMouseDragScroll(), []);
  const currentDate = todayISO();
  const { year, monthNumber, week, day } = period;
  const setYear = (value) => onPeriodChange((current) => ({ ...current, year: value }));
  const setMonthNumber = (value) => onPeriodChange((current) => ({ ...current, monthNumber: value }));
  const [workerId, setWorkerId] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const setWeek = (value) => onPeriodChange((current) => ({ ...current, week: value }));
  const setDay = (value) => onPeriodChange((current) => ({ ...current, day: value }));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [records, setRecords] = useState(null);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [error, setError] = useState("");
  const recordsCache = useRef(new Map());
  const month = `${year}-${monthNumber}`;
  const dayCount = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const currentYear = currentDate.slice(0, 4);
  const currentMonthNumber = Number(currentDate.slice(5, 7));
  const maxVisibleDay = year === currentYear && Number(monthNumber) === currentMonthNumber ? Number(currentDate.slice(8, 10)) : dayCount;
  const allDays = Array.from({ length: maxVisibleDay }, (_, index) => index + 1);
  const days = allDays.filter((value) => (!day || value === Number(day)) && (!week || Math.ceil(value / 7) === Number(week)));
  const yearOptions = Array.from({ length: 6 }, (_, index) => String(Number(currentDate.slice(0, 4)) - index));
  const monthNames = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const availableMonths = year === currentYear ? monthNames.slice(0, currentMonthNumber) : monthNames;

  useEffect(() => {
    const cacheKey = `${tiendaId || "own"}|${year}`;
    const cached = recordsCache.current.get(cacheKey);
    if (cached) { setRecords(cached); setError(""); return; }
    let active = true;
    setLoadingRecords(true); setError("");
    api(`/asistencias/historial?desde=${year}-01-01&hasta=${year}-12-31&estado_usuario=todos&orden=asc${tiendaId ? `&tienda_id=${tiendaId}` : ""}`)
      .then((rows) => { if (!active) return; recordsCache.current.set(cacheKey, rows); setRecords(rows); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoadingRecords(false); });
    return () => { active = false; };
  }, [year, tiendaId]);

  useEffect(() => {
    if (!expanded) return undefined;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => { if (event.key === "Escape") setExpanded(false); };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", closeOnEscape); };
  }, [expanded]);

  const participantMap = new Map(people.map(person => [person.id, person]));
  for (const record of records || []) if (record.fecha.startsWith(month) && !participantMap.has(attendancePersonId(record))) participantMap.set(attendancePersonId(record), { id: attendancePersonId(record), nombres: record.nombre, apellidos: "", nombre: record.nombre, estado: "activo" });
  const visiblePeople = [...participantMap.values()].filter((person) => (includeInactive || person.estado === "activo") && (!workerId || String(person.id) === workerId));
  const monthRecords = (records || []).filter((record) => record.fecha.startsWith(month));
  const byPersonAndDay = attendanceDayIndex(monthRecords);
  const resetFilters = () => {
    setYear(currentDate.slice(0, 4)); setMonthNumber(currentDate.slice(5, 7));
    setWorkerId(""); setIncludeInactive(false); onPeriodChange({ year: currentDate.slice(0, 4), monthNumber: currentDate.slice(5, 7), week: "", day: "" });
  };

  return <><section className={`panel attendance-matrix-panel ${expanded ? "attendance-matrix-panel--expanded" : ""} ${inlineFilters ? "attendance-matrix-panel--inline-filters" : ""}`}>
    <header className="panel__header attendance-matrix-header">
      <div><span className="eyebrow">Control mensual</span><h2>{!showErrors ? "Asistencia de tienda" : `Matriz de asistencia · ${monthNames[Number(monthNumber) - 1]} ${year}`}</h2><p>{!showErrors && `${monthNames[Number(monthNumber) - 1]} ${year} · `}Resumen diario del personal de la tienda.</p></div>
      <div className="attendance-matrix-actions">
        {!readOnly && <button className="button button--ghost button--small" onClick={() => onNavigate("asistencias")}>Gestionar asistencia</button>}
        <button className="icon-button" onClick={() => setExpanded((value) => !value)} aria-label={expanded ? "Cerrar vista ampliada" : "Ampliar matriz"}>{expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>
      </div>
    </header>
    <div className="attendance-matrix-legend">
      {Object.entries(attendanceCodes).map(([state, item]) => <span key={state}><i className={`attendance-matrix-dot attendance-matrix-dot--${state}`}>{item.code}</i>{item.label}</span>)}
    </div>
    {visiblePeople.length > 0 && <p className="attendance-matrix-hint">Desliza la matriz hacia los lados para ver todos los días.</p>}
    {loadingRecords && <div className="attendance-matrix-sync"><span />Actualizando datos de {year}…</div>}
    {showPeriodFilter && <button type="button" className={`attendance-filter-fab ${filtersOpen ? "open" : ""}`} onClick={() => setFiltersOpen((value) => !value)} aria-expanded={filtersOpen} aria-label={inlineFilters ? "Filtros de la matriz de asistencia" : "Filtros de período"} title={inlineFilters ? "Filtros de la matriz de asistencia" : "Filtros de período"}><SlidersHorizontal size={24} aria-hidden="true" />{inlineFilters && <span>{filtersOpen ? "Ocultar filtros de matriz" : "Filtrar matriz"}</span>}</button>}
    {showPeriodFilter && filtersOpen && <aside className="attendance-filter-popover">
      <div className="attendance-filter-popover__head"><div><span className="eyebrow">Periodo global</span><h3>Filtros de matriz</h3></div><button className="icon-button" onClick={() => setFiltersOpen(false)} aria-label="Cerrar filtros"><X size={16} /></button></div>
      <label className="field"><span>Trabajador</span><select value={workerId} onChange={(event) => setWorkerId(event.target.value)}><option value="">Todos los trabajadores</option>{people.filter((person) => includeInactive || person.estado === "activo").map((person) => <option key={person.id} value={person.id}>{person.nombres} {person.apellidos}</option>)}</select></label>
      <label className="attendance-filter-check"><input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} /><span>Incluir trabajadores inactivos</span></label>
      <label className="field"><span>Año</span><select value={year} onChange={(event) => { const nextYear = event.target.value; setYear(nextYear); if (nextYear === currentYear && Number(monthNumber) > currentMonthNumber) setMonthNumber(String(currentMonthNumber).padStart(2, "0")); setDay(""); }}><option value={year}>{year}</option>{yearOptions.filter((item) => item !== year).map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <label className="field"><span>Mes</span><select value={monthNumber} onChange={(event) => { setMonthNumber(event.target.value); setDay(""); }}>{availableMonths.map((name, index) => <option key={name} value={String(index + 1).padStart(2, "0")}>{name}</option>)}</select></label>
      <label className="field"><span>Semana</span><select value={week} onChange={(event) => { setWeek(event.target.value); setDay(""); }}><option value="">Todas las semanas</option>{Array.from({ length: Math.ceil(dayCount / 7) }, (_, index) => <option key={index + 1} value={index + 1}>Semana {index + 1} ({index * 7 + 1}-{Math.min((index + 1) * 7, dayCount)})</option>)}</select></label>
      <label className="field"><span>Día</span><select value={day} onChange={(event) => { setDay(event.target.value); setWeek(""); }}><option value="">Todos los días</option>{allDays.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <div className="attendance-filter-summary">{year} · {monthNames[Number(monthNumber) - 1]}{week ? ` · semana ${week}` : ""}{day ? ` · día ${day}` : ""}</div>
      <button className="button button--ghost button--small" onClick={resetFilters}><RotateCcw size={14} />Restablecer</button>
    </aside>}
    {error ? <Notice type="error">{error}</Notice> : records === null ? <Loading /> : visiblePeople.length ? (
      <div className="attendance-matrix-scroll" {...dragScroll} title="Mantén presionado el clic y arrastra para desplazarte" role="region" aria-label="Matriz de asistencia, desplazable horizontalmente" tabIndex={0}>
        <div className="attendance-matrix" style={{ "--attendance-days": days.length }}>
          <div className="attendance-matrix-row attendance-matrix-row--totals">
            <strong className="attendance-matrix-person">Total asistencia</strong>
            {days.map((value) => <strong key={value}>{visiblePeople.filter((person) => PRESENT_STATES.has(byPersonAndDay.get(`${person.id}-${value}`)?.estado)).length}</strong>)}
            <strong className="attendance-matrix-total" /><strong className="attendance-matrix-total" /><strong className="attendance-matrix-total" />
          </div>
          <div className="attendance-matrix-row attendance-matrix-row--head">
            <span className="attendance-matrix-person">Trabajador</span>
            {days.map((value) => <span key={value} className={currentDate === `${month}-${String(value).padStart(2, "0")}` ? "is-today" : ""}><small>{new Intl.DateTimeFormat("es-PE", { weekday: "narrow", timeZone: "UTC" }).format(new Date(`${month}-${String(value).padStart(2, "0")}T12:00:00Z`))}</small>{value}</span>)}
            <span className="attendance-matrix-total">A</span><span className="attendance-matrix-total">F</span><span className="attendance-matrix-total">T</span>
          </div>
          {visiblePeople.map((person) => {
            const personRecords = days.map((day) => byPersonAndDay.get(`${person.id}-${day}`));
            return <div className="attendance-matrix-row" key={person.id}>
              <div className="attendance-matrix-person"><span className="avatar">{person.nombres?.charAt(0).toUpperCase()}</span><div><strong>{person.nombres} {person.apellidos}</strong><small>{person.rol === "jefe_tienda" ? "Administrador de tienda" : person.rol?.replaceAll("_", " ")}</small></div></div>
              {personRecords.map((record, index) => {
                const state = record?.estado;
                const item = attendanceCodes[state];
                return <span key={days[index]} className={`attendance-matrix-cell ${state ? `attendance-matrix-cell--${state}` : ""}`} title={item ? `${item.label}${record.observaciones ? `: ${record.observaciones}` : ""}` : "Sin registro"}>{item?.code || "·"}</span>;
              })}
              <strong className="attendance-matrix-total">{personRecords.filter((record) => record?.estado === "presente").length}</strong>
              <strong className="attendance-matrix-total">{personRecords.filter((record) => record?.estado === "falta").length}</strong>
              <strong className="attendance-matrix-total">{personRecords.filter((record) => record?.estado === "tardanza").length}</strong>
            </div>;
          })}
        </div>
      </div>
    ) : <p className="store-empty-copy">No hay trabajadores para mostrar con estos filtros.</p>}
  </section>
  {!tableOnly && <PersonnelCharts showErrors={showErrors} people={people} errors={errors} year={year} monthNumber={monthNumber} week={week} day={day} isZonal={isZonal} storeId={storeId} />}
  </>;
}

const chartTooltipStyle = { color: "#f3eee5", background: "#171719", border: "1px solid rgba(206,169,92,.3)", borderRadius: 12, fontSize: 11 };
const exitReasonColors = ["#d9635f", "#c9932f", "#7668ba", "#4f8dc9", "#8d96a3", "#2f9e78"];

function PersonnelCharts({ people, errors, year, monthNumber, week, day, isZonal, storeId, showErrors = true }) {
  const [expandedChart, setExpandedChart] = useState("");
  const [visibleRotationSeries, setVisibleRotationSeries] = useState({ ingresos: true, salidas: true });
  const [movementDetail, setMovementDetail] = useState(null);
  const [errorDetail, setErrorDetail] = useState(null);
  const now = todayISO();
  const allMonthNames = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  const monthNames = year === now.slice(0, 4) ? allMonthNames.slice(0, Number(now.slice(5, 7))) : allMonthNames;
  const rotation = monthNames.map((monthName, monthIndex) => {
    const start = `${year}-${String(monthIndex + 1).padStart(2, "0")}-01`;
    const monthEnd = new Date(Date.UTC(Number(year), monthIndex + 1, 0)).toISOString().slice(0, 10);
    const end = monthEnd < now ? monthEnd : now;
    const periods = people.flatMap(person => employmentPeriods(person).map(period => ({ ...person, ...period })));
    const balances = rotationCounts(periods, start, end);
    return {
      mes: monthName,
      ingresos: periods.filter((person) => person.fecha_ingreso >= start && person.fecha_ingreso <= end),
      salidas: periods.filter((person) => person.fecha_salida >= start && person.fecha_salida <= end),
      personalInicio: balances.personal_inicio,
      personalFin: balances.personal_fin,
    };
  });
  const selectedMonthName = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][Number(monthNumber) - 1];
  const departed = people.filter((person) => person.fecha_salida?.startsWith(`${year}-${monthNumber}`));
  const reasonsMap = new Map();
  for (const person of departed) {
    const reason = person.motivo_salida?.trim() || "Sin motivo registrado";
    reasonsMap.set(reason, (reasonsMap.get(reason) || 0) + 1);
  }
  const exitReasons = [...reasonsMap.entries()].map(([motivo, cantidad]) => ({ motivo, cantidad }));
  const totalEntries = rotation.reduce((sum, item) => sum + item.ingresos.length, 0);
  const totalExits = rotation.reduce((sum, item) => sum + item.salidas.length, 0);
  const rotationMaximum = Math.max(...rotation.flatMap((item) => [item.ingresos.length, item.salidas.length]), 1);
  const periodErrors = (showErrors ? errors || [] : []).filter((item) => {
    if (!item.fecha?.startsWith(`${year}-${monthNumber}`)) return false;
    const errorDay = Number(item.fecha.slice(8, 10));
    if (day && errorDay !== Number(day)) return false;
    if (week && Math.ceil(errorDay / 7) !== Number(week)) return false;
    return true;
  });
  const errorsByResponsible = [...periodErrors.reduce((groups, item) => {
    const name = `${item.usuarios?.nombres || ""} ${item.usuarios?.apellidos || ""}`.trim() || "Sin identificar";
    const group = groups.get(name) || { name, value: 0, areas: new Set(), rows: [] };
    group.value += 1; group.rows.push(item); group.areas.add(item.categoria || "Sin categoría"); groups.set(name, group);
    return groups;
  }, new Map()).values()].map((item) => ({ ...item, area: [...item.areas].join(", ") })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const errorMaximum = Math.max(...errorsByResponsible.map((item) => item.value), 1);

  useEffect(() => {
    if (!expandedChart) return undefined;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => { if (event.key === "Escape") setExpandedChart(""); };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", closeOnEscape); };
  }, [expandedChart]);

  return <section className="personnel-charts-grid">
    <article className={`panel personnel-chart-panel ${expandedChart === "rotation" ? "personnel-chart-panel--expanded" : ""}`}>
      <header className="panel__header rotation-comparison-header"><div><h2>{!showErrors ? "Rotación de personal" : `Rotación de Personal por Mes · ${year}`}</h2></div><div className="personnel-chart-actions">{showErrors && <span className="panel-tag">{totalEntries} ingresos · {totalExits} salidas</span>}<button className="icon-button" onClick={() => setExpandedChart(expandedChart === "rotation" ? "" : "rotation")} aria-label={expandedChart === "rotation" ? "Cerrar vista ampliada" : "Ampliar rotación"}>{expandedChart === "rotation" ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button></div></header>
      <div className="rotation-comparison">
        <div className="rotation-comparison-legend"><button className={visibleRotationSeries.ingresos ? "" : "is-muted"} onClick={() => setVisibleRotationSeries((current) => ({ ...current, ingresos: !current.ingresos }))}><i style={{ background: "#05b13e" }} />Ingreso</button><button className={visibleRotationSeries.salidas ? "" : "is-muted"} onClick={() => setVisibleRotationSeries((current) => ({ ...current, salidas: !current.salidas }))}><i style={{ background: "#f4303f" }} />Salida</button></div>
        <div className="rotation-headcount-legend"><span>Personal al inicio del mes</span><span>Personal al fin del mes</span></div>
        <div className="rotation-comparison-list">
          {rotation.map((item, index) => <div className="rotation-comparison-row" key={item.mes}>
            <strong>{item.mes}</strong><span className="rotation-headcount">{item.personalInicio}</span>
            <button className="rotation-track-button" disabled={!item.ingresos.length} title={item.ingresos.length ? "Haz clic para ver trabajadores" : "Sin ingresos registrados"} onClick={() => setMovementDetail({ month: item.mes, label: "Ingresos", rows: item.ingresos })}><i style={{ width: visibleRotationSeries.ingresos ? `${(item.ingresos.length / rotationMaximum) * 100}%` : "0%", background: "#05b13e", "--rotation-index": index }} /><span>{visibleRotationSeries.ingresos ? item.ingresos.length : "—"}</span></button>
            <button className="rotation-track-button" disabled={!item.salidas.length} title={item.salidas.length ? "Haz clic para ver trabajadores" : "Sin salidas registradas"} onClick={() => setMovementDetail({ month: item.mes, label: "Salidas", rows: item.salidas })}><i style={{ width: visibleRotationSeries.salidas ? `${(item.salidas.length / rotationMaximum) * 100}%` : "0%", background: "#f4303f", "--rotation-index": index }} /><span>{visibleRotationSeries.salidas ? item.salidas.length : "—"}</span></button>
            <span className="rotation-headcount">{item.personalFin}</span>
          </div>)}
        </div>
      </div>
    </article>
    <article className={`panel personnel-chart-panel ${expandedChart === "reasons" ? "personnel-chart-panel--expanded" : ""}`}>
      <header className="panel__header"><div>{showErrors && <span className="eyebrow">Desvinculaciones</span>}<h2>{!showErrors ? "Motivos de salida" : `Motivos de Salida del Personal · ${selectedMonthName} ${year}`}</h2>{showErrors && <p>Distribución de las salidas registradas.</p>}</div><div className="personnel-chart-actions">{showErrors && <span className="panel-tag">{departed.length} salidas</span>}<button className="icon-button" onClick={() => setExpandedChart(expandedChart === "reasons" ? "" : "reasons")} aria-label={expandedChart === "reasons" ? "Cerrar vista ampliada" : "Ampliar motivos de salida"}>{expandedChart === "reasons" ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button></div></header>
      {exitReasons.length ? <><div className="personnel-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={exitReasons} dataKey="cantidad" nameKey="motivo" innerRadius={57} outerRadius={84} paddingAngle={3}>{exitReasons.map((item, index) => <Cell key={item.motivo} fill={exitReasonColors[index % exitReasonColors.length]} />)}</Pie><Tooltip contentStyle={chartTooltipStyle} /></PieChart></ResponsiveContainer><div><strong>{departed.length}</strong><small>Total</small></div></div><div className="personnel-reasons">{exitReasons.map((item, index) => <span key={item.motivo}><i style={{ background: exitReasonColors[index % exitReasonColors.length] }} />{item.motivo}<strong>{item.cantidad}</strong></span>)}</div></> : <div className="personnel-chart-empty"><strong>0</strong><span>No hay salidas registradas en {selectedMonthName} de {year}.</span></div>}
    </article>
    {!isZonal && <DashboardSection kicker="03 · Seguimiento y mejora" title="Desempeño del equipo" />}
    <StoreWorkerInsights isZonal={isZonal} storeId={storeId} />
    {showErrors && <>
    <DashboardSection kicker="Seguimiento del personal" title="Errores registrados" />
    <article className={`panel personnel-chart-panel personnel-chart-panel--errors ${expandedChart === "errors" ? "personnel-chart-panel--expanded" : ""}`}>
      <header className="panel__header"><div><span className="eyebrow">Calidad operativa</span><h2>Errores por Usuario o Área · {selectedMonthName} {year}</h2><p>Errores agrupados por la persona responsable y su categoría.</p></div><div className="personnel-chart-actions"><span className="panel-tag">{periodErrors.length} errores</span><button className="icon-button" onClick={() => setExpandedChart(expandedChart === "errors" ? "" : "errors")} aria-label={expandedChart === "errors" ? "Cerrar vista ampliada" : "Ampliar errores"}>{expandedChart === "errors" ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button></div></header>
      {errorsByResponsible.length ? <div className="dashboard-horizontal-bars">{errorsByResponsible.map((item, index) => <button key={item.name} className="dashboard-horizontal-bar" onClick={() => setErrorDetail(item)} title="Haz clic para ver el detalle"><span className="dashboard-horizontal-rank">{String(index + 1).padStart(2, "0")}</span><span className="dashboard-horizontal-label"><strong>{item.name}</strong><small>{item.area}</small></span><span className="dashboard-horizontal-track"><i style={{ width: `${(item.value / errorMaximum) * 100}%`, "--bar-index": index }} /></span><strong className="dashboard-horizontal-value">{item.value}</strong></button>)}</div> : <div className="personnel-chart-empty"><strong>0</strong><span>No hay errores registrados en {selectedMonthName} de {year}.</span></div>}
    </article>
    </>}
    {movementDetail && <div className="movement-modal" role="dialog" aria-modal="true" onMouseDown={(event) => { if (event.target === event.currentTarget) setMovementDetail(null); }}><section><header><div><span className="eyebrow">{movementDetail.month} {year}</span><h2>{movementDetail.label} de personal</h2></div><button className="icon-button" onClick={() => setMovementDetail(null)} aria-label="Cerrar"><X size={17} /></button></header><div className="movement-modal-list">{movementDetail.rows.map((person) => <div key={person.id}><span className="avatar">{person.nombres?.charAt(0)}</span><div><strong>{person.nombres} {person.apellidos}</strong><small>{movementDetail.label === "Ingresos" ? formatDate(person.fecha_ingreso) : formatDate(person.fecha_salida)}</small></div></div>)}</div></section></div>}
    {showErrors && errorDetail && <div className="dashboard-detail-modal" role="dialog" aria-modal="true" onMouseDown={(event) => { if (event.target === event.currentTarget) setErrorDetail(null); }}><section><header><div><span className="eyebrow">{errorDetail.area}</span><h2>{errorDetail.name}</h2><p>{errorDetail.value} error(es) en {selectedMonthName} de {year}</p></div><button className="icon-button" onClick={() => setErrorDetail(null)} aria-label="Cerrar"><X size={17} /></button></header><div className="dashboard-error-detail-list">{errorDetail.rows.map((row) => <article key={row.id}><span><AlertTriangle size={15} /></span><div><strong>{row.categoria}</strong><p>{row.descripcion}</p><small>{formatDate(row.fecha)}{row.accion_correctiva ? ` · Acción: ${row.accion_correctiva}` : ""}</small></div></article>)}</div></section></div>}
  </section>;
}

function daysUntil(value) { return Math.ceil((new Date(`${value}T12:00:00`) - new Date()) / 86400000); }
