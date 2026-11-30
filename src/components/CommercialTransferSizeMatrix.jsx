import React, { useMemo, useState } from 'react';
import { transferSizeMatrix, validTransferSeries } from '../../shared/transfer-size-matrix.js';
import { resolveProductSize } from '../commercial/product-sizes';

const labels = { best: 'Mejor destino', need: 'Necesita stock', excess: 'Excedente', healthy: 'Sin necesidad', missing: 'Sin registro' };
export default function CommercialTransferSizeMatrix({ data, busy, error, onRetry, sizeSystem, onSizeSystem }) {
  const [serie, setSerie] = useState('');
  const [source, setSource] = useState('');
  const [query, setQuery] = useState('');
  const [selectedSize, setSelectedSize] = useState('');
  const series = useMemo(() => [...new Set((data?.rows || []).map(row => row.serie).filter(validTransferSeries))].sort(), [data]);
  const options = series.filter(value => value.toLowerCase().includes(query.toLowerCase()));
  const stores = data?.stores || [];
  const names = new Map(stores.map(store => [store.storeId, store.alias || store.store || store.storeId]));
  const rows = useMemo(() => data ? transferSizeMatrix(data.rows, serie, data.stores, data.sourceStoreIds, source) : [], [data, serie, source]);
  const detail = data?.rows.find(row => row.serie === serie);
  if (busy) return <p role="status">Cargando detalle por serie y talla…</p>;
  if (error) return <div role="alert"><p>{error}</p><button type="button" className="transfer-reset" onClick={onRetry}>Reintentar matriz</button></div>;
  return <div className="transfer-series-view">
    <div className="transfer-series-controls">
      <label>Sistema de talla<select value={sizeSystem} onChange={event => onSizeSystem(event.target.value)}><option value="USA">USA</option><option value="EUR">EUR</option></select></label>
      <label>Buscar serie<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Escribe una serie" /></label>
      <label>Serie<select value={serie} onChange={event => { setSerie(event.target.value); setSelectedSize(''); }}><option value="">Selecciona una serie</option>{options.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Talla<select value={selectedSize} onChange={event => setSelectedSize(event.target.value)}><option value="">Todas las tallas</option>{rows.map(row => {
        const size = resolveProductSize({ productCode: `00000000000${row.size}`, line: detail?.line, product: detail?.product }, 'CALZADO', sizeSystem);
        return <option key={row.size} value={row.size}>{size ? `${size.label} ${sizeSystem}` : row.size}</option>;
      })}</select></label>
      <label>Enviar desde<select value={source} onChange={event => setSource(event.target.value)}><option value="">Todos mis orígenes</option>{stores.filter(store => data?.sourceStoreIds.includes(store.storeId)).map(store => <option key={store.storeId} value={store.storeId}>{names.get(store.storeId)}</option>)}</select></label>
    </div>
    <div className="transfer-series-legend">{Object.entries(labels).map(([state, label]) => <span key={state} className={`size-state-${state}`}>{label}</span>)}</div>
    {data?.metadata && <p>Stock al {data.metadata.stockCutoff} · Ventas hasta {data.metadata.salesCutoff}. Cantidades separadas por serie, talla y tienda.</p>}
    <p>Stock por talla y tienda. Cobertura = stock bueno ÷ venta diaria de los últimos 90 días. Objetivo: 60 días; origen con más de 90 días o sin ventas.</p>
    {!serie ? <p role="status">Selecciona una serie de CALZADO para comparar sus tallas.</p> : <>
      <h3>Serie {serie} · {detail?.brand} · {detail?.product}</h3>
      <div className="transfer-series-scroll" tabIndex={0} role="region" aria-label="Stock y destinos por serie y talla"><table className="transfer-series-table"><thead><tr><th scope="col">Talla</th>{stores.map(store => <th scope="col" key={store.storeId}>{names.get(store.storeId)}</th>)}<th scope="col">Total</th></tr></thead>
        <tbody>{rows.filter(row => !selectedSize || row.size === selectedSize).map(row => {
          const size = resolveProductSize({ productCode: `00000000000${row.size}`, line: detail?.line, product: detail?.product }, 'CALZADO', sizeSystem);
          return <tr key={row.size}><th scope="row">{size ? `${size.label} ${sizeSystem}` : row.size}<small>Código {row.size}</small></th>{row.cells.map(cell => <td key={cell.storeId} className={`size-state-${cell.state}`}>
            {cell.missing ? <span>Sin registro</span> : <><strong>{cell.stock} und</strong><small>Bueno: {cell.good} · Ventas 90D: {cell.sales}</small><small>{cell.days == null ? 'Sin ventas' : `${cell.days.toFixed(1)} días de cobertura`}</small><b>{labels[cell.state]}</b>{cell.routes.map(route => <small key={route.source}>Desde {names.get(route.source)}: hasta {route.quantity} und</small>)}</>}
          </td>)}<td><strong>{row.total}</strong></td></tr>;
        })}</tbody></table></div>
      {!rows.length && <p role="status">No hay tallas válidas para esta serie.</p>}
      <p>El verde destaca el destino con menor cobertura entre los que pueden recibir esa talla desde tus orígenes. En empate, prioriza mayores ventas. Las cantidades son alternativas y no se suman. Esta vista es de consulta; no agrega propuestas al carrito.</p>
    </>}
  </div>;
}
