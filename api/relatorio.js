// Experimento A — função serverless (Vercel, Node, sem dependências).
//
// Recebe o relatório schema v2 do frontend, valida estritamente e grava uma
// página no database do Notion configurado. Idempotente por session_id:
// reenviar o mesmo relatório não cria página duplicada.
//
// Segredos vêm SOMENTE de process.env: NOTION_TOKEN e o destino no Notion.
// Destino preferencial: NOTION_DATA_SOURCE_ID (API 2025-09-03, parent
// data_source_id, query em /v1/data_sources/{id}/query). Fallback:
// NOTION_DATABASE_ID (API 2022-06-28, parent database_id, query em
// /v1/databases/{id}/query). Se ambos estiverem definidos, o data source
// vence. Nenhum ID fica hardcoded neste arquivo.
// Nunca logar token nem payload completo.
//
// As funções puras (validateReport, buildNotionPage, chunkText,
// createHandler) são exportadas para teste com fetch mockado, sem quebrar
// o handler padrão que a Vercel invoca.

const MAX_PAYLOAD_BYTES = 64 * 1024;
const NOTION_API = "https://api.notion.com/v1";
const NOTION_VERSION_DATA_SOURCE = "2025-09-03";
const NOTION_VERSION_DATABASE = "2022-06-28";
const DEFAULT_ALLOWED_ORIGIN = "https://frotas.github.io";

const TOP_KEYS = new Set([
  "schema_version", "session_id", "experimento", "consentimento",
  "turno", "fichas", "eventos", "resultado", "teste",
]);
const CONSENTIMENTO_KEYS = new Set(["participar", "enviar", "registrado_em"]);
const TURNO_KEYS = new Set(["inicio", "fim_previsto", "duracao_min", "excedido"]);
const FICHA_KEYS = new Set([
  "variacao", "consultas", "destino", "tempos", "pausas_longas", "hora_carimbo",
]);
const CONSULTA_KEYS = new Set(["objeto", "decorrido_ms"]);
const TEMPOS_KEYS = new Set([
  "recebida_ms", "destino_ms", "hesitacao_registro_ms", "carimbo_ms", "arquivada_ms", "total_ms",
]);
const EVENTO_KEYS = new Set(["t", "decorrido_ms", "tipo", "ficha", "detalhe"]);
const DETALHE_KEYS = new Set([
  "objeto", "destino", "hora", "variacao", "fichas_arquivadas",
  "desde_recebimento_ms", "tempo_na_ficha_ms", "silencio_ms",
  "turno_inicio", "turno_fim_previsto",
]);
const RESULTADO_KEYS = new Set(["fichas_arquivadas", "concluido"]);

const VARIACOES = ["A1", "A2", "A3"];
const DESTINOS_PERMITIDOS = new Set(["secao_de_fauna", "secao_de_internos", "arquivo_morto", "secao_de_manejo"]);
const OBJETOS_CONSULTA = new Set([
  "livro_de_registro", "quadro_de_secoes",
  "gaveta_de_fichas", "relogio_placa_do_turno",
]);
const TIPOS_EVENTO = new Set([
  "sessao_iniciada", "ficha_recebida", "consulta", "destino_selecionado",
  "carimbo_aplicado", "ficha_arquivada", "pausa_longa", "painel_fechado",
  "turno_excedido", "turno_encerrado",
]);
const MAX_TEMPO_MS = 24 * 60 * 60 * 1000;

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function unknownKeys(obj, allowed) {
  return Object.keys(obj).filter((k) => !allowed.has(k));
}
function isIsoDate(v) {
  return typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v));
}
function isTempoMs(v) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_TEMPO_MS;
}

// Validação estrita do schema v2. Retorna lista de erros (vazia = válido).
// Chaves desconhecidas em qualquer nível são rejeitadas — em particular,
// nenhum campo pessoal extra (nome, e-mail, texto livre) entra no relatório.
export function validateReport(r) {
  const erros = [];
  const erro = (m) => erros.push(m);

  if (!isPlainObject(r)) return ["payload deve ser um objeto JSON"];
  for (const k of unknownKeys(r, TOP_KEYS)) erro(`chave desconhecida: ${k}`);
  for (const k of TOP_KEYS) {
    if (k !== "teste" && !(k in r)) erro(`chave ausente: ${k}`);
  }
  if (erros.length) return erros;

  if (r.schema_version !== 2) erro("schema_version deve ser 2");
  if (typeof r.session_id !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(r.session_id)) {
    erro("session_id inválido");
  }
  if (r.experimento !== "A") erro('experimento deve ser "A"');
  if ("teste" in r && typeof r.teste !== "boolean") erro("teste deve ser booleano");

  if (!isPlainObject(r.consentimento)) erro("consentimento deve ser objeto");
  else {
    for (const k of unknownKeys(r.consentimento, CONSENTIMENTO_KEYS)) {
      erro(`consentimento: chave desconhecida: ${k}`);
    }
    if (r.consentimento.participar !== true) erro("consentimento.participar deve ser true");
    if (typeof r.consentimento.enviar !== "boolean") erro("consentimento.enviar deve ser booleano");
    if (!isIsoDate(r.consentimento.registrado_em)) erro("consentimento.registrado_em inválido");
  }

  if (!isPlainObject(r.turno)) erro("turno deve ser objeto");
  else {
    for (const k of unknownKeys(r.turno, TURNO_KEYS)) erro(`turno: chave desconhecida: ${k}`);
    if (!isIsoDate(r.turno.inicio)) erro("turno.inicio inválido");
    if (!isIsoDate(r.turno.fim_previsto)) erro("turno.fim_previsto inválido");
    if (r.turno.duracao_min !== 15) erro("turno.duracao_min deve ser 15");
    if (typeof r.turno.excedido !== "boolean") erro("turno.excedido deve ser booleano");
  }

  if (!Array.isArray(r.fichas) || r.fichas.length < 1 || r.fichas.length > 3) {
    erro("fichas deve ser lista de 1 a 3 itens");
  } else {
    r.fichas.forEach((f, i) => {
      const onde = `fichas[${i}]`;
      if (!isPlainObject(f)) { erro(`${onde} deve ser objeto`); return; }
      for (const k of unknownKeys(f, FICHA_KEYS)) erro(`${onde}: chave desconhecida: ${k}`);
      // Ordem fixa A1 → A2 → A3, sem aleatorização (comparabilidade).
      if (f.variacao !== VARIACOES[i]) erro(`${onde}.variacao deve ser ${VARIACOES[i]}`);
      if (f.destino !== null && !DESTINOS_PERMITIDOS.has(f.destino)) {
        erro(`${onde}.destino não permitido`);
      }
      if (f.destino === "secao_de_manejo" && f.variacao !== "A3") erro(`${onde}: secao_de_manejo só existe em A3`);

      if (!Array.isArray(f.consultas) || f.consultas.length > 200) {
        erro(`${onde}.consultas deve ser lista de até 200 itens`);
      } else {
        f.consultas.forEach((c, j) => {
          if (!isPlainObject(c)) { erro(`${onde}.consultas[${j}] deve ser objeto`); return; }
          for (const k of unknownKeys(c, CONSULTA_KEYS)) {
            erro(`${onde}.consultas[${j}]: chave desconhecida: ${k}`);
          }
          if (!OBJETOS_CONSULTA.has(c.objeto)) erro(`${onde}.consultas[${j}].objeto desconhecido`);
          if (!isTempoMs(c.decorrido_ms)) erro(`${onde}.consultas[${j}].decorrido_ms inválido`);
        });
      }

      if (!isPlainObject(f.tempos)) erro(`${onde}.tempos deve ser objeto`);
      else {
        for (const k of unknownKeys(f.tempos, TEMPOS_KEYS)) {
          erro(`${onde}.tempos: chave desconhecida: ${k}`);
        }
        for (const k of TEMPOS_KEYS) {
          if (!(k in f.tempos)) erro(`${onde}.tempos.${k} ausente`);
          else if (f.tempos[k] !== null && !isTempoMs(f.tempos[k])) {
            erro(`${onde}.tempos.${k} inválido`);
          }
        }
        if (!isTempoMs(f.tempos.recebida_ms)) erro(`${onde}.tempos.recebida_ms deve ser número`);
      }

      if (!Number.isInteger(f.pausas_longas) || f.pausas_longas < 0 || f.pausas_longas > 100) {
        erro(`${onde}.pausas_longas inválido`);
      }
      if (f.hora_carimbo !== null &&
          (typeof f.hora_carimbo !== "string" || !/^\d{2}:\d{2}$/.test(f.hora_carimbo))) {
        erro(`${onde}.hora_carimbo inválida`);
      }
    });
  }

  if (!Array.isArray(r.eventos) || r.eventos.length > 500) {
    erro("eventos deve ser lista de até 500 itens");
  } else {
    r.eventos.forEach((e, i) => {
      const onde = `eventos[${i}]`;
      if (!isPlainObject(e)) { erro(`${onde} deve ser objeto`); return; }
      for (const k of unknownKeys(e, EVENTO_KEYS)) erro(`${onde}: chave desconhecida: ${k}`);
      if (!isIsoDate(e.t)) erro(`${onde}.t inválido`);
      if (!isTempoMs(e.decorrido_ms)) erro(`${onde}.decorrido_ms inválido`);
      if (!TIPOS_EVENTO.has(e.tipo)) erro(`${onde}.tipo desconhecido`);
      if (e.ficha !== null && !VARIACOES.includes(e.ficha)) erro(`${onde}.ficha inválida`);
      if (!isPlainObject(e.detalhe)) erro(`${onde}.detalhe deve ser objeto`);
      else {
        for (const k of unknownKeys(e.detalhe, DETALHE_KEYS)) {
          erro(`${onde}.detalhe: chave desconhecida: ${k}`);
        }
        for (const [k, v] of Object.entries(e.detalhe)) {
          const ok = (typeof v === "string" && v.length <= 64) ||
                     (typeof v === "number" && Number.isFinite(v));
          if (!ok) erro(`${onde}.detalhe.${k} inválido`);
        }
      }
    });
  }

  if (!isPlainObject(r.resultado)) erro("resultado deve ser objeto");
  else {
    for (const k of unknownKeys(r.resultado, RESULTADO_KEYS)) {
      erro(`resultado: chave desconhecida: ${k}`);
    }
    if (!Number.isInteger(r.resultado.fichas_arquivadas) ||
        r.resultado.fichas_arquivadas < 0 || r.resultado.fichas_arquivadas > 3) {
      erro("resultado.fichas_arquivadas inválido");
    }
    if (typeof r.resultado.concluido !== "boolean") erro("resultado.concluido deve ser booleano");
  }

  return erros;
}

// Divide texto em blocos de até `size` caracteres (limite do Notion por
// item de rich_text é 2000).
export function chunkText(text, size = 1900) {
  const chunks = [];
  for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
  return chunks.length ? chunks : [""];
}

function richText(content) {
  return [{ type: "text", text: { content } }];
}

// Resolve o destino no Notion a partir do ambiente. Retorna null se nenhum
// destino estiver configurado.
export function notionTarget(env = process.env) {
  if (env.NOTION_DATA_SOURCE_ID) {
    return {
      kind: "data_source",
      id: env.NOTION_DATA_SOURCE_ID,
      version: NOTION_VERSION_DATA_SOURCE,
      queryUrl: `${NOTION_API}/data_sources/${env.NOTION_DATA_SOURCE_ID}/query`,
      parent: { type: "data_source_id", data_source_id: env.NOTION_DATA_SOURCE_ID },
    };
  }
  if (env.NOTION_DATABASE_ID) {
    return {
      kind: "database",
      id: env.NOTION_DATABASE_ID,
      version: NOTION_VERSION_DATABASE,
      queryUrl: `${NOTION_API}/databases/${env.NOTION_DATABASE_ID}/query`,
      parent: { database_id: env.NOTION_DATABASE_ID },
    };
  }
  return null;
}

// Monta o corpo da criação de página no Notion a partir de um relatório
// válido. `parent` é o objeto parent do destino (ver notionTarget); uma
// string é tratada como database_id (compatibilidade).
export function buildNotionPage(report, parent, recebidoEm = new Date()) {
  if (typeof parent === "string") parent = { database_id: parent };
  const curto = report.session_id.slice(0, 8);
  const destinos = report.fichas
    .map((f) => `${f.variacao}:${f.destino ?? "sem-destino"}`)
    .join(" ");
  const json = JSON.stringify(report, null, 2);
  return {
    parent,
    properties: {
      "Nome": { title: richText(`Experimento A · ${curto}`) },
      "Session ID": { rich_text: richText(report.session_id) },
      "Status": { select: { name: report.teste ? "Teste" : "Recebido" } },
      "Concluído": { checkbox: report.resultado.concluido },
      "Fichas arquivadas": { number: report.resultado.fichas_arquivadas },
      "Turno excedido": { checkbox: report.turno.excedido },
      "Códigos": { rich_text: richText(destinos) },
      "Recebido em": { date: { start: recebidoEm.toISOString() } },
    },
    children: chunkText(json).map((parte) => ({
      object: "block",
      type: "code",
      code: { rich_text: richText(parte), language: "json" },
    })),
  };
}

async function readBody(req) {
  // A Vercel pode entregar o JSON já parseado em req.body, como string,
  // ou como stream (req é um Readable). Suportar os três, com limite.
  if (req.body !== undefined && req.body !== null) {
    const raw = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(raw, "utf8") > MAX_PAYLOAD_BYTES) return { tooLarge: true };
    return { raw };
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_PAYLOAD_BYTES) return { tooLarge: true };
    chunks.push(chunk);
  }
  return { raw: Buffer.concat(chunks).toString("utf8") };
}

export function createHandler({ fetchImpl = fetch, env = process.env } = {}) {
  return async function handler(req, res) {
    const allowedOrigin = env.ALLOWED_ORIGIN || DEFAULT_ALLOWED_ORIGIN;
    const origin = req.headers?.origin;
    const corsOk = !origin || origin === allowedOrigin;
    if (origin && corsOk) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }

    if (req.method === "OPTIONS") {
      if (!corsOk) return res.status(403).json({ ok: false, error: "origem_nao_permitida" });
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      return res.status(204).end();
    }

    const target = notionTarget(env);
    const configured = Boolean(env.NOTION_TOKEN && target);

    if (req.method === "GET") {
      return res.status(200).json({ ok: true, configured });
    }
    if (req.method !== "POST") {
      return res.status(405).json({ ok: false, error: "metodo_nao_permitido" });
    }
    if (!corsOk) {
      return res.status(403).json({ ok: false, error: "origem_nao_permitida" });
    }
    if (!configured) {
      return res.status(503).json({ ok: false, error: "integracao_nao_configurada" });
    }

    const body = await readBody(req);
    if (body.tooLarge) {
      return res.status(413).json({ ok: false, error: "payload_muito_grande" });
    }
    let report;
    try {
      report = JSON.parse(body.raw);
    } catch {
      return res.status(400).json({ ok: false, error: "json_invalido" });
    }
    const erros = validateReport(report);
    if (erros.length) {
      return res.status(400).json({ ok: false, error: "schema_invalido", detalhes: erros });
    }

    const notionHeaders = {
      "Authorization": `Bearer ${env.NOTION_TOKEN}`,
      "Notion-Version": target.version,
      "Content-Type": "application/json",
    };

    try {
      // Idempotência: mesmo session_id já gravado não cria página nova.
      const query = await fetchImpl(
        target.queryUrl,
        {
          method: "POST",
          headers: notionHeaders,
          body: JSON.stringify({
            filter: {
              property: "Session ID",
              rich_text: { equals: report.session_id },
            },
            page_size: 1,
          }),
        },
      );
      if (!query.ok) {
        console.error("notion query falhou", query.status);
        return res.status(502).json({ ok: false, error: "falha_integracao" });
      }
      const existentes = await query.json();
      if (Array.isArray(existentes.results) && existentes.results.length > 0) {
        return res.status(200).json({ ok: true, duplicate: true });
      }

      const create = await fetchImpl(`${NOTION_API}/pages`, {
        method: "POST",
        headers: notionHeaders,
        body: JSON.stringify(buildNotionPage(report, target.parent)),
      });
      if (!create.ok) {
        console.error("notion create falhou", create.status);
        return res.status(502).json({ ok: false, error: "falha_integracao" });
      }
      return res.status(200).json({ ok: true, duplicate: false });
    } catch {
      console.error("notion indisponível");
      return res.status(502).json({ ok: false, error: "falha_integracao" });
    }
  };
}

export default createHandler();
