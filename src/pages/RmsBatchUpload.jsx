import { useCallback, useEffect, useRef, useState } from "react";
import { FileSpreadsheet, HardDriveUpload, ShieldCheck } from "lucide-react";
import { api, formatDateTime } from "../lib/api";
import { Notice, PageHeader } from "../components/UI";
import UploadPicker from "../components/UploadPicker";
import {
  COMMERCIAL_BATCH_MAX_BYTES, COMMERCIAL_BATCH_SOURCES,
  validateCommercialBatchFile, validateCutoff,
} from "../../shared/commercialBatch.js";
import { SYSTEM_UPLOAD_MAX_BYTES, validateSystemUpload } from "../../shared/systemUpload.js";
import "./system-uploads.css";

const BATCH_STATUS_LABEL = {
  pending_processing: "En cola de actualización",
  queued: "En cola de actualización",
  processing: "Actualizando dashboard",
  published: "Publicado",
  failed: "Requiere revisión",
  obsolete: "Ya publicado",
};

async function checkSignature(file) {
  const head = String.fromCharCode(...new Uint8Array(await file.slice(0, 4).arrayBuffer()));
  const tail = String.fromCharCode(...new Uint8Array(await file.slice(-4).arrayBuffer()));
  if (head !== "PAR1" || tail !== "PAR1") throw new Error(`${file.name} no es un Parquet válido.`);
}

async function sha256(file) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sendPart(url, body) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, { method: "PUT", body });
      if (response.ok) return;
      if (response.status !== 429 && response.status < 500) throw new Error("La carga fue rechazada. Vuelve a iniciar el lote.");
    } catch (failure) {
      if (failure.message === "La carga fue rechazada. Vuelve a iniciar el lote." || attempt === 2) throw failure;
    }
    if (attempt < 2) await new Promise(resolve => window.setTimeout(resolve, 1000 * (attempt + 1)));
  }
  throw new Error("No se pudo enviar una parte del archivo. Revisa la conexión y vuelve a cargar el lote.");
}

export default function RmsBatchUpload() {
  const [cutoff, setCutoff] = useState("");
  const [stockConfirmed, setStockConfirmed] = useState(false);
  const [files, setFiles] = useState({});
  const [batches, setBatches] = useState([]);
  const [lastProcessed, setLastProcessed] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  // El botón se deshabilita al renderizar, pero esta marca también cubre dos
  // eventos submit que lleguen antes de que React pinte el estado `busy`.
  const submitLock = useRef(false);

  const expectedSources = COMMERCIAL_BATCH_SOURCES;
  const ready = Boolean(cutoff) && stockConfirmed && expectedSources.every(item => files[item.id]);

  const refresh = useCallback(async () => {
    try {
      const history = await api("/systems/batches");
      setBatches(history.batches || []);
      setLastProcessed(history.lastProcessedAt ? { at: history.lastProcessedAt, cutoff: history.lastProcessedCutoff, version: history.lastProcessedVersion } : null);
    } catch (failure) { setError(failure.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 20_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function submit(event) {
    const form = event.currentTarget;
    event.preventDefault();
    if (submitLock.current || busy) return;
    setError(""); setMessage("");
    if (!ready) { setError("Selecciona el corte, adjunta los cuatro reportes y confirma la fecha real del stock."); return; }
    submitLock.current = true;
    const receipts = [];
    let completed = false;
    try {
      validateCutoff(cutoff);
      setBusy(true); setProgress(2);
      const selected = expectedSources.map(item => {
        const file = files[item.id];
        validateCommercialBatchFile(item.id, file.name, cutoff);
        return { source: item.id, file, validated: validateSystemUpload({ source: item.id, fileName: file.name, fileSize: file.size }) };
      });
      if (selected.reduce((total, item) => total + item.file.size, 0) > COMMERCIAL_BATCH_MAX_BYTES) throw new Error("El lote completo no debe superar 300 MB.");
      for (const item of selected) {
        if (item.validated.extension === ".parquet") await checkSignature(item.file);
        else {
          const head = new Uint8Array(await item.file.slice(0, 4).arrayBuffer());
          if (head[0] !== 80 || head[1] !== 75 || head[2] !== 3 || head[3] !== 4) throw new Error(`${item.file.name} no es un Excel .xlsx válido.`);
        }
        item.checksum = await sha256(item.file);
      }
      const batchId = crypto.randomUUID();
      const totalParts = selected.reduce((total, item) => total + item.validated.chunks, 0);
      let uploadedParts = 0;
      for (const { source, file, checksum } of selected) {
        const session = await api("/systems/batches/start", { method: "POST", body: { batchId, cutoff, source, fileName: file.name, fileSize: file.size, sha256: checksum, stockCutoffConfirmed: stockConfirmed } });
        receipts.push(session.receipt);
        for (let index = 0; index < session.parts.length; index += 1) {
          const body = new FormData();
          body.append("", file.slice(index * session.chunkSize, (index + 1) * session.chunkSize), `part-${index}.bin`);
          await sendPart(session.parts[index], body);
          uploadedParts += 1; setProgress(Math.round((uploadedParts / totalParts) * 100));
        }
      }
      await api("/systems/batches/complete", { method: "POST", body: { receipts } });
      completed = true;
      setMessage(`Lote ${cutoff.slice(0, 7)} · corte ${cutoff} recibido. La actualización global quedó en cola.`);
      setFiles({}); setStockConfirmed(false);
      // React libera el SyntheticEvent al cruzar los await. Por eso se guarda
      // el formulario antes de la primera espera y nunca se lee currentTarget
      // aquí: la carga ya estaba registrada y no debe convertirse en error.
      if (form?.isConnected) form.reset();
      await refresh();
    } catch (failure) {
      if (receipts.length && !completed) await api("/systems/batches/cancel", { method: "POST", body: { receipts } }).catch(() => {});
      setError(failure.message || "No se pudo completar el lote.");
    } finally { submitLock.current = false; setBusy(false); setProgress(0); }
  }

  return <div className="system-uploads commercial-batch">
    <PageHeader eyebrow="Carga RMS" title="Carga de reportes comerciales" />
    {error && <Notice type="error" onClose={() => setError("")}>{error}</Notice>}
    {message && <Notice onClose={() => setMessage("")}>{message}</Notice>}
    <form className="system-uploads__card" onSubmit={submit}>
      <div className="system-uploads__heading"><HardDriveUpload size={23} /><h2>Validar y cargar lote</h2></div>
      <div className="commercial-batch__fields" style={{ marginBottom: 16 }}>
        <label className="system-uploads__field"><span>FECHA DE CORTE</span><input type="date" value={cutoff} disabled={busy} onChange={event => { setCutoff(event.target.value); setStockConfirmed(false); }} required /></label>
      </div>
      <p className="system-uploads__hint"><ShieldCheck size={15} /> Adjunta los acumulados desde el primer día del mes hasta el corte y el stock de ese mismo corte. La ficha de carga se genera automáticamente.</p>
      <div className="commercial-batch__fields">
        {expectedSources.map(item => <div className="system-uploads__field" key={item.id}><span>{item.label}</span><UploadPicker label={`Seleccionar ${item.label}`} file={files[item.id]} accept=".xlsx,.parquet" disabled={busy} onChange={file => { setFiles(prev => ({ ...prev, [item.id]: file })); if (item.id === "stock") setStockConfirmed(false); }} /></div>)}
      </div>
      <p className="system-uploads__hint">Acepta Excel .xlsx o Parquet. Máximo {Math.round(SYSTEM_UPLOAD_MAX_BYTES / 1024 / 1024)} MB por archivo. El procesador verifica columnas y fechas antes de publicar.</p>
      <label className="system-uploads__field"><span><input type="checkbox" checked={stockConfirmed} disabled={busy} onChange={event => setStockConfirmed(event.target.checked)} /> Confirmo que el stock representa el saldo al cierre de {cutoff || "la fecha seleccionada"}, sin movimientos posteriores.</span></label>
      <p className="system-uploads__hint">La recepción no significa publicación: el lote se valida y procesa en segundo plano. Si falla, consulta el detalle en el historial.</p>
      {busy && <div className="system-uploads__progress" role="progressbar" aria-valuenow={progress} aria-valuemin="0" aria-valuemax="100"><div style={{ width: `${progress}%` }} /></div>}
      <button className="button button--primary" type="submit" disabled={busy || !ready}>{busy ? `Cargando ${progress}%…` : "Cargar lote validado"}</button>
    </form>
    <section className="system-uploads__card system-uploads__history">
      <div className="system-uploads__heading"><FileSpreadsheet size={22} /><h2>Lotes recibidos</h2></div>
      <p className="system-uploads__hint">{lastProcessed ? <>Último procesamiento publicado: <strong>{formatDateTime(lastProcessed.at)}</strong>{lastProcessed.cutoff ? ` · corte ${lastProcessed.cutoff}` : ""}{lastProcessed.version ? ` · versión ${lastProcessed.version}` : ""}.</> : "Aún no existe un lote publicado."}</p>
      {loading ? <p>Cargando…</p> : batches.length ? <div className="system-uploads__table-wrap"><table><thead><tr><th>Corte</th><th>Fuentes</th><th>Recibido</th><th>Estado</th></tr></thead><tbody>{batches.map(batch => <tr key={batch.id}><td>{batch.cutoff || "—"}</td><td>{batch.files.map(file => file.source).join(" · ")}</td><td>{formatDateTime(batch.receivedAt)}</td><td title={batch.message || ""}>{BATCH_STATUS_LABEL[batch.status] || batch.status}</td></tr>)}</tbody></table></div> : <p className="system-uploads__empty">No hay lotes recibidos.</p>}
    </section>
  </div>;
}
