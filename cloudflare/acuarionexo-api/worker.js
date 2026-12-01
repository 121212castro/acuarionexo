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
      if(p==="/" && request.method==="GET") return new Response("<!doctype html><html lang=\"es\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>AcuarioNexo</title><style>body{margin:0;background:#071e2b;color:#eaf7ff;font:16px system-ui}header,main,nav{max-width:900px;margin:auto;padding:20px}header{font-size:28px;font-weight:800}nav{display:flex;gap:12px;flex-wrap:wrap}button,input{font:inherit;padding:12px;border-radius:10px;border:1px solid #47798b}button{background:#12475b;color:white;cursor:pointer}article{background:#103344;padding:20px;border-radius:16px;margin:12px 0}input{display:block;margin:10px 0;max-width:90%}small{color:#a7c8d6}</style><header>AcuarioNexo</header><nav><button id=\"home\">Inicio</button><button id=\"library\">Biblioteca</button><button id=\"account\">Mi cuenta</button></nav><main id=\"main\"></main><script>const m=document.getElementById('main');function home(){m.innerHTML='<h1>Tu mundo acuático</h1><article>Consulta la biblioteca de acuariofilia.</article><article id=\"health\">Comprobando conexión…</article>';fetch('/api/health').then(r=>r.json()).then(d=>{const e=document.getElementById('health');if(e)e.textContent=d.estado==='operativo'?'Servicios conectados':'Servicios no disponibles'}).catch(()=>{const e=document.getElementById('health');if(e)e.textContent='Sin conexión'})}async function library(){m.innerHTML='<h1>Biblioteca</h1><p>Cargando…</p>';try{const r=await fetch('/api/library');if(!r.ok)throw Error();const d=await r.json();m.innerHTML='<h1>Biblioteca</h1>';if(!d.fichas.length)m.append('Todavía no hay fichas publicadas.');for(const f of d.fichas){const a=document.createElement('article');const h=document.createElement('h2');h.textContent=f.title;const s=document.createElement('i');s.textContent=f.scientific_name||'';const p=document.createElement('p');p.textContent=f.summary||'';a.append(h,s,p);m.append(a)}}catch{m.textContent='No se pudo cargar la biblioteca.'}}function account(){m.innerHTML='<h1>Mi cuenta</h1><article><form id=\"login\"><label>Correo electrónico<input name=\"email\" type=\"email\" autocomplete=\"username\" required></label><label>Contraseña<input name=\"password\" type=\"password\" autocomplete=\"current-password\" required></label><button>Entrar</button></form><p id=\"msg\"></p><small>El alta de nuevas cuentas está pendiente de habilitación.</small></article>';document.getElementById('login').onsubmit=async e=>{e.preventDefault();const msg=document.getElementById('msg');try{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});const d=await r.json();if(!r.ok){msg.textContent=d.error;return}const u=await fetch('/api/auth/me',{headers:{Authorization:'Bearer '+d.token}}).then(r=>r.json());m.textContent='Sesión iniciada: '+(u.user?.full_name||u.user?.email||'');const b=document.createElement('button');b.textContent='Cerrar sesión';b.onclick=async()=>{await fetch('/api/auth/logout',{method:'POST',headers:{Authorization:'Bearer '+d.token}});account()};m.append(b)}catch{msg.textContent='Error de conexión'}}}document.getElementById('home').onclick=home;document.getElementById('library').onclick=library;document.getElementById('account').onclick=account;home();</script></html>",{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}});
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
      if (url.pathname === "/api/version") return json({version:"cloudflare-github-003"});
      if (url.pathname === "/api/library") {
        const {results} = await env.DB.prepare("SELECT id,title,scientific_name,entry_type,summary,cover_url FROM library_entries WHERE status = 'published' AND visibility = 'public' ORDER BY title,id LIMIT 50").all();
        return json({fichas:results});
      }
      return json({error:"Ruta no encontrada"},404);
    } catch { return json({error:"Error interno"},500); }
  }
};
