# Arquivo Central 014 — Experimento A

Harness web do Experimento A: procedimento de registro de fichas
(conferir → consultar → registrar no livro escolhendo a seção de destino →
carimbar → arquivar) em três
variações fixas **A1 → A2 → A3**, dados integralmente fictícios, tema anos 90.
Frontend estático + função serverless que grava o relatório (opcional, só com
ação explícita do participante) numa database do Notion.

**Estado atual: envio desativado.** `config.js` está com
`reportEndpoint: ""`; o botão "Enviar relatório" aparece desabilitado e o
participante só pode baixar o JSON (ou sair sem enviar). O envio só passa a
existir depois de configurar a Vercel (abaixo) e preencher o endpoint.

## Arquitetura

| Peça | Onde | Papel |
|---|---|---|
| Frontend | `index.html` (JS inline) + `config.js` | Banner de consentimento, sala, telemetria schema v2, envio/download |
| CSS | `assets/app.css` (commitado) | Tailwind CSS **v3.4.17** compilado — utilitários no HTML, tema anos 90 em `src/input.css`. Sem CDN em runtime |
| Backend | `api/relatorio.js` (Vercel, Node, zero dependências) | Valida o schema, idempotência por `session_id`, cria página no Notion |
| Testes | `test/relatorio.test.js` (`node --test`, fetch mockado) | Criação, duplicado, inválido, sem env, campo pessoal extra, CORS, data source × database |

Fluxo: GitHub Pages serve o frontend → participante aceita no banner →
executa o turno → ao final, **se clicar em enviar**, o navegador faz POST
para a função na Vercel → a função valida e grava no Notion. Sem clique de
envio, nada sai do navegador (download JSON é local).

## Rodar local

```bash
# qualquer servidor estático serve; ex.:
python3 -m http.server 8000
# abrir http://localhost:8000
```

Abrir o `index.html` direto do disco também funciona (CSS e `config.js` são
relativos), mas o servidor local reproduz melhor o ambiente publicado.

Rebuild do CSS (só necessário se mexer em classes/`src/input.css`):

```bash
npm install        # instala o tailwindcss (devDependency)
npm run build:css  # gera assets/app.css minificado — commitar o resultado
npm test           # testes do backend
```

## Publicação

**Frontend:** https://frotas.github.io/arquivo-central-014/
**Repositório:** https://github.com/Frotas/arquivo-central-014

O GitHub Pages publica a branch `main` direto da raiz
(Source: Deploy from a branch), sem workflow.
Só arquivos versionados entram no artifact: `node_modules/`,
`screenshots/` e `.env*` estão no `.gitignore` e não são versionados.
Origem para CORS: `https://frotas.github.io`, sem caminho.
O envio de relatório continua desativado (`reportEndpoint` vazio em
`config.js`) até a configuração da Vercel abaixo.

### 1. Vercel (backend) + Notion (resultados)

1. Na Vercel, importar o mesmo repositório (framework: Other; a função
   `api/relatorio.js` é detectada automaticamente; `vercel.json` só fixa
   `maxDuration`).
2. Database de resultados já criada no Notion:
   **Resultados — Experimento A**
   (https://app.notion.com/p/438cef4f895781c9b0dcd207366cd52e).
   Conectar a integração interna **Muse** a essa database no Notion
   (menu da database → Connections → Muse), senão a função recebe 404.
3. Definir as variáveis de ambiente na Vercel (Production) — **só no painel**,
   nunca no código, no `config.js` ou em chat:

   | Variável | Valor |
   |---|---|
   | `NOTION_TOKEN` | token da integração interna Muse (colar só no painel da Vercel) |
   | `NOTION_DATA_SOURCE_ID` | `438cef4f-8957-8152-994d-000b47624e26` |
   | `ALLOWED_ORIGIN` | `https://frotas.github.io` |

   Não definir `NOTION_DATABASE_ID` (fallback da API antiga; o data source
   acima é o caminho atual e vence se ambos existirem).
4. Conferir: `GET https://<projeto>.vercel.app/api/relatorio` deve responder
   `{"ok":true,"configured":true}` (sem segredos). Um POST de teste pode
   incluir `"teste": true` — a página nasce com Status `Teste` na database.

### 2. Ativar o envio

1. Preencher em `config.js`:

   ```js
   window.EXPERIMENTO_A_CONFIG = {
     reportEndpoint: "https://<projeto>.vercel.app/api/relatorio",
   };
   ```

2. Commit + novo push na `main` (o Pages republica sozinho da branch).
   Só a partir daí o botão "Enviar relatório" fica habilitado; até lá o
   participante só baixa o JSON ou sai sem enviar.

## Schema do relatório (v2)

```jsonc
{
  "schema_version": 2,
  "session_id": "uuid aleatório gerado no navegador",
  "experimento": "A",
  "consentimento": { "participar": true, "enviar": false, "registrado_em": "ISO 8601" },
  "turno": { "inicio": "ISO", "fim_previsto": "ISO", "duracao_min": 15, "excedido": false },
  "fichas": [ // ordem fixa A1, A2, A3
    {
      "variacao": "A1",
      "consultas": [{ "objeto": "livro_de_registro", "decorrido_ms": 1234 }],
      "destino": "secao_de_internos", // secao_de_fauna | secao_de_internos | arquivo_morto | secao_de_manejo (só em A3) | null
      "tempos": {                    // ms desde o início do turno
        "recebida_ms": 0, "destino_ms": 0, "hesitacao_registro_ms": 0,
        "carimbo_ms": 0,
        "arquivada_ms": 0, "total_ms": 0
      },
      "pausas_longas": 0,            // silêncios ≥20s nesta ficha
      "hora_carimbo": "09:41"        // hora exibida no carimbo
    }
  ],
  "eventos": [{ "t": "ISO", "decorrido_ms": 0, "tipo": "consulta",
                "ficha": "A1", "detalhe": { "objeto": "livro_de_registro" } }],
  "resultado": { "fichas_arquivadas": 3, "concluido": true }
  // "teste": true  ← opcional, só para testes manuais do backend
}
```

O backend valida estritamente: tipos, tamanhos, enums, ordem das variações e
**rejeita qualquer chave fora do schema** (inclusive campos pessoais como
nome/e-mail). Payload máximo de 64 KB. Reenviar o mesmo `session_id` retorna
`{ok:true, duplicate:true}` sem criar página nova.

## Limites do experimento

Este harness testa compreensão do procedimento e progressão inicial em três
fichas. Não é o jogo completo, não valida repetição nem duração longa, e os
documentos exibidos são integralmente fictícios — linguagem visual de época,
sem reprodução de documento histórico nem dado de pessoa real. A escolha da
seção de destino não tem certo/errado: o sistema aceita e registra.

## Consentimento e privacidade

- O banner de privacidade/cookies no rodapé **é** o consentimento: sem
  "Entendi e aceito participar" o procedimento não inicia e nenhum registro
  é feito. "Não aceito" leva a uma tela de saída neutra.
- Coletado: ações no procedimento, tempos e pausas, destinos escolhidos,
  horários do turno e um `session_id` aleatório. **Nenhum nome, e-mail ou
  dado pessoal é solicitado** — não há campos de texto.
- **Não usamos cookies de rastreamento** nem analytics. O único
  armazenamento é o `sessionStorage` que lembra aceite/recusa nesta sessão do
  navegador (apagado ao fechar a aba, sem dados pessoais). A preferência
  lembrada nunca inicia um turno sozinha — cada turno exige novo aceite e
  gera novo `session_id`.
- Envio ao Notion só por ação explícita no botão final; alternativas: baixar
  o JSON ou sair sem enviar.
- **Limite honesto**: as plataformas de hospedagem (Pages, Vercel, Notion)
  podem registrar metadados técnicos de acesso (IP, navegador, horário),
  como em qualquer site. Não prometemos anonimato absoluto — o relatório em
  si não contém dados pessoais.
- Retenção declarada ao participante: relatórios enviados ficam apenas pelo
  tempo necessário à análise do Experimento A; depois são apagados ou
  reduzidos a resumos sem o registro bruto.

## Regras metodológicas (resumo)

Ordem A1 → A2 → A3 fixa, sem aleatorização (comparabilidade). Gamificação só
diegética (ficha atual, arquivadas, turno, carimbo, status) — sem pontos,
conquistas, ranking, recompensas, níveis ou som de vitória. Sem susto, sem
revelar a hipótese, sem pesquisar dados do participante. Detalhes e
justificativas em `AUDITORIA.md`.
