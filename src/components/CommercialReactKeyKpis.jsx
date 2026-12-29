import React from "react";

function ActionCard({ card, onAction }) {
  const activate = () => onAction({ type: card.action });
  return <article className={card.className} role="button" tabIndex={0} aria-haspopup="dialog" title={card.title}
    onClick={activate} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); } }}>
    <span>{card.label}</span><strong className={card.valueClass || undefined}>{card.value}</strong>{card.note && <small>{card.note}</small>}<small className="kpi-evolution-link">VER EVOLUCIÓN MENSUAL</small>
  </article>;
}

export default function CommercialReactKeyKpis({ model, onAction }) {
  return <div className="kpi-strip" data-react-commercial-module="key-kpis">
    {model.actions.map(card => <ActionCard key={card.label} card={card} onAction={onAction} />)}
    <ActionCard card={{ label: "VENTA POR M²", value: model.saleM2, action: "saleM2", title: model.saleM2Title }} onAction={onAction} />
    <ActionCard card={{ label: <>VENTA POR PERSONA <em>{model.personnel} PERSONAS</em></>, className: "collaborator-kpi", value: model.saleCollaborator, valueClass: model.saleCollaboratorMissing ? "missing" : undefined, action: "saleCollaborator", title: model.saleCollaboratorTitle }} onAction={onAction} />
    <ActionCard card={{ label: "VARIACIÓN DE PRECIO", value: model.markup, valueClass: model.markupPositive ? "positive" : "negative", action: "markup", title: model.markupTitle }} onAction={onAction} />
    <ActionCard card={{ label: <>INVENTARIO VENDIDO{model.sellThroughStock && <em>{model.sellThroughStock}</em>}</>, value: model.sellThrough, valueClass: model.sellThroughMissing ? "missing" : undefined, action: "sellThrough", title: model.sellThroughTitle }} onAction={onAction} />
  </div>;
}
