// Testes do backend (api/relatorio.js) com fetch mockado — nenhuma chamada
// real ao Notion. Rodar: npm test  (node --test test/)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createHandler, validateReport, buildNotionPage, chunkText, notionTarget,
} from "../api/relatorio.js";

function relatorioValido(extra = {}) {
  const ficha = (variacao, destino, base) => ({
    variacao,
    consultas: [
      { objeto: "livro_de_registro", decorrido_ms: base + 1000 },
      { objeto: "quadro_de_secoes", decorrido_ms: base + 2000 },
    ],
    destino,
    tempos: {
      recebida_ms: base,
      destino_ms: base + 3000,
      hesitacao_registro_ms: 3000,
      carimbo_ms: base + 4000,
      arquivada_ms: base + 5000,
      total_ms: 5000,
    },
    pausas_longas: 0,
    hora_carimbo: "09:41",
  });
  return {
    schema_version: 2,
    session_id: "123e4567-e89b-42d3-a456-426614174000",
    experimento: "A",
    consentimento: {
      participar: true, enviar: true,
      registrado_em: "2026-12-16T23:00:00.000Z",
    },
    turno: {
      inicio: "2026-12-16T23:00:00.000Z",
      fim_previsto: "2026-12-16T23:15:00.000Z",
      duracao_min: 15, excedido: false,
    },
    fichas: [ficha("A1", "secao_de_internos", 0), ficha("A2", "secao_de_fauna", 10000), ficha("A3", "secao_de_manejo", 20000)],
    eventos: [
      { t: "2026-12-16T23:00:00.000Z", decorrido_ms: 0, tipo: "sessao_iniciada", ficha: null, detalhe: {} },
      { t: "2026-12-16T23:00:05.000Z", decorrido_ms: 5000, tipo: "ficha_arquivada", ficha: "A1", detalhe: { destino: "secao_de_internos", tempo_na_ficha_ms: 5000 } },
    ],
    resultado: { fichas_arquivadas: 3, concluido: true },
    ...extra,
  };
}

function mockRes() {
  return {
    statusCode: null, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; return this; },
    end() { return this; },
  };
}

function mockFetch({ existentes = [] } = {}) {
  const chamadas = [];
  const fetchImpl = async (url, opts) => {
    chamadas.push({ url, opts, corpo: JSON.parse(opts.body) });
    if (url.endsWith("/query")) {
      return { ok: true, status: 200, json: async () => ({ results: existentes }) };
    }
    return { ok: true, status: 200, json: async () => ({ id: "pagina-criada" }) };
  };
  return { fetchImpl, chamadas };
}

const ENV_DS = {
  NOTION_TOKEN: "token-de-teste",
  NOTION_DATA_SOURCE_ID: "ds-de-teste",
  ALLOWED_ORIGIN: "https://frotas.github.io",
};
const ENV_DB = {
  NOTION_TOKEN: "token-de-teste",
  NOTION_DATABASE_ID: "db-de-teste",
};

function reqPost(corpo, headers = { origin: "https://frotas.github.io" }) {
  return { method: "POST", headers, body: corpo };
}

test("payload válido cria página via data source (preferencial)", async () => {
  const { fetchImpl, chamadas } = mockFetch();
  const handler = createHandler({ fetchImpl, env: ENV_DS });
  const res = mockRes();
  await handler(reqPost(relatorioValido()), res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, duplicate: false });
  assert.equal(chamadas.length, 2);
  // Idempotência: query no endpoint de data source, versão 2025-09-03
  assert.equal(chamadas[0].url, "https://api.notion.com/v1/data_sources/ds-de-teste/query");
  assert.equal(chamadas[0].opts.headers["Notion-Version"], "2025-09-03");
  assert.deepEqual(chamadas[0].corpo.filter, {
    property: "Session ID",
    rich_text: { equals: "123e4567-e89b-42d3-a456-426614174000" },
  });
  // Criação com parent data_source_id e propriedades esperadas
  assert.equal(chamadas[1].url, "https://api.notion.com/v1/pages");
  assert.deepEqual(chamadas[1].corpo.parent, { type: "data_source_id", data_source_id: "ds-de-teste" });
  const props = chamadas[1].corpo.properties;
  assert.equal(props["Nome"].title[0].text.content, "Experimento A · 123e4567");
  assert.equal(props["Session ID"].rich_text[0].text.content, "123e4567-e89b-42d3-a456-426614174000");
  assert.equal(props["Status"].select.name, "Recebido");
  assert.equal(props["Concluído"].checkbox, true);
  assert.equal(props["Fichas arquivadas"].number, 3);
  assert.equal(props["Turno excedido"].checkbox, false);
  assert.equal(props["Códigos"].rich_text[0].text.content, "A1:secao_de_internos A2:secao_de_fauna A3:secao_de_manejo");
  assert.ok(props["Recebido em"].date.start);
  // Corpo: code blocks com JSON completo, cada um ≤2000 chars
  const blocos = chamadas[1].corpo.children;
  assert.ok(blocos.length >= 1);
  for (const b of blocos) {
    assert.equal(b.type, "code");
    assert.ok(b.code.rich_text[0].text.content.length <= 2000);
  }
  const jsonReconstruido = blocos.map((b) => b.code.rich_text[0].text.content).join("");
  assert.equal(JSON.parse(jsonReconstruido).session_id, "123e4567-e89b-42d3-a456-426614174000");
});

test("fallback NOTION_DATABASE_ID usa API antiga e parent database_id", async () => {
  const { fetchImpl, chamadas } = mockFetch();
  const handler = createHandler({ fetchImpl, env: ENV_DB });
  const res = mockRes();
  await handler(reqPost(relatorioValido({ teste: true }), {}), res);

  assert.equal(res.statusCode, 200);
  assert.equal(chamadas[0].url, "https://api.notion.com/v1/databases/db-de-teste/query");
  assert.equal(chamadas[0].opts.headers["Notion-Version"], "2022-06-28");
  assert.deepEqual(chamadas[1].corpo.parent, { database_id: "db-de-teste" });
  assert.equal(chamadas[1].corpo.properties["Status"].select.name, "Teste");
});

test("data source vence quando ambos os IDs estão definidos", () => {
  const alvo = notionTarget({ NOTION_DATA_SOURCE_ID: "ds", NOTION_DATABASE_ID: "db" });
  assert.equal(alvo.kind, "data_source");
  assert.equal(notionTarget({}), null);
});

test("duplicado não cria página nova", async () => {
  const { fetchImpl, chamadas } = mockFetch({ existentes: [{ id: "ja-existe" }] });
  const handler = createHandler({ fetchImpl, env: ENV_DS });
  const res = mockRes();
  await handler(reqPost(relatorioValido()), res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, duplicate: true });
  assert.equal(chamadas.length, 1); // só a query; nenhum create
});

test("payload inválido retorna 400 sem chamar o Notion", async () => {
  const { fetchImpl, chamadas } = mockFetch();
  const handler = createHandler({ fetchImpl, env: ENV_DS });
  const res = mockRes();
  await handler(reqPost({ schema_version: 1 }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.ok, false);
  assert.equal(chamadas.length, 0);
});

test("campo pessoal extra é rejeitado (topo e aninhado)", async () => {
  for (const adulterado of [
    relatorioValido({ nome: "Pessoa Exemplo" }),
    relatorioValido({ email: "pessoa@exemplo.invalid" }),
    (() => { const r = relatorioValido(); r.consentimento.nome = "X"; return r; })(),
    (() => { const r = relatorioValido(); r.eventos[0].detalhe.texto_livre = "oi"; return r; })(),
  ]) {
    const { fetchImpl, chamadas } = mockFetch();
    const handler = createHandler({ fetchImpl, env: ENV_DS });
    const res = mockRes();
    await handler(reqPost(adulterado), res);
    assert.equal(res.statusCode, 400);
    assert.equal(chamadas.length, 0);
  }
});

test("sem env de integração retorna 503", async () => {
  const { fetchImpl, chamadas } = mockFetch();
  for (const env of [{}, { NOTION_TOKEN: "x" }, { NOTION_DATA_SOURCE_ID: "ds" }]) {
    const handler = createHandler({ fetchImpl, env });
    const res = mockRes();
    await handler(reqPost(relatorioValido()), res);
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.body, { ok: false, error: "integracao_nao_configurada" });
  }
  assert.equal(chamadas.length, 0);
});

test("GET health não vaza segredos; método errado 405; origem errada 403", async () => {
  const { fetchImpl } = mockFetch();
  const handler = createHandler({ fetchImpl, env: ENV_DS });

  let res = mockRes();
  await handler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, configured: true });
  assert.ok(!JSON.stringify(res.body).includes("token-de-teste"));

  res = mockRes();
  await handler({ method: "DELETE", headers: {} }, res);
  assert.equal(res.statusCode, 405);

  res = mockRes();
  await handler(reqPost(relatorioValido(), { origin: "https://outro-site.example" }), res);
  assert.equal(res.statusCode, 403);

  res = mockRes();
  await handler({ method: "OPTIONS", headers: { origin: "https://frotas.github.io" } }, res);
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers["Access-Control-Allow-Origin"], "https://frotas.github.io");
});

test("payload acima do limite retorna 413", async () => {
  const { fetchImpl } = mockFetch();
  const handler = createHandler({ fetchImpl, env: ENV_DS });
  const res = mockRes();
  await handler(reqPost("x".repeat(70 * 1024)), res);
  assert.equal(res.statusCode, 413);
});

test("validateReport: ordem fixa, secao_de_manejo só em A3, enums e tipos", () => {
  assert.deepEqual(validateReport(relatorioValido()), []);

  const foraDeOrdem = relatorioValido();
  [foraDeOrdem.fichas[0], foraDeOrdem.fichas[1]] =
    [foraDeOrdem.fichas[1], foraDeOrdem.fichas[0]];
  assert.ok(validateReport(foraDeOrdem).length > 0);

  const mcCedo = relatorioValido();
  mcCedo.fichas[0].destino = "secao_de_manejo";
  assert.ok(validateReport(mcCedo).some((e) => e.includes("secao_de_manejo")));

  const destinoRuim = relatorioValido();
  destinoRuim.fichas[1].destino = "X-X";
  assert.ok(validateReport(destinoRuim).length > 0);

  const semConsentimento = relatorioValido();
  semConsentimento.consentimento.participar = false;
  assert.ok(validateReport(semConsentimento).length > 0);
});

test("chunkText respeita o limite e buildNotionPage aceita parent string", () => {
  const partes = chunkText("a".repeat(5000));
  assert.deepEqual(partes.map((p) => p.length), [1900, 1900, 1200]);
  const pagina = buildNotionPage(relatorioValido(), "db-legado");
  assert.deepEqual(pagina.parent, { database_id: "db-legado" });
});
