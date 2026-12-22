import {resolveCommercialAiKey} from '../lib/commercial-ai-connection.js';
export function createIntakeDomain({
  bodyOf, COMMERCIAL_BATCH_MAX_BYTES, COMMERCIAL_BATCH_SOURCES,
  commercialAssistantMessages, commercialBatchCutoffPath, commercialBatchPath, commercialBatchSources,
  currentCommercialAccess, dbError, httpError, jwt, jwtSecret, randomUUID,
  supabase, SYSTEM_SOURCES, SYSTEM_UPLOAD_CHUNK_SIZE, systemManifestPath, systemPartPath,
  validateBatchChecksum, validateBatchId, validateCommercialBatchFile, validateCutoff, validateSystemUpload,
}) {
  const systemsStorage = () => supabase.storage.from("dashboard-data");

  async function assertSystemsUser(sessionUser) {
    if (sessionUser.rol !== "sistemas") throw httpError("Solo el rol Sistemas puede administrar cargas generales.", 403);
    const { data, error } = await supabase.from("usuarios").select("rol,estado")
      .eq("id", sessionUser.id).maybeSingle();
    if (error) throw dbError(error);
    if (data?.rol !== "sistemas" || data.estado !== "activo") {
      throw httpError("Tu usuario de Sistemas ya no está activo.", 403);
    }
  }

  async function systemUploadStart(event, sessionUser) {
    await assertSystemsUser(sessionUser);
    const input = bodyOf(event);
    let validated;
    try { validated = validateSystemUpload(input); }
    catch (error) { throw httpError(error.message, 400); }
    const uploadId = randomUUID();
    const parts = [];
    // El bucket privado limita cada objeto a 6 MB; cada parte queda por debajo de ese tope.
    for (let offset = 0; offset < validated.chunks; offset += 8) {
      const batch = await Promise.all(Array.from({ length: Math.min(8, validated.chunks - offset) }, (_, position) => {
        const index = offset + position;
        return systemsStorage().createSignedUploadUrl(systemPartPath(uploadId, index));
      }));
      for (const result of batch) {
        if (result.error || !result.data?.signedUrl) {
          console.error("No se pudo firmar una parte de la carga:", result.error?.message);
          throw httpError("No se pudo preparar la carga. Intenta nuevamente.", 503);
        }
        parts.push(result.data.signedUrl);
      }
    }
    const receipt = jwt.sign({ purpose: "systems-upload", userId: sessionUser.id,
      uploadId, source: input.source, fileName: input.fileName.trim(), fileSize: input.fileSize,
      chunks: validated.chunks }, jwtSecret(), { expiresIn: "2h" });
    return { uploadId, chunkSize: SYSTEM_UPLOAD_CHUNK_SIZE, parts, receipt };
  }

  async function systemUploadComplete(event, sessionUser) {
    await assertSystemsUser(sessionUser);
    const ticket = systemUploadTicket(bodyOf(event).receipt, sessionUser);
    let validated;
    try { validated = validateSystemUpload(ticket); }
    catch { throw httpError("Los datos de la carga no son válidos.", 400); }
    if (validated.chunks !== ticket.chunks) throw httpError("La cantidad de partes no coincide.", 400);
    const paths = Array.from({ length: ticket.chunks }, (_, index) => systemPartPath(ticket.uploadId, index));
    for (let offset = 0; offset < paths.length; offset += 8) {
      const batch = await Promise.all(paths.slice(offset, offset + 8).map(path => systemsStorage().info(path)));
      for (let position = 0; position < batch.length; position += 1) {
        const index = offset + position;
        const expected = Math.min(SYSTEM_UPLOAD_CHUNK_SIZE, ticket.fileSize - index * SYSTEM_UPLOAD_CHUNK_SIZE);
        if (batch[position].error || Number(batch[position].data?.size) !== expected) {
          throw httpError(`La parte ${index + 1} no llegó completa. Reintenta la carga.`, 409);
        }
      }
    }
    const manifest = { id: ticket.uploadId, source: ticket.source,
      sourceLabel: validated.definition.label, fileName: ticket.fileName, fileSize: ticket.fileSize,
      chunkSize: SYSTEM_UPLOAD_CHUNK_SIZE, parts: paths, uploadedBy: sessionUser.id,
      receivedAt: new Date().toISOString(), status: "received" };
    const { error } = await systemsStorage().upload(systemManifestPath(ticket.uploadId),
      Buffer.from(JSON.stringify(manifest)), { contentType: "application/json", upsert: false });
    if (error) {
      if (String(error.statusCode) === "409") throw httpError("Esta carga ya fue registrada.", 409);
      console.error("No se pudo registrar la carga:", error.message);
      throw httpError("Se recibieron las partes, pero no se pudo registrar la carga.", 503);
    }
    return { upload: manifest };
  }

  function systemUploadTicket(receipt, sessionUser) {
    let ticket;
    try { ticket = jwt.verify(receipt, jwtSecret()); }
    catch { throw httpError("La carga expiró. Vuelve a seleccionar el archivo.", 400); }
    if (ticket.purpose !== "systems-upload" || ticket.userId !== sessionUser.id) {
      throw httpError("Esta carga no pertenece a tu usuario.", 403);
    }
    return ticket;
  }

  async function systemUploadCancel(event, sessionUser) {
    await assertSystemsUser(sessionUser);
    const ticket = systemUploadTicket(bodyOf(event).receipt, sessionUser);
    let validated;
    try { validated = validateSystemUpload(ticket); }
    catch { throw httpError("Los datos de la carga no son válidos.", 400); }
    if (validated.chunks !== ticket.chunks) throw httpError("La cantidad de partes no coincide.", 400);
    const { data } = await systemsStorage().info(systemManifestPath(ticket.uploadId));
    if (data) throw httpError("La carga ya fue registrada y no puede cancelarse.", 409);
    const paths = Array.from({ length: ticket.chunks }, (_, index) => systemPartPath(ticket.uploadId, index));
    const { error } = await systemsStorage().remove(paths);
    if (error) throw httpError("No se pudieron limpiar las partes incompletas.", 503);
    return { ok: true };
  }

  async function systemUploadsList(sessionUser) {
    await assertSystemsUser(sessionUser);
    const { data, error } = await systemsStorage().list("intake-manifests", {
      limit: 30, sortBy: { column: "created_at", order: "desc" },
    });
    if (error) throw httpError("No se pudo consultar el historial de cargas.", 503);
    const rows = (await Promise.all((data || []).filter(item => item.name.endsWith(".json"))
      .map(async item => {
        const result = await systemsStorage().download(`intake-manifests/${item.name}`);
        if (result.error || !result.data) return null;
        try {
          const { id, source, sourceLabel, fileName, fileSize, receivedAt, status } = JSON.parse(await result.data.text());
          return { id, source, sourceLabel, fileName, fileSize, receivedAt, status };
        } catch { return null; }
      }))).filter(Boolean);
    return { sources: SYSTEM_SOURCES, uploads: rows };
  }

  async function assertBatchPublisher(sessionUser) {
    if (!["sistemas", "asistente_comercial"].includes(sessionUser.rol)) {
      throw httpError("Solo Sistemas o Asistente Comercial pueden cargar el lote operativo.", 403);
    }
    const { data, error } = await supabase.from("usuarios").select("rol,estado")
      .eq("id", sessionUser.id).maybeSingle();
    if (error) throw dbError(error);
    if (!["sistemas", "asistente_comercial"].includes(data?.rol) || data.estado !== "activo") {
      throw httpError("Tu usuario no está activo para cargar datos comerciales.", 403);
    }
  }

  function commercialBatchTicket(receipt, sessionUser) {
    let ticket;
    try { ticket = jwt.verify(receipt, jwtSecret()); }
    catch { throw httpError("La carga expiró. Vuelve a seleccionar los archivos.", 400); }
    if (ticket.purpose !== "commercial-batch-upload" || ticket.userId !== sessionUser.id) {
      throw httpError("Esta carga no pertenece a tu usuario.", 403);
    }
    return ticket;
  }

  async function existingCommercialBatchForCutoff(cutoff) {
    const { data, error } = await systemsStorage().list("commercial-intake", {
      limit: 1000, sortBy: { column: "created_at", order: "desc" },
    });
    if (error) throw httpError("No se pudo verificar los lotes recibidos para esa fecha.", 503);
    for (const item of (data || []).filter(row => row.name.endsWith(".json"))) {
      const result = await systemsStorage().download(`commercial-intake/${item.name}`);
      if (result.error || !result.data) continue;
      try {
        const batch = JSON.parse(await result.data.text());
        if (batch?.cutoff === cutoff) return batch;
      } catch { /* Un manifiesto dañado no bloquea la revisión de los demás. */ }
    }
    return null;
  }

  async function commercialBatchStart(event, sessionUser) {
    await assertBatchPublisher(sessionUser);
    const input = bodyOf(event);
    try {
      validateBatchId(input.batchId);
      validateCutoff(input.cutoff);
      validateCommercialBatchFile(input.source, input.fileName, input.cutoff);
      validateBatchChecksum(input.sha256);
    } catch (error) { throw httpError(error.message, 400); }
    let validated;
    try { validated = validateSystemUpload(input); }
    catch (error) { throw httpError(error.message, 400); }
    if (![".parquet", ".xlsx"].includes(validated.extension)) {
      throw httpError("El lote operativo acepta Excel .xlsx o Parquet.", 400);
    }
    if (input.source === "stock" && input.stockCutoffConfirmed !== true) {
      throw httpError("Confirma que el saldo de stock corresponde a la fecha de corte seleccionada.", 400);
    }
    const { data: registeredBatch } = await systemsStorage().info(commercialBatchPath(input.batchId));
    if (registeredBatch) throw httpError("El lote ya fue registrado.", 409);
    const uploadId = randomUUID();
    const parts = [];
    for (let offset = 0; offset < validated.chunks; offset += 8) {
      const results = await Promise.all(Array.from({ length: Math.min(8, validated.chunks - offset) }, (_, position) =>
        systemsStorage().createSignedUploadUrl(systemPartPath(uploadId, offset + position))));
      for (const result of results) {
        if (result.error || !result.data?.signedUrl) throw httpError("No se pudo preparar la carga RMS.", 503);
        parts.push(result.data.signedUrl);
      }
    }
    const receipt = jwt.sign({ purpose: "commercial-batch-upload", userId: sessionUser.id,
      batchId: input.batchId, cutoff: input.cutoff, uploadId, source: input.source,
      fileName: input.fileName.trim(), fileSize: input.fileSize, sha256: input.sha256,
      stockCutoffConfirmed: input.stockCutoffConfirmed === true,
      chunks: validated.chunks },
    jwtSecret(), { expiresIn: "3h" });
    return { chunkSize: SYSTEM_UPLOAD_CHUNK_SIZE, parts, receipt };
  }

  async function commercialBatchComplete(event, sessionUser) {
    await assertBatchPublisher(sessionUser);
    const input = bodyOf(event);
    const receipts = Array.isArray(input.receipts) ? input.receipts : [];
    const tickets = receipts.map(receipt => commercialBatchTicket(receipt, sessionUser));
    if (!tickets.length) throw httpError("Adjunta los archivos Parquet del lote.", 400);
    try {
      tickets.forEach(ticket => { validateBatchId(ticket.batchId); validateCutoff(ticket.cutoff); });
    } catch (error) { throw httpError(error.message, 400); }
    const { batchId, cutoff } = tickets[0];
    if (tickets.some(ticket => ticket.batchId !== batchId || ticket.cutoff !== cutoff)) {
      throw httpError("Los archivos pertenecen a lotes o fechas diferentes.", 400);
    }
    try { commercialBatchSources(tickets, cutoff); }
    catch (error) { throw httpError(error.message, 400); }
    if (tickets.reduce((total, ticket) => total + ticket.fileSize, 0) > COMMERCIAL_BATCH_MAX_BYTES) {
      throw httpError("El lote completo supera 300 MB.", 400);
    }
    const { data: existing } = await systemsStorage().info(commercialBatchPath(batchId));
    if (existing) throw httpError("Este lote ya se registró.", 409);
    const sameCutoff = await existingCommercialBatchForCutoff(cutoff);
    if (sameCutoff) {
      throw httpError(`Ya existe un lote recibido para el corte ${cutoff}. No lo cargues dos veces.`, 409);
    }
    const files = [];
    for (const ticket of tickets) {
      let validated;
      try { validated = validateSystemUpload(ticket); }
      catch (error) { throw httpError(error.message, 400); }
      try { validateBatchChecksum(ticket.sha256); }
      catch (error) { throw httpError(error.message, 400); }
      if (![".parquet", ".xlsx"].includes(validated.extension)) {
        throw httpError("El lote operativo acepta Excel .xlsx o Parquet.", 400);
      }
      if (ticket.chunks !== validated.chunks) throw httpError("La cantidad de partes no coincide.", 400);
      const paths = Array.from({ length: ticket.chunks }, (_, index) => systemPartPath(ticket.uploadId, index));
      for (let offset = 0; offset < paths.length; offset += 8) {
        const results = await Promise.all(paths.slice(offset, offset + 8).map(path => systemsStorage().info(path)));
        for (let index = 0; index < results.length; index += 1) {
          const expected = Math.min(SYSTEM_UPLOAD_CHUNK_SIZE, ticket.fileSize - (offset + index) * SYSTEM_UPLOAD_CHUNK_SIZE);
          if (results[index].error || Number(results[index].data?.size) !== expected) {
            throw httpError(`Falta una parte del archivo ${ticket.source}. Vuelve a cargar el lote.`, 409);
          }
        }
      }
      if (ticket.source === "stock" && ticket.stockCutoffConfirmed !== true) {
        throw httpError("Falta confirmar el corte del stock.", 400);
      }
      files.push({ stockCutoffConfirmed: ticket.stockCutoffConfirmed === true, source: ticket.source, fileName: ticket.fileName, fileSize: ticket.fileSize,
        sha256: ticket.sha256, chunkSize: SYSTEM_UPLOAD_CHUNK_SIZE, parts: paths });
    }
    const manifest = { id: batchId, cutoff, files, uploadedBy: sessionUser.id,
      receivedAt: new Date().toISOString(), status: "queued" };
    const lockPath = commercialBatchCutoffPath(cutoff);
    const { error: lockError } = await systemsStorage().upload(lockPath,
      Buffer.from(JSON.stringify({ batchId, cutoff, receivedAt: manifest.receivedAt })),
      { contentType: "application/json", upsert: false });
    if (lockError) {
      if (String(lockError.statusCode) === "409" || /already exists/i.test(String(lockError.message || ""))) {
        throw httpError(`Ya existe un lote recibido para el corte ${cutoff}. No lo cargues dos veces.`, 409);
      }
      console.error("No se pudo bloquear el corte del lote comercial:", lockError.message);
      throw httpError("No se pudo reservar la fecha de corte del lote. Intenta nuevamente.", 503);
    }
    const { error } = await systemsStorage().upload(commercialBatchPath(batchId),
      Buffer.from(JSON.stringify(manifest)), { contentType: "application/json", upsert: false });
    if (error) {
      await systemsStorage().remove([lockPath]).catch(() => {});
      if (String(error.statusCode) === "409") throw httpError("Este lote ya se registró.", 409);
      throw httpError("Los archivos llegaron, pero no se pudo registrar el lote.", 503);
    }
    return { batch: { id: batchId, cutoff, files: files.map(({ source, fileName, fileSize }) => ({ source, fileName, fileSize })),
      receivedAt: manifest.receivedAt, status: manifest.status } };
  }

  async function commercialBatchCancel(event, sessionUser) {
    await assertBatchPublisher(sessionUser);
    const tickets = (Array.isArray(bodyOf(event).receipts) ? bodyOf(event).receipts : [])
      .map(receipt => commercialBatchTicket(receipt, sessionUser));
    if (!tickets.length || tickets.length > COMMERCIAL_BATCH_SOURCES.length) throw httpError("Lote no válido.", 400);
    const batchId = tickets[0].batchId;
    if (tickets.some(ticket => ticket.batchId !== batchId)) throw httpError("Lote no válido.", 400);
    const { data: existing } = await systemsStorage().info(commercialBatchPath(batchId));
    if (existing) throw httpError("El lote ya fue registrado.", 409);
    const paths = tickets.flatMap(ticket => Array.from({ length: ticket.chunks }, (_, index) => systemPartPath(ticket.uploadId, index)));
    for (let offset = 0; offset < paths.length; offset += 100) {
      const { error } = await systemsStorage().remove(paths.slice(offset, offset + 100));
      if (error) throw httpError("No se pudieron limpiar las partes incompletas.", 503);
    }
    return { ok: true };
  }

  async function commercialBatchesList(sessionUser) {
    await assertBatchPublisher(sessionUser);
    const [{ data, error }, { data: statuses, error: statusError }, { data: releases, error: releaseError }] = await Promise.all([
      systemsStorage().list("commercial-intake", {
      limit: 20, sortBy: { column: "created_at", order: "desc" },
      }),
      systemsStorage().list("commercial-batch-status", {
        limit: 100, sortBy: { column: "created_at", order: "desc" },
      }),
      supabase.from("dashboard_releases")
        .select("published_at,sales_cutoff,stock_cutoff,version")
        .eq("status", "published").order("published_at", { ascending: false }).limit(1),
    ]);
    if (error || releaseError || statusError) throw httpError("No se pudo consultar el historial de lotes.", 503);
    const states = new Map((await Promise.all((statuses || []).filter(item => item.name.endsWith(".json")).map(async item => {
      const result = await systemsStorage().download(`commercial-batch-status/${item.name}`);
      if (result.error || !result.data) return null;
      try {
        const state = JSON.parse(await result.data.text());
        return state?.batchId && state?.state ? [state.batchId, state] : null;
      } catch { return null; }
    }))).filter(Boolean));
    const batches = (await Promise.all((data || []).filter(item => item.name.endsWith(".json")).map(async item => {
      const result = await systemsStorage().download(`commercial-intake/${item.name}`);
      if (result.error || !result.data) return null;
      try {
        const { id, cutoff, files, receivedAt, status } = JSON.parse(await result.data.text());
        const workerStatus = states.get(id);
        return { id, cutoff, files: files.map(({ source, fileName, fileSize }) => ({ source, fileName, fileSize })), receivedAt,
          status: workerStatus?.state || status, message: workerStatus?.message || null };
      } catch { return null; }
    }))).filter(Boolean);
    const lastProcessed = releases?.[0] || null;
    return {
      batches: batches.sort((a, b) => String(b.cutoff || '').localeCompare(String(a.cutoff || ''))),
      lastProcessedAt: lastProcessed?.published_at || null,
      lastProcessedCutoff: lastProcessed?.sales_cutoff || null,
      lastProcessedVersion: lastProcessed?.version || null,
    };
  }

  async function commercialAssistantChat(event, sessionUser) {
    const access = await currentCommercialAccess(sessionUser);
    if (!["gerencia_general", "gerente_comercial", "jefe_comercial", "jefe_zonal", "coach"].includes(access.role)) {
      throw httpError("El consejo IA no corresponde a tu rol.", 403);
    }
    const key = await resolveCommercialAiKey(supabase,jwtSecret());
    if (!key) throw httpError("El asistente comercial aún no está configurado.", 503);
    const input = bodyOf(event);
    const messages = (Array.isArray(input.messages) ? input.messages : []).slice(-12)
      .filter(row => ["user", "assistant"].includes(row?.role)
        && typeof row.content === "string" && row.content.trim() && row.content.length <= 4000)
      .map(row => ({ role: row.role, content: row.content }));
    if (!messages.length) throw httpError("Escribe una consulta para el asistente.", 400);
    const prompt = commercialAssistantMessages(access, input.context, messages);
    if (!prompt) return { answer: "No hay un hallazgo comprobable en la vista actual para este caso.", model: null };
    const models = [...new Set([
      process.env.GROQ_CHAT_MODEL || "openai/gpt-oss-120b",
      ...(process.env.GROQ_FALLBACK_MODELS || "openai/gpt-oss-20b,qwen/qwen3.8-27b").split(",").map(value => value.trim()).filter(Boolean),
    ])];
    for (const model of models) {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST", signal: AbortSignal.timeout(25000),
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, temperature: 0.15, max_tokens: 900, messages: prompt }),
      });
      if (response.ok) {
        const result = await response.json();
        const answer = result.choices?.[0]?.message?.content?.trim();
        if (answer) return { answer, model };
      } else if (![404, 408, 429].includes(response.status) && response.status < 500) {
        break;
      }
    }
    throw httpError("La IA no está disponible en este momento.", 503);
  }

  async function commercialAssistantTranscribe(event, sessionUser) {
    const access = await currentCommercialAccess(sessionUser);
    if (!["gerente_comercial", "jefe_comercial", "jefe_zonal", "coach"].includes(access.role)) {
      throw httpError("La transcripción IA no corresponde a tu rol.", 403);
    }
    const key = await resolveCommercialAiKey(supabase,jwtSecret());
    if (!key) throw httpError("La transcripción comercial aún no está configurada.", 503);
    const input = bodyOf(event);
    const data = typeof input.audioBase64 === "string" ? Buffer.from(input.audioBase64, "base64") : Buffer.alloc(0);
    if (!data.length || data.length > 3 * 1024 * 1024) throw httpError("El audio debe pesar menos de 3 MiB.", 413);
    const fileName = String(input.fileName || "consulta.webm").replace(/[^a-zA-Z0-9._-]/g, "_");
    const form = new FormData();
    form.append("file", new Blob([data], { type: String(input.mimeType || "audio/webm") }), fileName);
    form.append("model", process.env.GROQ_TRANSCRIBE_MODEL || "whisper-large-v3-turbo");
    form.append("language", "es");
    form.append("response_format", "json");
    const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST", signal: AbortSignal.timeout(25000),
      headers: { Authorization: `Bearer ${key}` }, body: form,
    });
    if (!response.ok) throw httpError("No se pudo transcribir el audio en este momento.", response.status === 429 ? 429 : 502);
    const payload = await response.json();
    return { text: payload.text || "" };
  }

  return { systemUploadStart, systemUploadComplete, systemUploadCancel, systemUploadsList, commercialBatchStart, commercialBatchComplete, commercialBatchCancel, commercialBatchesList, commercialAssistantChat, commercialAssistantTranscribe };
}
