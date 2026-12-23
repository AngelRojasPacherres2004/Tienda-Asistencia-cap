import React from "react";
import CommercialReactChart from "./CommercialReactChart";
import useCommercialCardExpansion from './useCommercialCardExpansion';

const ignoreClick = () => {};
const metrics = [["ROTATION", "ROTACIÓN"], ["MARKUP", "MARKUP"], ["TICKET", "TICKET PROM."], ["SALE_M2", "VENTA × M²"], ["SALES", "VENTA"]];

export default function CommercialReactRankingCard({ model, onAction }) {
  const { expanded, toggle } = useCommercialCardExpansion();
  return <article className={`card chart-card commercial-ranking-card${expanded ? ' chart-expanded' : ''}`} data-react-commercial-module="ranking-card">
    <button type="button" className="chart-expand" aria-label={expanded ? 'Cerrar ranking de tiendas ampliado' : 'Ampliar ranking de tiendas'} aria-expanded={expanded} onClick={toggle}>{expanded ? '×' : '⛶'}</button>
    <div className="ranking-title"><h2><svg><use href="/comercial/assets/icons.svg#ranking" /></svg> RANKING TIENDAS{model.periodLabel && <span className="chart-title-period"> · {model.periodLabel}</span>}</h2><small className="ranking-store-count">{model.countLabel} · {model.relativeRanking ? 'PRIMER PUESTO = 100%' : 'MENOR PUNTAJE = MEJOR'}</small><div className="ranking-metric-toggle" aria-label="Variables del ranking de tiendas">{metrics.map(([key, label]) => <button key={key} type="button" className={model.metrics.includes(key) ? "active" : undefined} aria-pressed={model.metrics.includes(key)} onClick={() => onAction({ type: "metric", value: key })}>{label}</button>)}</div></div>
    {model.loading ? <div className="card-inline-loader" role="status"><span className="loader" />Cargando comparación de tiendas…</div> : model.error ? <div className="card-inline-loader" role="alert"><strong>No se pudo cargar la comparación de tiendas.</strong><button type="button" className="retry-button" onClick={() => onAction({ type: "retry" })}>REINTENTAR</button></div> : <dashboard-chart style={{ boxSizing: "border-box", display: "block", width: "100%", maxWidth: "100%", minWidth: 0, height: "100%", minHeight: 0, overflow: "hidden", flex: 1 }}><div className="chart-host" style={{ boxSizing: "border-box", display: "block", width: "100%", height: "100%", minHeight: 0, overflow: "hidden" }}><CommercialReactChart chartId="store-ranking" label="Puntaje acumulado de tiendas según las variables comerciales seleccionadas" onClick={ignoreClick} option={model.option} /></div></dashboard-chart>}
  </article>;
}
