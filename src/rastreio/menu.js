// Menu do Batfy: logo + 3 jeitos de menu (?tema=).
//   ?tema=icones (padrão) — barra fina; ao passar o mouse abre inteira com os nomes (igual UTMify)
//   ?tema=aberto          — barra larga com a logo e o nome ao lado do ícone
//   ?tema=topo            — menu horizontal no topo, sem barra lateral
// O tema escolhido fica guardado no navegador (localStorage), então os links seguem nele.

export const NOME = "Batfy";

// morcego arredondado com a linha de vendas subindo — opção A
const BAT = "M5 26C8 17 16 12 22 13L24 5L29 12C31 11.5 33 11.5 35 12L40 5L42 13C48 12 56 17 59 26C55 24.5 51 26 49 30C46 28.5 42 30 41 34C38 34 35 37 32 42C29 37 26 34 23 34C22 30 18 28.5 15 30C13 26 9 24.5 5 26Z";
export const LOGO_SVG = `<svg viewBox="2 2 60 44" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round"><path fill="#fff" stroke="#fff" stroke-width="2" d="${BAT}"/><path fill="none" stroke="#4f6ef7" stroke-width="4" d="M22 27L28 21.5L33 24.5L42 17"/><circle cx="42.5" cy="16.6" r="2.4" fill="#4f6ef7"/></svg>`;
export const FAVICON = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><defs><linearGradient id="g" x1="0" y1="0" x2="48" y2="48"><stop stop-color="#38bdf8"/><stop offset="1" stop-color="#6366f1"/></linearGradient></defs><rect width="48" height="48" rx="12" fill="url(#g)"/><g transform="translate(4 6) scale(.68)">${LOGO_SVG.replace(/<\/?svg[^>]*>/g, "").replace(/#4f6ef7/g, "#4f6ef7")}</g></svg>`)}`;

// ícones de traço (24×24), todos no mesmo peso
export const ICONES = {
  resumo: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/>',
  campanhas: '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
  criativos: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  utms: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  relatorios: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8M16 13H8M16 17H8"/>',
  pedidos: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  eventos: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  entradas: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/>',
};
export const MENU = [["resumo", "Resumo", ""], ["campanhas", "Meta", "/campanhas"], ["criativos", "Criativos", "/criativos"], ["utms", "UTMs", "/utms"], ["entradas", "Integrações", "/entradas"], ["relatorios", "Relatórios", "/relatorios"], ["pedidos", "Pedidos", "/pedidos"], ["eventos", "Eventos", "/eventos"]];

// roda antes de pintar a tela: aplica o tema da URL ou o último escolhido
export const SCRIPT_TEMA = `<script>(()=>{try{const q=new URLSearchParams(location.search).get("tema");const ok=["icones","aberto","topo"];let t=ok.includes(q)?q:localStorage.getItem("batfyTema");if(ok.includes(q))localStorage.setItem("batfyTema",q);if(!ok.includes(t))t="icones";document.documentElement.dataset.tema=t;if(localStorage.getItem("batfyCor")==="claro")document.documentElement.dataset.cor="claro";if(localStorage.getItem("batfyOculto"))document.documentElement.setAttribute("data-oculto","")}catch(e){document.documentElement.dataset.tema="icones"}})()</script>`;

export function casca(base, ativo, conteudo) {
  const itens = MENU.map(([k, rot, cam]) => `<a class="${k === ativo ? "on" : ""}" href="${base}${cam}" aria-label="${rot}"${k === ativo ? ' aria-current="page"' : ""}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONES[k]}</svg><span>${rot}</span></a>`).join("");
  return `<nav class="side" aria-label="Menu"><a class="logo" href="${base}" aria-label="${NOME}"><i>${LOGO_SVG}</i><b>Bat<em>fy</em></b></a><div class="itens">${itens}</div></nav>
<main class="main"><header class="hd"><b>Painel principal</b><span class="hd-bt"><button type="button" class="bt-vis bt-olho" data-bt="oculto" aria-pressed="false" aria-label="Esconder valores" title="Esconder valores"><svg viewBox='0 0 24 24' aria-hidden='true'><path d='M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z'/><circle cx='12' cy='12' r='3'/></svg></button><button type="button" class="bt-vis" data-bt="cor" aria-pressed="false" title="Tema claro ou escuro">Tema claro</button></span><!--barra--></header>${conteudo}</main>${SCRIPT_VISTA}`;
}

// Esconder valores e tema claro (como na UTMify). Fica no navegador (localStorage); o tema é aplicado antes de pintar (SCRIPT_TEMA).
// Valores em R$ ganham <span class="vlr"> e ficam borrados com data-oculto; também vale para o que chega depois (vendas ao vivo).
const SCRIPT_VISTA = `<script>(()=>{const h=document.documentElement,R=/R\\$\\s?-?[\\d.]+(,\\d{2})?/;
function marca(raiz){const w=document.createTreeWalker(raiz,NodeFilter.SHOW_TEXT),l=[];let n;while(n=w.nextNode())if(R.test(n.nodeValue)&&!(n.parentNode.closest&&n.parentNode.closest(".vlr,script,style,textarea,option")))l.push(n);
for(const t of l){const f=document.createDocumentFragment();let s=t.nodeValue,m;while(m=R.exec(s)){if(m.index)f.append(s.slice(0,m.index));const e=document.createElement("span");e.className="vlr";e.textContent=m[0];f.append(e);s=s.slice(m.index+m[0].length)}if(s)f.append(s);t.replaceWith(f)}}
function pinta(){for(const b of document.querySelectorAll(".bt-vis")){const k=b.dataset.bt,on=k==="cor"?h.dataset.cor==="claro":h.hasAttribute("data-oculto");b.setAttribute("aria-pressed",on);if(k==="cor")b.textContent=on?"Tema escuro":"Tema claro";else{b.innerHTML=on?"<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z'/><circle cx='12' cy='12' r='3'/><path d='M3 3l18 18'/></svg>":"<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z'/><circle cx='12' cy='12' r='3'/></svg>";b.title=on?"Mostrar valores":"Esconder valores";b.setAttribute("aria-label",b.title)}}}
document.addEventListener("click",e=>{const b=e.target.closest&&e.target.closest(".bt-vis");if(!b)return;try{if(b.dataset.bt==="cor"){const c=h.dataset.cor==="claro"?"escuro":"claro";h.dataset.cor=c;localStorage.setItem("batfyCor",c)}else{const o=!h.hasAttribute("data-oculto");h.toggleAttribute("data-oculto",o);localStorage.setItem("batfyOculto",o?"1":"")}}catch(x){}pinta()});
marca(document.body);pinta();new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes)if(n.nodeType===1)marca(n)}).observe(document.body,{childList:true,subtree:true})})()</script>`;

export const CSS_MENU = `
.bt-olho{display:grid;place-items:center;padding:5px 8px}.bt-olho svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.hd-bt{display:flex;gap:8px;margin-left:auto;margin-right:12px}.bt-vis{background:var(--s2);color:var(--tx);border:1px solid var(--bd);border-radius:8px;padding:5px 10px;font:inherit;font-size:12.5px;cursor:pointer}
.bt-vis[aria-pressed=true]{border-color:var(--pri);color:var(--pri3)}.hd .bt-vis:hover{background:var(--s3);color:var(--tx)}
[data-oculto] :has(> .vlr),[data-oculto] .uc:has(.vlr),[data-oculto] .uc-c:has(.vlr){overflow:visible!important;text-overflow:clip!important}[data-oculto] .vlr{filter:blur(5px);user-select:none;padding:0 2px}
[data-cor=claro]{--bg:#f3f5fa;--s1:#ffffff;--s2:#eef1f6;--s3:#e4e8f0;--bd:#dce1ea;--bd2:#cdd4e0;--tx:#1d2333;--mut:#5a6275;--fraco:#8b91a1;--pri3:#0b5bd3;color-scheme:light}
[data-cor=claro] .wg.ukpi .uc-t,[data-cor=claro] .wg.ukpi .uv,[data-cor=claro] body{color:var(--tx)}[data-cor=claro] .wg.ukpi .uv.pos,[data-cor=claro] .wg.ukpi:has(.uv.pos) .uc-t{color:var(--ok)}[data-cor=claro] .wg.ukpi .uv.neg,[data-cor=claro] .wg.ukpi:has(.uv.neg) .uc-t{color:var(--neg)}[data-cor=claro] .abas a.on{color:var(--pri3)}
[data-cor=claro] input,[data-cor=claro] select,[data-cor=claro] textarea{background:var(--s1);color:var(--tx);border-color:var(--bd)}
[data-cor=claro] .fbar-b span{color:var(--pri3)}[data-cor=claro] .psem,[data-cor=claro] .tg,[data-cor=claro] .pb,[data-cor=claro] .fu-band,[data-cor=claro] .ufunil .fu-band,[data-cor=claro] code{background:var(--s2)}[data-cor=claro] .fu-band:after{box-shadow:none}[data-cor=claro] .tg,[data-cor=claro] code{color:var(--tx);border-color:var(--bd)}[data-cor=claro] .fc,[data-cor=claro] .fd,[data-cor=claro] .ufunil .fc,[data-cor=claro] .ufunil .fd{border-color:var(--bd)}[data-cor=claro] .fd,[data-cor=claro] .psem small{color:var(--mut)}[data-cor=claro] .aov-s{color:#11804a}[data-cor=claro] .aguardando .aov-s{color:#a85a05}
[data-cor=claro] .fc b{color:var(--tx)}[data-cor=claro] .pior{background:#fde8e8;color:#c62828}[data-cor=claro] .psem em{color:var(--pri3)}[data-cor=claro] a:not([class]){color:var(--pri3)}[data-cor=claro] .pos,[data-cor=claro] .mtrack.verde,[data-cor=claro] .msin.verde,[data-cor=claro] .evp.ok,[data-cor=claro] .aov-b.on,[data-cor=claro] .selo.ok{color:#11804a}[data-cor=claro] .neg,[data-cor=claro] .k-t b.neg,[data-cor=claro] .tela-t .neg{color:#d32f2f}[data-cor=claro] .selo.ok{background:#e6f6ec;border-color:#b6e3c6}[data-cor=claro] .selo.neg{background:#fde8e8;border-color:#f3b8b8;color:#d32f2f}
[data-cor=claro] .side{background:#ffffff}[data-cor=claro] .side .itens a{color:#5a6275}[data-cor=claro] .side .logo b{color:#1d2333}
/* ---- menu Batfy (sobrepõe as regras antigas de .side) ---- */
.side{position:fixed;inset:0 auto 0 0;width:68px;background:#0a1120;border-right:1px solid var(--bd);display:flex;flex-direction:column;align-items:stretch;padding:14px 12px;gap:0;z-index:30;overflow:hidden;transition:width .2s ease,box-shadow .2s ease}
.side .logo{display:flex;align-items:center;gap:12px;text-decoration:none;margin:0 0 18px;width:auto;height:auto;background:none;box-shadow:none;padding:0 2px}
.side .logo i{width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,#38bdf8,#6366f1);display:grid;place-items:center;box-shadow:0 8px 22px #4f6ef744;flex:none}
.side .logo i svg{width:28px;height:auto;fill:initial;stroke:initial}
.side .logo b{display:block;opacity:0;white-space:nowrap;transition:opacity .15s;font-size:22px;font-weight:800;letter-spacing:-.03em;color:#f1f5ff}.side .logo b em{font-style:normal;background:linear-gradient(90deg,#38bdf8,#818cf8);-webkit-background-clip:text;background-clip:text;color:transparent}
.side .itens{display:flex;flex-direction:column;align-items:stretch;gap:6px;width:100%}
.side .itens a{position:relative;width:auto;height:44px;padding:0 11.5px;border-radius:12px;display:flex;align-items:center;gap:14px;color:#7d8aa5;text-decoration:none;transition:background .15s,color .15s}
.side .itens a svg{width:21px;height:21px;flex:none;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.side .itens a:hover{background:#16213a;color:#e8edf7}
/* estilo E (escolhido 14/12): traço grosso; ativo com fundo azul suave e barrinha à esquerda */
.side .itens a.on{background:#2563eb22;color:#fff;box-shadow:none}
.side .itens a.on:before{content:"";position:absolute;left:-12px;top:9px;bottom:9px;width:4px;border-radius:0 4px 4px 0;background:#3b82f6}
.side .itens a.on svg{stroke:#60a5fa}
.side .itens a span{display:block;position:static;background:none;border:0;box-shadow:none;padding:0;border-radius:0;color:inherit;white-space:nowrap;font-size:13.5px;font-weight:600;opacity:0;transition:opacity .12s}
/* igual à UTMify: passou o mouse (ou navegou com Tab) a barra abre por cima do painel com os nomes */
[data-tema=icones] .side:hover,[data-tema=icones] .side:focus-within{width:232px;box-shadow:18px 0 40px #0009}
[data-tema=icones] .side:hover span,[data-tema=icones] .side:focus-within span,[data-tema=icones] .side:hover .logo b,[data-tema=icones] .side:focus-within .logo b{opacity:1;transition-delay:.06s}
.main{margin-left:68px}

/* tema "aberto": barra larga com nome */
[data-tema=aberto] .side{width:224px;align-items:stretch;padding:18px 14px;overflow:visible}
[data-tema=aberto] .side .logo{margin:0 6px 22px}[data-tema=aberto] .side .logo b{opacity:1}
[data-tema=aberto] .side .itens{align-items:stretch;gap:4px}
[data-tema=aberto] .side .itens a{width:auto;height:42px;display:flex;align-items:center;gap:12px;padding:0 12px}
[data-tema=aberto] .side .itens a span{position:static;opacity:1;transform:none;background:none;border:0;box-shadow:none;padding:0;font-size:13.5px;color:inherit;font-weight:600}
[data-tema=aberto] .main{margin-left:224px}

/* tema "topo": menu horizontal */
[data-tema=topo] .side{position:sticky;top:0;inset:auto;width:auto;height:60px;flex-direction:row;align-items:center;padding:0 clamp(14px,1.6vw,40px);border-right:0;border-bottom:1px solid var(--bd);gap:22px;background:#0a1120ee;backdrop-filter:blur(10px)}
[data-tema=topo] .side .logo{margin:0}[data-tema=topo] .side .logo i{width:34px;height:34px;border-radius:10px}[data-tema=topo] .side .logo i svg{width:24px}[data-tema=topo] .side .logo b{opacity:1;font-size:20px}
[data-tema=topo] .side .itens{flex-direction:row;gap:4px;overflow-x:auto;width:auto;flex:1}
[data-tema=topo] .side .itens a{width:auto;height:38px;display:flex;align-items:center;gap:8px;padding:0 12px;border-radius:10px;flex:none}
[data-tema=topo] .side .itens a svg{width:18px;height:18px}
[data-tema=topo] .side .itens a span{position:static;opacity:1;transform:none;background:none;border:0;box-shadow:none;padding:0;font-size:13px;color:inherit}
[data-tema=topo] .main{margin-left:0}

@media(min-width:2300px){.side .itens a{height:52px;padding:0 14px}.side .itens a svg{width:24px;height:24px}.side{width:80px;padding:14px 14px}.main{margin-left:80px}[data-tema=icones] .side:hover,[data-tema=icones] .side:focus-within{width:270px}.side .itens a span{font-size:15px}
[data-tema=aberto] .side{width:260px}[data-tema=aberto] .main{margin-left:260px}[data-tema=aberto] .side .itens a{height:48px}[data-tema=aberto] .side .itens a span{font-size:15px}[data-tema=topo] .main{margin-left:0}}

/* celular: sempre barra de ícones embaixo */
@media(max-width:700px){
.side,[data-tema] .side{position:fixed;inset:auto 0 0 0;top:auto;width:auto;height:62px;flex-direction:row;padding:0 6px;border-right:0;border-top:1px solid var(--bd);border-bottom:0;gap:0}
.side .logo{display:none}[data-tema] .side:hover,[data-tema] .side:focus-within{width:auto;box-shadow:none}.side .itens,[data-tema] .side .itens{flex-direction:row;justify-content:space-around;align-items:center;width:100%;gap:0;overflow:visible}
.side .itens a,[data-tema] .side .itens a{width:40px;height:40px;padding:0;display:grid;place-items:center;flex:none}
.side .itens a span,[data-tema] .side .itens a span{display:none}
.main,[data-tema] .main{margin-left:0}}
`;
