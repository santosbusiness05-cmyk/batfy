// Globo low-poly (opção B) — versão leve. O que é fixo (estrelas, raios, halo, corpo, borda) é desenhado uma vez numa
// camada à parte; por quadro só entram malha, contorno, arcos e marcadores. Sem shadowBlur (caro), 30 quadros/s,
// pausa quando sai da tela ou a aba fica escondida. uso: criarGlobo(canvas, dados, { vendas: [{cc, n}], centro: "BR" })
const RAD = Math.PI / 180;
const AZUL = "60,140,255", TERRA = "120,190,255", COSTA = "124,200,255";

function vetor([lon, lat]) {
  const l = lon * RAD, f = lat * RAD;
  return [Math.cos(f) * Math.sin(l), Math.sin(f), Math.cos(f) * Math.cos(l)];
}

export function criarGlobo(canvas, dados, op = {}) {
  const ctx = canvas.getContext("2d");
  const V = dados.VERT.map(vetor);
  const NV = V.length;
  const P = new Float32Array(NV * 3); // x, y, z projetados (reaproveitado a cada quadro)
  const costa = dados.COSTA.map((l) => l.map(vetor));
  // lados únicos da malha (cada lado de triângulo aparece em 2 triângulos: desenhar uma vez só)
  const vistos = new Set(), lados = [];
  for (const [a, b, c] of dados.TRI) for (const [u, w] of [[a, b], [b, c], [c, a]]) {
    const k = u < w ? u * 65536 + w : w * 65536 + u;
    if (!vistos.has(k)) { vistos.add(k); lados.push(u * 3, w * 3); }
  }
  const L = new Uint32Array(lados);
  const centro = dados.CENTROS[op.centro || "BR"] || [-52, -14];
  const origem = vetor(centro);
  const todas = (op.vendas || []).filter((v) => dados.CENTROS[v.cc]).sort((a, b) => b.n - a.n);
  const vendas = todas.map((v, i) => ({ ...v, p: vetor(dados.CENTROS[v.cc]), rotulo: i < 6 }));
  const maxV = Math.max(1, ...vendas.map((v) => v.n));
  // arcos (só para os 10 maiores fora do Brasil), pontos já calculados
  const arcos = vendas.filter((v) => v.cc !== (op.centro || "BR")).slice(0, 10).map((v) => {
    const d = Math.acos(Math.max(-1, Math.min(1, origem[0] * v.p[0] + origem[1] * v.p[1] + origem[2] * v.p[2])));
    const s = Math.sin(d) || 1;
    return Array.from({ length: 25 }, (_, k) => {
      const f = k / 24, A = Math.sin((1 - f) * d) / s, B = Math.sin(f * d) / s, alt = 1 + 0.22 * Math.sin(Math.PI * f) * d;
      return [(A * origem[0] + B * v.p[0]) * alt, (A * origem[1] + B * v.p[1]) * alt, (A * origem[2] + B * v.p[2]) * alt];
    });
  });
  let rotLon = -centro[0] - 25, inclinacao = 18, arrastando = null, parado = 0;
  let W = 0, H = 0, R = 0, cx = 0, cy = 0, dpr = 1, fundo = null, visivel = true, ultimo = 0;

  canvas.addEventListener("pointerdown", (e) => { arrastando = [e.clientX, e.clientY, rotLon, inclinacao]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!arrastando) return;
    rotLon = arrastando[2] + (e.clientX - arrastando[0]) * 0.4;
    inclinacao = Math.max(-60, Math.min(60, arrastando[3] + (e.clientY - arrastando[1]) * 0.3));
  });
  canvas.addEventListener("pointerup", () => { arrastando = null; parado = performance.now(); });
  if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => { visivel = e.isIntersecting; }).observe(canvas);

  function camadaFixa() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    R = Math.min(W, H) * 0.4; cx = W / 2; cy = H / 2;
    fundo = document.createElement("canvas");
    fundo.width = canvas.width; fundo.height = canvas.height;
    const g = fundo.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let i = 0; i < 70; i++) {
      const a = Math.abs(Math.sin(i * 91.7)), b = Math.abs(Math.sin(i * 47.3)), c = Math.abs(Math.sin(i * 13.1));
      g.fillStyle = `rgba(180,210,255,${0.15 + 0.45 * c})`; g.fillRect(a * W, b * H, c > 0.85 ? 2 : 1, c > 0.85 ? 2 : 1);
    }
    for (let i = 0; i < 40; i++) { // raios de luz atrás
      const ang = (i / 40) * Math.PI * 2, len = R * (1.35 + 0.35 * Math.abs(Math.sin(i * 7.7)));
      const lg = g.createLinearGradient(cx, cy, cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
      lg.addColorStop(0.6, `rgba(${AZUL},0.2)`); lg.addColorStop(1, `rgba(${AZUL},0)`);
      g.strokeStyle = lg; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len); g.stroke();
    }
    const halo = g.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.28);
    halo.addColorStop(0, `rgba(${AZUL},0.55)`); halo.addColorStop(0.25, `rgba(${AZUL},0.18)`); halo.addColorStop(1, `rgba(${AZUL},0)`);
    g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, R * 1.28, 0, Math.PI * 2); g.fill();
    const corpo = g.createRadialGradient(cx + R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
    corpo.addColorStop(0, "#123d8c"); corpo.addColorStop(0.55, "#071d4a"); corpo.addColorStop(1, "#030b20");
    g.fillStyle = corpo; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    const aro = g.createRadialGradient(cx, cy, R * 0.82, cx, cy, R);
    aro.addColorStop(0, `rgba(${AZUL},0)`); aro.addColorStop(1, `rgba(${AZUL},0.5)`);
    g.fillStyle = aro; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = `rgba(${AZUL},0.9)`; g.lineWidth = 1.2; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
  }

  function desenhar(t) {
    if (!canvas.isConnected) return; // cartão trocado: para de desenhar
    requestAnimationFrame(desenhar);
    if (!visivel || document.hidden || t - ultimo < 33) return; // ~30 quadros/s
    const passo = Math.min(100, t - ultimo); ultimo = t;
    if (!fundo || canvas.clientWidth !== W || canvas.clientHeight !== H) camadaFixa();
    if (!arrastando && t - parado > 1500) rotLon += 0.003 * passo;
    const a = rotLon * RAD, b = inclinacao * RAD, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    const proj = (x, y, z, o, i) => {
      const x1 = x * ca + z * sa, z1 = -x * sa + z * ca;
      o[i] = cx + x1 * R; o[i + 1] = cy - (y * cb - z1 * sb) * R; o[i + 2] = y * sb + z1 * cb;
    };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(fundo, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    for (let i = 0; i < NV; i++) proj(V[i][0], V[i][1], V[i][2], P, i * 3);
    // malha: lados únicos, um path só
    ctx.beginPath();
    for (let k = 0; k < L.length; k += 2) {
      const A = L[k], B = L[k + 1];
      if (P[A + 2] <= 0.02 || P[B + 2] <= 0.02) continue;
      ctx.moveTo(P[A], P[A + 1]); ctx.lineTo(P[B], P[B + 1]);
    }
    ctx.strokeStyle = `rgba(${TERRA},0.34)`; ctx.lineWidth = 0.6; ctx.stroke();
    // vértices que piscam (poucos)
    ctx.fillStyle = "rgba(225,242,255,0.9)";
    for (let i = 0; i < NV; i += 11) {
      if (P[i * 3 + 2] <= 0.1 || Math.sin(t / 650 + i) < 0.55) continue;
      ctx.fillRect(P[i * 3] - 1.2, P[i * 3 + 1] - 1.2, 2.4, 2.4);
    }
    // contorno com brilho falso (traço largo e fraco + traço fino forte), sem shadowBlur
    const q = [0, 0, 0];
    ctx.beginPath();
    for (const l of costa) {
      let on = false;
      for (const v of l) { proj(v[0], v[1], v[2], q, 0); if (q[2] > 0) { on ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); on = true; } else on = false; }
    }
    ctx.strokeStyle = `rgba(${COSTA},0.18)`; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = `rgba(${COSTA},0.95)`; ctx.lineWidth = 1.1; ctx.stroke();
    // arcos de venda
    const corte = (t / 1800) % 1.3;
    ctx.beginPath();
    for (const arco of arcos) {
      let on = false;
      for (let k = 0; k < arco.length && k / 24 <= corte; k++) { const v = arco[k]; proj(v[0], v[1], v[2], q, 0); if (q[2] > -0.1) { on ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); on = true; } else on = false; }
    }
    ctx.strokeStyle = "rgba(255,215,130,0.85)"; ctx.lineWidth = 1.4; ctx.stroke();
    // marcadores
    ctx.font = "600 12px Inter,system-ui,sans-serif";
    for (const v of vendas) {
      proj(v.p[0], v.p[1], v.p[2], q, 0);
      if (q[2] <= 0) continue;
      const base = 2.5 + 5 * Math.sqrt(v.n / maxV), pulso = (t / 1400 + v.n * 0.37) % 1;
      ctx.strokeStyle = `rgba(255,215,120,${(1 - pulso) * q[2]})`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(q[0], q[1], base + pulso * 16, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "rgba(255,200,90,0.35)"; ctx.beginPath(); ctx.arc(q[0], q[1], base * 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffe29a"; ctx.beginPath(); ctx.arc(q[0], q[1], base * 0.6, 0, Math.PI * 2); ctx.fill();
      if (v.rotulo) { ctx.fillStyle = `rgba(255,255,255,${q[2]})`; ctx.fillText(`${v.cc} · ${v.n}`, q[0] + base + 6, q[1] + 4); }
    }
  }
  requestAnimationFrame(desenhar);
}
