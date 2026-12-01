export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const json = (data, status = 200) => Response.json(data, {status, headers: {"Access-Control-Allow-Origin":"*", "X-Content-Type-Options":"nosniff"}});
    try {
      if (request.method !== "GET") return json({error:"Metodo no permitido"},405);
      if (url.pathname === "/" || url.pathname === "/api/health") {
        await env.DB.prepare("SELECT 1").first();
        await env.MEDIA.list({limit:1});
        return json({app:"AcuarioNexo",estado:"operativo",base_de_datos:"conectada",almacenamiento:"conectado"});
      }
      if (url.pathname === "/api/version") return json({version:"cloudflare-github-001"});
      if (url.pathname === "/api/library") {
        const {results} = await env.DB.prepare("SELECT id,title,scientific_name,entry_type,summary,cover_url FROM library_entries WHERE status = 'published' AND visibility = 'public' ORDER BY title,id LIMIT 50").all();
        return json({fichas:results});
      }
      return json({error:"Ruta no encontrada"},404);
    } catch { return json({error:"Error interno"},500); }
  }
};
