import React, { useId } from "react";
import CommercialTransferSizeMatrix from "./CommercialTransferSizeMatrix";
import { Check, Plus } from "lucide-react";
import { TransferCartButton } from "./CommercialTransferCart";

function AddToCart({ selected, available, onClick }) {
  return <button type="button" className={`transfer-cart-add${selected ? " is-selected" : ""}`} disabled={selected || available === 0} title={available === 0 && !selected ? "El stock o la necesidad ya están cubiertos en tu selección" : undefined} onClick={event => { event.stopPropagation(); onClick(); }}>
    {selected ? <Check size={14} /> : <Plus size={14} />}{selected ? "Agregado" : available === 0 ? "Sin cupo" : "Agregar"}
  </button>;
}

function Filter({ label, value, options, empty, onChange }) {
  return <label>{label} <select value={value} onChange={event => onChange(event.target.value)}><option value="">{empty}</option>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
}

function StoreMetrics({ stock, sales, days, source }) {
  return <dl className="transfer-store-metrics" aria-label={source ? "Datos de la tienda origen" : "Datos de la tienda destino recomendada"}><div><dt>Stock vendible</dt><dd>{stock} und</dd></div><div><dt>Venta 90 días</dt><dd>{sales} und</dd></div><div><dt>Cobertura</dt><dd>{days}</dd></div></dl>;
}

export default function CommercialReactTransferModal({ model, onAction, embedded = false, readOnly = false }) {
  const seriesListId = useId();
  const emit = (type, value) => { if (!readOnly || !type.startsWith("cart-")) onAction({ type, value }); };
  return <section className={`card transfer-modal${embedded ? " transfer-matrix-embedded" : " chart-card chart-expanded ticket-modal"}`} data-react-commercial-module={embedded ? "size-transfer-table" : "transfer-modal"} role={embedded ? "region" : "dialog"} aria-modal={embedded ? undefined : true} aria-labelledby={embedded ? "transfer-matrix-title" : "transfer-title"} onKeyDown={event => { if (!embedded && event.key === "Escape") emit("close"); }}>
    {!embedded && <button type="button" className="chart-expand" aria-label="Cerrar oportunidades de traslado" onClick={() => emit("close")}>×</button>}
    <h2 id={embedded ? "transfer-matrix-title" : "transfer-title"}>{embedded || model.sizeMode ? "VENTA, STOCK Y TRASLADOS POR TALLA" : "SOBRESTOCK Y QUIEBRE · TRASLADOS ENTRE TIENDAS"}</h2>
    {model.visual !== 'sizes' && <div className="transfer-intro">{embedded && !readOnly && <TransferCartButton count={model.cartCount} onClick={() => emit("cart-open")} />}<div className="transfer-inline-totals" aria-live="polite" aria-atomic="true"><span>Stock total: <strong>{model.stockUnits} und</strong></span><span>Ventas totales · 90 días: <strong>{model.salesUnits} und</strong></span></div></div>}
    <div className="transfer-view-tabs" role="group" aria-label="Vista de transferencias">
      <button type="button" aria-pressed={model.visual !== 'sizes'} onClick={() => emit('visual', 'list')}>Lista de oportunidades</button>
      <button type="button" aria-pressed={model.visual === 'sizes'} onClick={() => emit('visual', 'sizes')}>Matriz por serie - CALZADO</button>
    </div>
    {model.visual === 'sizes' ? <CommercialTransferSizeMatrix data={model.sizeData} busy={model.sizeBusy} error={model.sizeError} sizeSystem={model.sizeSystem} onSizeSystem={value => emit("size-system", value)} onRetry={() => emit('retry-size-matrix')} /> : <div className="transfer-workspace"><aside className="transfer-filters" aria-label="Filtros de traslados"><div className="transfer-filter-heading"><strong>Filtros</strong></div>
      <Filter label="Rubro" value={model.rubro} options={model.rubros} empty="Selecciona un rubro" onChange={value => emit("rubro", value)} />
      {(model.rubro === "CALZADO" || model.rubro === "TEXTIL") && <>{model.rubro === "CALZADO" && <label>Sistema de talla <select value={model.sizeSystem} onChange={event => emit("size-system", event.target.value)}><option value="USA">USA</option><option value="EUR">EUR</option></select></label>}<Filter label="Talla" value={model.size} options={model.sizes} empty="Todas las tallas" onChange={value => emit("size", value)} /></>}
      <Filter label="Línea" value={model.line} options={model.lines} empty="Todas las líneas" onChange={value => emit("line", value)} />
      <Filter label="Marca" value={model.brand} options={model.brands} empty="Todas las marcas" onChange={value => emit("brand", value)} />
      <label>Serie <input type="search" list={seriesListId} value={model.serie || ""} placeholder="Escribe o selecciona una serie" onChange={event => emit("serie", event.target.value)} /><datalist id={seriesListId}>{(model.series || []).map(option => <option key={option.value} value={option.value} />)}</datalist></label>
      <Filter label="Tienda de origen" value={model.store} options={model.stores} empty="Todos los orígenes" onChange={value => emit("store", value)} />
      <label>Prioridad <select value={model.priority} onChange={event => emit("priority", event.target.value)}><option value="">Todas</option><option value="CRITICAL">Crítico</option><option value="ALERT">Alerta</option></select></label>
      <label className="transfer-search">Buscar producto <input type="search" placeholder="Código o nombre" value={model.search} onChange={event => emit("search", event.target.value)} /></label>
      <button type="button" className="transfer-reset" onClick={() => emit("reset")}>Limpiar filtros</button>
    </aside><div className="transfer-results"><div className="transfer-context">{model.codeError && <p role="alert">No se pudieron consultar los códigos Nissei. <button type="button" className="transfer-reset" onClick={() => emit("retry-codes")}>Reintentar códigos</button></p>}<p>Stock: {model.stockCutoff} · Ventas 90D: {model.salesCutoff}</p></div>
      {model.transferError ? <div className="transfer-empty" role="alert"><strong>{model.transferError}</strong><button type="button" className="transfer-reset" onClick={() => emit("retry-transfers")}>REINTENTAR</button></div>
        : model.noTransferProducts ? <div className="transfer-empty" role="status"><strong>Sin productos disponibles para traslados</strong></div>
        : !model.rubro ? <div className="transfer-empty" role="status"><strong>Selecciona un rubro</strong></div>
        : model.busy ? <div className="transfer-empty" role="status" aria-live="polite"><span className="loader" /><strong>Calculando destinos...</strong></div>
          : model.calculationError ? <div className="transfer-empty" role="alert"><strong>{model.calculationError}</strong></div>
            : model.detailFailed ? <p role="alert">No se pudo cargar el detalle de productos.</p>
              : !model.detailReady ? <p role="status">Cargando oportunidades de traslado…</p>
                : !model.routeCount ? <div className="transfer-empty" role="status"><strong>Sin resultados</strong><button type="button" className="transfer-reset" onClick={() => emit("reset")}>Limpiar filtros</button></div>
                  : <><div className="transfer-pagination" aria-label="Paginación de oportunidades"><p aria-live="polite"><strong>{model.productCount} productos / origen · {model.routeCount} rutas posibles</strong><span>Mostrando {model.from}–{model.to}</span></p><div><span>Página {model.page + 1} de {model.pageCount}</span><button type="button" disabled={model.page === 0} onClick={() => emit("page", model.page - 1)}>Anterior</button><button type="button" disabled={model.page + 1 >= model.pageCount} onClick={() => emit("page", model.page + 1)}>Siguiente</button></div></div>
                    <div className="transfer-list" tabIndex={0} role="region" aria-label="Destinos recomendados y comparación de tiendas"><table className="transfer-matrix"><thead><tr><th scope="col">Producto</th><th scope="col">Origen</th><th scope="col">Destino recomendado</th><th scope="col">Cantidad</th><th scope="col">Comparar</th></tr></thead><tbody>{model.rows.map((row, index) => <React.Fragment key={row.key}><tr className={`transfer-product-row${row.open ? " is-open" : ""}`} onClick={() => emit("row", row.key)}><th scope="row" className="transfer-product" title={row.productTitle}><strong>{row.product}</strong><span>Serie: {row.serie}</span>{row.size && <span className="transfer-size-inline">Talla {row.size}</span>}</th><td><strong>{row.sourceName}</strong><StoreMetrics source stock={row.sourceStock} sales={row.sourceSales} days={row.sourceDays} /></td><td><button type="button" className="transfer-best-trigger" title={row.bestDescription} aria-label={row.bestDescription} onClick={event => { event.stopPropagation(); emit("row", row.key); }}><span className="transfer-best-dot" aria-hidden="true" />{row.bestName}<span className="transfer-info" aria-hidden="true">i</span></button><StoreMetrics stock={row.bestStock} sales={row.bestSales} days={row.bestDays} />{!readOnly && <AddToCart selected={row.bestInCart} available={row.bestCartAvailable} onClick={() => emit("cart-add", row.bestCartKey)} />}</td><td><strong className="transfer-quantity">{row.quantity} <small>und</small></strong></td><td><button type="button" className="transfer-compare" aria-expanded={row.open} aria-controls={`transfer-detail-${index}`} onClick={event => { event.stopPropagation(); emit("row", row.key); }}><span>{row.open ? "Cerrar" : "Ver opciones"}</span><span className="transfer-option-count">{row.options.length}</span><span aria-hidden="true">{row.open ? "−" : "+"}</span></button></td></tr>
                      {row.open && <tr className="transfer-detail-row" id={`transfer-detail-${index}`}><td colSpan={5}><div className="transfer-comparison-header"><div><strong>Otros destinos</strong></div><span>{row.sourceName} → {row.options.length} opciones</span></div><div className="transfer-comparison-scroll"><table className="transfer-comparison"><thead><tr><th scope="col">Tienda destino</th><th scope="col">Stock vendible</th><th scope="col">Ventas 90D</th><th scope="col">Cobertura</th><th scope="col">Prioridad</th><th scope="col">Traslado posible</th>{!readOnly && <th scope="col">Selección</th>}</tr></thead><tbody>{row.options.map(route => <tr key={route.destination} className={route.best ? "is-best" : undefined}><th scope="row">{route.name} {route.best && <span className="transfer-best-label">MEJOR OPCIÓN</span>}</th><td>{route.stock} und</td><td>{route.sales} und</td><td>{route.days} días</td><td><span className={`transfer-priority${route.critical ? " is-critical" : ""}`}>{route.critical ? "Crítico" : "Alerta"}</span></td><td><strong>Hasta {route.suggested} und</strong></td>{!readOnly && <td><AddToCart selected={route.inCart} available={route.cartAvailable} onClick={() => emit("cart-add", route.cartKey)} /></td>}</tr>)}</tbody></table></div><p className="transfer-comparison-note">Las cantidades son alternativas; no se suman.</p></td></tr>}</React.Fragment>)}</tbody></table></div></>}
      {model.hasEstimates && <p className="transfer-footnote">Stock vendible estimado al 82% cuando no hay desglose de estado.</p>}
    </div></div>}
  </section>;
}
