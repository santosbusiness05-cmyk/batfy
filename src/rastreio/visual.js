// Camada visual do painel (todas as telas). Vem por último no <style>: troca as cores e medidas antigas por um sistema só.
export const CSS_VISUAL = `
:root{--bg:#161d31;--s1:#283046;--s2:#343d55;--s3:#3b4253;--bd:#3b4253;--bd2:#404656;--tx:#d0d2d6;--mut:#b4b7bd;--fraco:#8a8f9e;
--pri:#005ae3;--pri2:#0049b8;--pri3:#4d8dff;--ok:#22c55e;--neg:#f2555a;--aviso:#f5a524;--r:14px;--r2:10px;color-scheme:dark}
*{box-sizing:border-box}
body{background:var(--bg);color:var(--tx);font:14px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;margin:0}
h1{font-size:20px;font-weight:700;letter-spacing:-.01em;margin:0}h2{font-size:15px;font-weight:650;margin:0 0 10px}
.mut,.mut small{color:var(--mut)}small{color:var(--mut)}
a{color:#93b4ff}code{background:var(--bg);border:1px solid var(--bd);padding:2px 6px;border-radius:6px;font-size:12.5px;color:#cfe0ff;word-break:break-all}
:focus-visible{outline:2px solid var(--pri);outline-offset:2px}
.uv,td,.k b,dd,.selo{font-variant-numeric:tabular-nums}

/* casca */
.main{padding:18px clamp(16px,1.6vw,48px) 40px;max-width:none}
.hd{display:flex;justify-content:space-between;align-items:center;background:none;border:0;border-bottom:1px solid var(--bd);border-radius:0;padding:4px 2px 14px;margin-bottom:18px}
.hd b{font-size:13px;color:var(--mut);font-weight:600;letter-spacing:.02em}.hd span{color:var(--fraco);font-size:12px}

/* superfícies */
.card,.uc,.painelc,.icard,.k{background:var(--s1);border:1px solid var(--bd);border-radius:var(--r);box-shadow:0 1px 0 #ffffff05 inset}
.card,.painelc{padding:16px 18px;margin-bottom:16px}
.uc{padding:14px 16px}.uc-t{font-size:12.5px;color:var(--mut);font-weight:600;letter-spacing:.01em;display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
.uv{font-size:25px;font-weight:700;letter-spacing:-.02em;line-height:1.15}.uv.pos{color:var(--ok)}.uv.neg{color:var(--neg)}
.uc .nota{display:block;margin-top:3px;font-size:11px;line-height:1.3;color:var(--mut)}
.grade{grid-auto-rows:104px!important}.wg.ukpi,.wg .uc-c{min-height:0}
/* 15/12: cartões de número iguais aos da UTMify (título 14px em cima, número logo abaixo, card verde/vermelho quando o valor tem sinal), número maior */
.wg.ukpi{justify-content:flex-start;padding:20px 21px 12px}.wg.ukpi .uc-c{flex:0 0 auto;overflow:hidden}
.wg.ukpi .uc-t{font-size:14px;font-weight:500;color:#d0d2d6;margin-bottom:10px}
.wg.ukpi .uv{font-size:clamp(26px,2.1vw,40px);font-weight:600;line-height:1.05;color:#e6e8ec;display:flex;align-items:baseline;gap:10px}.wg.ukpi .uv .dif{margin-left:0;font-size:13px}
.wg.ukpi .nota{margin-top:6px}
.wg.ukpi:has(.uv.pos){background:linear-gradient(0deg,#28c76f14,#28c76f14),var(--s1)}.wg.ukpi:has(.uv.pos) .uc-t,.wg.ukpi .uv.pos{color:var(--ok)}
.wg.ukpi:has(.uv.neg){background:linear-gradient(0deg,#ea545514,#ea545514),var(--s1)}.wg.ukpi:has(.uv.neg) .uc-t,.wg.ukpi .uv.neg{color:var(--neg)}
@media(min-width:2300px){.wg.ukpi .uc-t{font-size:16px}.wg.ukpi{padding:24px 26px 14px}}@media(min-width:3000px){.wg.ukpi .uc-t{font-size:19px}.wg.ukpi .uv{font-size:clamp(40px,1.6vw,54px)}}
@media(max-width:700px){.wg.ukpi{padding:14px 14px 10px}.wg.ukpi .uc-t{font-size:12.5px;margin-bottom:8px}.wg.ukpi .uv{font-size:clamp(20px,6vw,26px)}}.uc .aviso{display:block;margin-top:4px;font-size:11.5px;font-style:normal;color:var(--aviso)}
.tg{font-size:10.5px;font-weight:600;color:var(--mut);background:var(--bg);border:1px solid var(--bd);padding:2px 8px;border-radius:999px}
.vazio{color:var(--mut);text-align:center;padding:18px 8px;font-size:13px}

/* topo das telas */
.titulo,.top{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;margin-bottom:16px;flex-wrap:wrap}.titulo p,.top .mut{margin:4px 0 0;font-size:13px}
.ubar{margin-bottom:16px}.ubar-t{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px}.ubar-t b{font-size:17px}
.ubar-t span{display:flex;align-items:center;gap:8px}.ubar-t small{font-size:12px}
.ufs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.uf span{display:block;font-size:11.5px;color:var(--mut);margin-bottom:5px;font-weight:550}

/* controles */
input,select,textarea{background:var(--bg);color:var(--tx);border:1px solid var(--bd);border-radius:var(--r2);padding:9px 12px;font:inherit;min-height:38px;width:100%}
select{-webkit-appearance:none;appearance:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23b4b7bd' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 14px center;background-size:12px;padding-right:38px!important;cursor:pointer}select::-ms-expand{display:none}
select:hover{border-color:var(--bd2)}input:focus,select:focus{border-color:var(--pri);outline:none;box-shadow:0 0 0 3px #3b82f633}
button,.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;background:var(--pri);color:#fff;border:1px solid var(--pri);border-radius:var(--r2);padding:8px 14px;font:600 13px/1.2 inherit;min-height:36px;cursor:pointer;text-decoration:none;white-space:nowrap;transition:background .15s,border-color .15s}
button:hover,.btn:hover{background:var(--pri2);border-color:var(--pri2)}
.b2,.e-abrir{background:var(--s2)!important;border-color:var(--bd2)!important;color:var(--tx)!important}.b2:hover,.e-abrir:hover{background:var(--s3)!important}
.perigo{color:#ffb4b6!important;border-color:#5b2430!important}.perigo:hover{background:#3a1820!important}
.per{display:flex;gap:6px;flex-wrap:wrap}.per a{padding:7px 13px;border:1px solid var(--bd);border-radius:999px;color:var(--mut);text-decoration:none;font-size:13px;font-weight:550;margin:0}
.per a:hover{color:var(--tx);border-color:var(--bd2)}.per a.on{background:var(--pri);border-color:var(--pri);color:#fff}
.form-linha{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.form-linha input{flex:2 1 220px;width:auto}.form-linha select{flex:1 1 140px;width:auto}

/* abas */
.abas{display:flex;gap:4px;border-bottom:1px solid var(--bd);margin:0 0 18px;overflow-x:auto}
.abas a{padding:10px 14px;color:var(--mut);text-decoration:none;font-weight:600;font-size:13.5px;border-bottom:2px solid transparent;margin-bottom:-1px;white-space:nowrap}
.abas a:hover{color:var(--tx)}.abas a.on{color:#fff;border-bottom-color:var(--pri)}

/* selos e alertas */
.selo{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:650;padding:3px 9px;border-radius:999px;border:1px solid;white-space:nowrap}
.selo::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.selo.ok{color:#4ade80;border-color:#1f5137;background:#0f2a1d}.selo.neg{color:#ff8a8e;border-color:#5b2430;background:#2a1117}
.selo.aviso{color:#fbbf4b;border-color:#5a4216;background:#2a2010}.selo.off{color:var(--mut);border-color:var(--bd);background:var(--bg)}
.alerta{border:1px solid;border-radius:var(--r2);padding:12px 14px;margin:0 0 14px;display:flex;flex-direction:column;gap:8px}
.alerta.ok{border-color:#1f5137;background:#0f2a1d}.alerta.neg{border-color:#5b2430;background:#2a1117;color:#ffd2d4}

/* cartões de integração */
.grade-int{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:14px;margin-bottom:18px}
.icard{padding:16px;display:flex;flex-direction:column;gap:10px}.icard header{display:flex;gap:12px;align-items:center}
.icard header div{display:flex;flex-direction:column;gap:4px;align-items:flex-start}.icard header b{font-size:15px}
.sig{width:40px;height:40px;border-radius:11px;display:grid;place-items:center;font:800 13px/1 inherit;font-style:normal;color:#fff;background:var(--c);flex:none}
.icard p{margin:0;color:var(--mut);font-size:13px}.icard dl{margin:0;display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--bd);padding-top:10px}
.icard dl div{display:flex;justify-content:space-between;gap:12px;font-size:13px}.icard dt{color:var(--mut)}.icard dd{margin:0;text-align:right;min-width:0}
.copia{display:inline-flex;align-items:center;gap:8px;max-width:100%}.copia code{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:min(560px,60vw)}.copia .b2{min-height:30px;padding:5px 10px;font-size:12px}
.linha-url{margin:8px 0}details{margin-top:12px}summary{cursor:pointer;color:var(--mut);font-size:13px}

/* tabelas */
.tw{overflow:auto;border-radius:var(--r2)}table{width:100%;border-collapse:collapse;font-size:13px}
th{position:sticky;top:0;background:var(--s1);text-align:left;font-size:11px;font-weight:650;letter-spacing:.04em;text-transform:uppercase;color:var(--mut);padding:9px 10px;border-bottom:1px solid var(--bd)}
td{padding:9px 10px;border-bottom:1px solid #1d2943;vertical-align:top}td small{display:block;font-size:11.5px}tbody tr:hover td,table tr:hover td{background:#ffffff05}
tr.off td{opacity:.5}

/* KPIs da tela Vendas */
.kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;margin-bottom:16px}.k{padding:14px 16px;display:flex;flex-direction:column;gap:4px}
.k span{font-size:12px;color:var(--mut);font-weight:600}.k b{font-size:22px;font-weight:700;letter-spacing:-.01em}

/* erro */
.erro-tela{max-width:620px;margin:60px auto;text-align:center}.erro-tela h1{margin-bottom:8px}.erro-tela code{display:inline-block;margin:10px 0}

@media(max-width:1100px){.ufs{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:700px){
.main{padding:12px 12px 84px}.hd span{display:none}.ufs{grid-template-columns:1fr 1fr;gap:8px}.uv{font-size:21px}.grade-int{grid-template-columns:1fr}
.copia code{max-width:52vw}.icard dl div{flex-direction:column;gap:2px}.icard dd{text-align:left}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
/* monitores grandes: ocupa a largura toda e cresce junto (14/12: "monitor grande e todos os tipos") */
@media(min-width:1700px){.grade{grid-auto-rows:116px!important;gap:16px}.wg .uv{font-size:clamp(22px,1.35vw,28px)}.wg .uc-t,.uc-t{font-size:13px}.fbar-b i{width:200px}}
@media(min-width:2300px){body{font-size:15px}.grade{grid-auto-rows:136px!important;gap:20px}.wg .uv{font-size:clamp(28px,1.3vw,36px)}.wg .uc-t,.uc-t{font-size:14.5px}.hd b{font-size:15px}.fbar-b em,.fbar-b span{font-size:14px}.fbar-b i{width:260px;height:8px}td,th{font-size:14px}}
@media(min-width:3000px){body{font-size:17px}.grade{grid-auto-rows:168px!important;gap:24px}.wg .uv{font-size:clamp(34px,1.25vw,46px)}.wg .uc-t,.uc-t{font-size:17px}.hd b{font-size:17px}.fbar-b em,.fbar-b span{font-size:16px}.fbar-b i{width:340px;height:10px}td,th{font-size:16px}}
`;

export function telaDeErro(titulo, detalhe, base) {
  return `<div class="erro-tela"><h1>${titulo}</h1><p class="mut">Os dados estão guardados; foi só a leitura desta tela que falhou.</p><code>${detalhe}</code>
<p><a class="btn" href="">Tentar de novo</a> <a class="btn b2" href="${base}">Ir para o Resumo</a></p></div>
`;
}
