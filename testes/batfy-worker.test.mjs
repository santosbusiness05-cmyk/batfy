// Entrada do Batfy: rotas certas e nenhum dado de cliente fixo no código.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import worker from "../src/worker.js";

const env = { PAINEL_TOKEN: "t".repeat(32), CAKTO_WEBHOOK_SECRET: "s", VISITAS: { async get() { return null; }, async put() {}, async list() { return { keys: [], list_complete: true }; } } };
const ctx = { waitUntil() {} };
const chamar = (caminho, init) => worker.fetch(new Request(`https://batfy.test${caminho}`, init), env, ctx);

test("rotas: painel sem token certo, raiz e Cakto sem assinatura", async () => {
  assert.equal((await chamar("/painel/errado/")).status, 404);
  assert.equal((await chamar("/")).status, 404);
  assert.equal((await chamar("/cakto", { method: "POST", body: "{}" })).status, 404); // Cakto agora é webhook em Integrações
  assert.equal((await chamar("/api-credentials/orders", { method: "GET" })).status, 405);
});

test("o código não tem pixel, conta de anúncio, checkout nem endereço de ninguém fixo (vem tudo da configuração)", async () => {
  const arquivos = ["src/worker.js", "src/util.js", "src/funil.js", ...(await readdir("src/rastreio")).map((f) => `src/rastreio/${f}`)];
  for (const f of arquivos) {
    const t = await readFile(f, "utf8");
    assert.doesNotMatch(t, /\b\d{15,16}\b/, `${f} tem um id de pixel/conta fixo`);
    assert.doesNotMatch(t, /act_\d{6,}/, `${f} tem conta de anúncio fixa`);
    assert.doesNotMatch(t, /pay\.cakto\.com\.br\/[A-Za-z0-9]{5,}/, `${f} tem link de checkout fixo`);
    assert.doesNotMatch(t, /[a-z0-9-]+\.workers\.dev|\.com\.br\/(?!.*cakto)/i, `${f} tem endereço fixo`);
  }
});

test("topo do painel: botões Esconder valores e Tema claro; tema e valores escondidos voltam antes de pintar", async () => {
  const { casca, SCRIPT_TEMA, CSS_MENU } = await import("../src/rastreio/menu.js");
  const h = casca("/b", "resumo", "<p>R$ 10,00</p>");
  assert.match(h, /data-bt="oculto"/); assert.match(h, /data-bt="cor"/);
  assert.match(SCRIPT_TEMA, /batfyCor/); assert.match(SCRIPT_TEMA, /batfyOculto/);
  assert.match(CSS_MENU, /\[data-oculto\] \.vlr/); assert.match(CSS_MENU, /\[data-cor=claro\]/);
});
