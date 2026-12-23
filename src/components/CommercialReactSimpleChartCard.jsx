import React from "react";
import CommercialReactChart from "./CommercialReactChart";
import useCommercialCardExpansion from './useCommercialCardExpansion';

const ignoreClick = () => {};

export default function CommercialReactSimpleChartCard({ model, onAction = ignoreClick }) {
  const { expanded, toggle } = useCommercialCardExpansion();
  const localExpansion = model.moduleId === 'hourly-card';
  return <article className={`${model.baseClasses || "card chart-card"} ${model.cardClass}${expanded ? ' chart-expanded' : ''}`} data-react-commercial-module={model.moduleId}>
    {localExpansion && <button type="button" className="chart-expand" aria-label={expanded ? 'Cerrar desempeño comercial por hora ampliado' : 'Ampliar desempeño comercial por hora'} aria-expanded={expanded} onClick={toggle}>{expanded ? '×' : '⛶'}</button>}
    {model.expandable && <button type="button" className="chart-expand" aria-label={model.expandLabel} onClick={() => onAction({ type: model.action || "expand" })}>⛶</button>}
    <h2><svg><use href={`/comercial/assets/icons.svg#${model.icon}`} /></svg> {model.title}{model.periodLabel && <span className="chart-title-period"> · {model.periodLabel}</span>}</h2>
    {model.ready ? <dashboard-chart style={{ boxSizing: "border-box", display: "block", width: "100%", maxWidth: "100%", minWidth: 0, height: "100%", minHeight: 0, overflow: "hidden", flex: 1 }}>
      <div className="chart-host" style={{ boxSizing: "border-box", display: "block", width: "100%", height: "100%", minHeight: 0, overflow: "hidden" }}>
        <CommercialReactChart chartId={model.chartId} label={model.label} onClick={ignoreClick} option={model.option} />
      </div>
    </dashboard-chart> : <div className="card-inline-loader" role="status"><span className="loader" />{model.loadingText}</div>}
  </article>;
}
