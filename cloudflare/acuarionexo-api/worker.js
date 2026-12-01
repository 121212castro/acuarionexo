const enc = new TextEncoder();
const hex = b => Array.from(new Uint8Array(b), x=>x.toString(16).padStart(2,"0")).join("");
const digest = async s => hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));
async function passwordHash(password,salt) {
  const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:enc.encode(salt),iterations:100000},key,256));
}
const equal=(a,b)=>{if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
async function currentUser(request,env){
 const token=request.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(!token)return null;
 return env.DB.prepare("SELECT u.id,u.email,u.full_name,u.role,u.status FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.status='approved'").bind(await digest(token),new Date().toISOString()).first();
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const json = (data, status = 200) => Response.json(data, {status, headers: {"Access-Control-Allow-Origin":"*", "X-Content-Type-Options":"nosniff","Cache-Control":"no-store"}});
    try {
      const p=url.pathname;
      if(request.method==="POST" && ["/api/auth/register","/api/auth/login","/api/auth/setup"].includes(p)){
        if(!request.headers.get("Content-Type")?.startsWith("application/json"))return json({error:"Formato incorrecto"},415);
        const raw=await request.text();if(raw.length>4096)return json({error:"Solicitud demasiado grande"},413);
        let b;try{b=JSON.parse(raw)}catch{return json({error:"JSON incorrecto"},400)}
        if(!b||typeof b!=="object")return json({error:"Solicitud incorrecta"},400);
        const email=typeof b.email==="string"?b.email.trim().toLowerCase():"";
        const password=b.password;
        if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)||email.length>254||typeof password!=="string"||password.length<12||password.length>128)return json({error:"Credenciales incorrectas"},400);
        if(p==="/api/auth/login"){
          const u=await env.DB.prepare("SELECT id,password_hash,status FROM users WHERE email=?").bind(email).first();
          const [salt,hash]=(u?.password_hash||"dummy:dummy").split(":");
          if(!equal(await passwordHash(password,salt),hash)||u?.status!=="approved")return json({error:"Acceso no autorizado"},401);
          const token=hex(crypto.getRandomValues(new Uint8Array(32)));
          await env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)").bind(crypto.randomUUID(),u.id,await digest(token),new Date(Date.now()+86400000).toISOString()).run();
          return json({token,expires_in:86400});
        }
        // Public registration and initial administrator provisioning remain disabled
        // until abuse protection and an authenticated provisioning flow are configured.
        return json({error:"Alta pendiente de habilitacion"},503);
      }
      if(p==="/api/auth/me"&&request.method==="GET"){
        const u=await currentUser(request,env);return u?json({user:u}):json({error:"Acceso no autorizado"},401);
      }
      if(p==="/api/auth/logout"&&request.method==="POST"){
        const token=request.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
        if(token)await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(token)).run();
        return json({ok:true});
      }
      if (request.method !== "GET") return json({error:"Metodo no permitido"},405);
      if (url.pathname === "/" || url.pathname === "/api/health") {
        await env.DB.prepare("SELECT 1").first();
        await env.MEDIA.list({limit:1});
        return json({app:"AcuarioNexo",estado:"operativo",base_de_datos:"conectada",almacenamiento:"conectado"});
      }
      if (url.pathname === "/api/version") return json({version:"cloudflare-github-002"});
      if (url.pathname === "/api/library") {
        const {results} = await env.DB.prepare("SELECT id,title,scientific_name,entry_type,summary,cover_url FROM library_entries WHERE status = 'published' AND visibility = 'public' ORDER BY title,id LIMIT 50").all();
        return json({fichas:results});
      }
      return json({error:"Ruta no encontrada"},404);
    } catch { return json({error:"Error interno"},500); }
  }
};
