export async function fetchFacebookInsights(url, secretKey, request = fetch, meta = {}) {
  if (meta.token && /^\d+$/.test(meta.pageId || "")) {
    const endpoint = new URL(`https://graph.facebook.com/v26.0/${meta.pageId}`);
    endpoint.searchParams.set("fields", "id,name,fan_count,followers_count");
    const response = await request(endpoint.toString(), {
      headers: { Authorization: `Bearer ${meta.token}` },
      signal: AbortSignal.timeout(10000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.error) throw Object.assign(new Error(body.error?.code === 190
      ? "El token de Meta no es válido o venció."
      : "No se pudo consultar la página de Facebook. Revisa sus permisos de lectura."), { status: body.error?.code === 190 ? 400 : 502 });
    if (String(body.id) !== meta.pageId) throw new Error("Respuesta de Facebook no válida.");
    return {
      page: { id: String(body.id), name: body.name || "Página de Facebook",
        followers: Number.isSafeInteger(body.followers_count) ? body.followers_count : null,
        likes: Number.isSafeInteger(body.fan_count) ? body.fan_count : null },
      fetchedAt: new Date().toISOString(),
    };
  }
  if (meta.token && !/^\d+$/.test(meta.pageId || "")) throw new Error("Falta configurar la página de Facebook en la conexión de Marketing.");
  if (!url || !secretKey) throw new Error("Falta configurar la conexión con Supabase.");
  const endpoint = `${url.replace(/\/$/, "")}/functions/v1/facebook-insights`;
  const response = await request(endpoint, {
    method: "GET",
    headers: { apikey: secretKey },
    signal: AbortSignal.timeout(12000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "No se pudo consultar Facebook.");
  if (!body.page || typeof body.page.id !== "string") throw new Error("Respuesta de Facebook no válida.");
  return body;
}
