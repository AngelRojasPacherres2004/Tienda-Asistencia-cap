import React, { useEffect, useMemo, useRef, useState } from 'react';
import { transferSizeMatrix, validTransferSeries } from '../../shared/transfer-size-matrix.js';
import { resolveProductSize } from '../commercial/product-sizes';

const stockStates = { all: 'Todos los estados', good: 'BUENO', merma: 'MERMA', desmedro: 'DESMEDRO' };
function StateDetail({ selection, onClose }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  const { cell, serie, size, store } = selection;
  return <dialog ref={dialog} className="transfer-state-dialog" aria-labelledby="transfer-state-title" onCancel={event => { event.preventDefault(); onClose(); }} onClose={onClose} onKeyDown={event => event.stopPropagation()}>
    <h3 id="transfer-state-title">Estados del stock</h3>
    <p>Serie {serie} / Talla {size} / {store}</p>
    <table><thead><tr><th>Estado</th><th>Unidades</th></tr></thead><tbody>
      <tr><th>BUENO</th><td>{cell.good}</td></tr>
      <tr><th>MERMA</th><td>{cell.statesKnown ? cell.merma : 'Sin desglose'}</td></tr>
      <tr><th>DESMEDRO</th><td>{cell.statesKnown ? cell.desmedro : 'Sin desglose'}</td></tr>
      {!cell.statesKnown && <tr><th>Otros estados sin desglose</th><td>{cell.stock - cell.good}</td></tr>}
      <tr><th>Total físico</th><td>{cell.stock}</td></tr>
    </tbody></table>
    <h4>Origen y antigüedad por estado</h4>
    <p>Antigüedad al corte del {selection.cutoff || 'inventario'}. Es el origen del stock; no la fecha de llegada a esta tienda.</p>
    {!cell.originsKnown ? <p>Este corte no incluye el mes de origen. Actualiza los datos para consultar la antigüedad.</p> : cell.stockOrigins.length ? <table><thead><tr><th>Estado</th><th>Mes / año de origen</th><th>Antigüedad</th><th>Unidades</th></tr></thead><tbody>
      {cell.stockOrigins.map((origin, index) => <tr key={index}><td>{origin.state}</td><td>{origin.originMonth || 'Sin fecha'}</td><td>{origin.ageMonths == null ? 'Sin fecha válida' : `${origin.ageMonths} meses`}</td><td>{origin.units}</td></tr>)}
    </tbody></table> : <p>Sin existencias registradas en este corte.</p>}
    <button type="button" className="transfer-compare" onClick={onClose} autoFocus>Cerrar</button>
  </dialog>;
}
const labels = { best: 'Mejor destino', need: 'Necesita stock', excess: 'Excedente', healthy: 'Sin necesidad', missing: 'Sin registro' };
export default function CommercialTransferSizeMatrix({ data, busy, error, onRetry, sizeSystem, onSizeSystem }) {
  const [stockState, setStockState] = useState('all');
  const [selection, setSelection] = useState(null);
  const [serie, setSerie] = useState('');
  const [source, setSource] = useState('');
  const [query, setQuery] = useState('');
  const [selectedSize, setSelectedSize] = useState('');
  const series = useMemo(() => [...new Set((data?.rows || []).map(row => row.serie).filter(validTransferSeries))].sort(), [data]);
  const options = series.filter(value => value.toLowerCase().includes(query.toLowerCase()));
  const stores = data?.stores || [];
  const names = new Map(stores.map(store => [store.storeId, store.alias || store.store || store.storeId]));
  const rows = useMemo(() => data ? transferSizeMatrix(data.rows, serie, data.stores, data.sourceStoreIds, source) : [], [data, serie, source]);
  const quantity = cell => stockState === 'all' ? cell.stock || 0 : cell[stockState] || 0;
  const visibleRows = rows.filter(row => (!selectedSize || row.size === selectedSize) && (stockState === 'all' || row.cells.some(cell => quantity(cell) > 0)));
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
      <label>Estado del stock<select value={stockState} onChange={event => setStockState(event.target.value)}>{Object.entries(stockStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Enviar desde<select value={source} onChange={event => setSource(event.target.value)}><option value="">Todos mis orígenes</option>{stores.filter(store => data?.sourceStoreIds.includes(store.storeId)).map(store => <option key={store.storeId} value={store.storeId}>{names.get(store.storeId)}</option>)}</select></label>
    </div>
    <div className="transfer-series-legend">{Object.entries(labels).map(([state, label]) => <span key={state} className={`size-state-${state}`}>{label}</span>)}</div>
    {data?.metadata && <p>Stock al {data.metadata.stockCutoff} · Ventas hasta {data.metadata.salesCutoff}. Cantidades separadas por serie, talla y tienda.</p>}
    {data?.rows.some(row => row.mermaStockUnits == null || row.desmedroStockUnits == null) && <p role="status">Este corte contiene datos sin desglose de MERMA y DESMEDRO. Actualiza los datos para consultar esos estados con el filtro.</p>}
    <p>Se muestra el stock de todos los estados. Pulsa Ver estados para consultar el desglose. El filtro cambia las cantidades visibles; las recomendaciones usan stock BUENO.</p>
    <p>Stock por talla y tienda. Cobertura = stock bueno ÷ venta diaria de los últimos 90 días. Objetivo: 60 días; origen con más de 90 días o sin ventas.</p>
    {!serie ? <p role="status">Selecciona una serie de CALZADO para comparar sus tallas.</p> : <>
      <h3>Serie {serie} · {detail?.brand} · {detail?.product}</h3>
      <div className="transfer-series-scroll" tabIndex={0} role="region" aria-label="Stock y destinos por serie y talla"><table className="transfer-series-table"><thead><tr><th scope="col">Talla</th>{stores.map(store => <th scope="col" key={store.storeId}>{names.get(store.storeId)}</th>)}<th scope="col">Total</th></tr></thead>
        <tbody>{visibleRows.map(row => {
          const size = resolveProductSize({ productCode: `00000000000${row.size}`, line: detail?.line, product: detail?.product }, 'CALZADO', sizeSystem);
          return <tr key={row.size}><th scope="row">{size ? `${size.label} ${sizeSystem}` : row.size}<small>Código {row.size}</small></th>{row.cells.map(cell => <td key={cell.storeId} className={`size-state-${cell.state}`}>
            {cell.missing ? <span>Sin registro</span> : <><strong>{quantity(cell)} und</strong><small>{stockStates[stockState]}</small><button type="button" className="transfer-compare" onClick={() => setSelection({ cell, serie, cutoff: data?.metadata?.stockCutoff, size: size ? `${size.label} ${sizeSystem}` : row.size, store: names.get(cell.storeId) })}>Ver estados</button><small>Bueno: {cell.good} · Ventas 90D: {cell.sales}</small><small>{cell.days == null ? 'Sin ventas' : `${cell.days.toFixed(1)} días de cobertura`}</small><b>{labels[cell.state]}</b>{cell.routes.map(route => <small key={route.source}>Desde {names.get(route.source)}: hasta {route.quantity} und</small>)}</>}
          </td>)}<td><strong>{row.cells.reduce((total, cell) => total + quantity(cell), 0)}</strong></td></tr>;
        })}</tbody></table></div>
      {!visibleRows.length && <p role="status">No hay tallas con los filtros seleccionados.</p>}
      <p>El verde destaca el destino con menor cobertura entre los que pueden recibir esa talla desde tus orígenes. En empate, prioriza mayores ventas. Las cantidades son alternativas y no se suman. Esta vista es de consulta; no agrega propuestas al carrito.</p>
    </>}
    {selection && <StateDetail selection={selection} onClose={() => setSelection(null)} />}
  </div>;
}
