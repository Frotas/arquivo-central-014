# Auditoria — Experimento A (v2 anos 90 → frontend reformulado + backend)

Fonte auditada: `experimento-a/index-v2-anos90.html` (leitura integral) e o
contrato mínimo do Experimento A. Só entram abaixo problemas verificados no
código da v2 — nada presumido.

## Arquitetura atual (esta entrega)

```
GitHub Pages (estático)                Vercel (serverless)          Notion
index.html + config.js      ──POST──▶  api/relatorio.js    ──API──▶  database
assets/app.css (Tailwind               valida schema v1,             (1 página
  compilado, commitado)                idempotência por              por sessão)
                                       session_id
```

- **Frontend** (`index.html`, JS inline; `config.js` com o endpoint;
  `assets/app.css` compilado do Tailwind): banner de privacidade/cookies como
  consentimento, sala com os 4 objetos, ordem fixa A1 → A2 → A3, telemetria
  schema v1 em memória, envio opcional por botão separado ou download JSON.
- **Backend** (`api/relatorio.js`, Node sem dependências): valida o schema
  estritamente, consulta idempotência e cria a página no Notion. Segredos só
  em variáveis de ambiente.
- **Estado**: envio **desativado** (`reportEndpoint: ""`) até o endpoint ser
  configurado. Nada foi publicado nesta entrega.

## Problemas de usabilidade/robustez encontrados na v2

1. **Sem consentimento**: `reiniciar("abertura")` rodava no carregamento e o
   registro de eventos começava antes de qualquer aceite ou explicação.
2. **Sem progressão explícita**: nada dizia "ficha 1 de 3"; a única pista era
   o resumo da gaveta e a barra de status.
3. **Barra de status com informação escondida de tecnologia assistiva**:
   `#statusbar` tinha `aria-hidden="true"` contendo mensagens de sessão e o
   tempo restante do turno.
4. **Painel de consulta sem foco gerenciado**: abria sem mover o foco, `Esc`
   fechava sem devolver o foco ao botão, e os botões de consulta não tinham
   `aria-expanded`/`aria-controls`.
5. **Registro só local e sem schema**: JSON sem versão, sem `session_id`, sem
   validação, sem envio e sem idempotência; o evento `registro_exportado`
   entrava no próprio JSON exportado (autorreferente).
6. **Código trocável depois do carimbo** (bug): `selecionarCodigo` não
   bloqueava após carimbar — dava para trocar o código no quadro e arquivar
   com código diferente do carimbo visual aplicado.
7. **"Reiniciar turno" no rodapé durante o procedimento**: apagava a sessão
   em andamento sem aviso; no fim, reiniciava sem novo consentimento nem nova
   identidade de sessão.
8. **Contraste fraco em pontos do tema**: degradê do título terminava em
   `#1084d0` (branco/amarelo sobre ele abaixo do ideal) e botão desabilitado
   em `#6d6d6d` sobre `#c3c7cb`.
9. **Detalhes de acessibilidade**: tabela do painel sem `scope` nos `th` e
   sem rolagem horizontal no mobile; `#fim` com `role="status"` envolvendo
   botões (live region com elementos interativos); `aria-label` em `span`
   sem papel no relógio do topo.
10. **Telemetria pouco estruturada**: pausa longa era só um evento solto (no
    máximo um por ficha, sem contagem por ficha) e tempos por etapa
    (código/carimbo/arquivamento) precisavam ser reconstruídos dos eventos.

Pontos da v2 que já estavam bons e foram mantidos: alvos ≥44px, foco visível,
`prefers-reduced-motion`, `aria-live` no status, layout responsivo com a mesa
primeiro no mobile, relógio HH:MM:SS e turno real de 15 minutos.

## O que foi preservado (e por quê)

- **Estranhezas da v2, intactas**: relógio da sala 4 minutos atrás do relógio
  do topo; carimbo registrado 1 minuto antes do clique; livro de registro que
  nunca atualiza a situação da 014; data divergente em A2 (21 de março) e
  "agitação noturna"; observação de A3 citando a hora do carimbo anterior e a
  função "arquivista de turno"; código novo M-C (manejo e contenção) só em
  A3; mensagens progressivas do terminal na barra de status ("sessão local" →
  "relógio não sincronizado" → "sessão registrada"). São o conteúdo do
  experimento — mexer nelas mudaria o que está sendo testado.
- **Tema anos 90**: janelas com bevel, barras de título em degradê, papel
  pautado, carimbo de borracha, scanlines CRT, relógio fósforo verde.
- **Procedimento**: mesmos 4 objetos nos mesmos lugares, mesmos gestos
  (conferir → código → carimbar → arquivar), dados fictícios idênticos.

## O que foi alterado (e por quê)

- **Banner de privacidade/cookies como consentimento** (rodapé, estilo anos
  90, acessível, rolável no mobile sem travar a leitura): declara exatamente
  o que é coletado (ações no procedimento, tempos, códigos, horários do
  turno), que nenhum nome/e-mail/dado pessoal é solicitado, que **não usamos
  cookies de rastreamento** e que o único armazenamento é o `sessionStorage`
  que lembra aceite/recusa nesta sessão do navegador. Botões "Entendi e
  aceito participar" e "Não aceito" (sem aceite o procedimento não inicia e
  nenhum registro é feito; saída neutra). "Saiba mais" abre o texto curto de
  privacidade na própria página (finalidade, retenção, responsável genérico
  do projeto, metadados técnicos da hospedagem — sem prometer anonimato
  absoluto). Tela inicial curta + banner, sem duplicar telas de consentimento.
- **Progressão diegética visível**: "Ficha 1 de 3" e "N arquivadas neste
  turno" sobre a mesa, replicado na barra de status (agora legível por
  tecnologia assistiva) e anunciado no `aria-live`.
- **Foco gerenciado**: abrir painel foca o título; `Esc`/Fechar devolve o
  foco ao botão de consulta; nova ficha foca o título da ficha; carimbar foca
  "Arquivar"; fim foca o título da tela final. `aria-expanded`/`aria-controls`
  nos botões de consulta e em "Ver registro"/"Saiba mais".
- **Correção do bug do código pós-carimbo**: após carimbar, o código não muda
  mais.
- **Fim do "reiniciar" durante o procedimento**: só há "Voltar à tela
  inicial" ao final (ou na saída), que zera a sessão e exige novo aceite,
  gerando novo `session_id`. A preferência de aceite lembrada na sessão é
  sinalizada no banner; nunca inicia turno sozinha.
- **Telemetria schema v1 estruturada** (ver README): por ficha, consultas com
  tempo, código, tempos de cada etapa, contagem de pausas longas e hora do
  carimbo; eventos brutos preservados. Validação no cliente antes de
  enviar/baixar; erro de envio oferece download como fallback; reenvio do
  mesmo `session_id` mostra "já registrado" (idempotência no servidor).
- **Backend serverless com validação estrita**: rejeita chaves desconhecidas
  em qualquer nível (nenhum campo pessoal extra entra), enums de
  variação/código/objeto/evento, ordem A1→A2→A3, M-C só em A3, limite de
  payload de 64 KB, CORS restrito a `ALLOWED_ORIGIN`. Destino no Notion por
  `NOTION_DATA_SOURCE_ID` (preferencial, API 2025-09-03) com fallback
  `NOTION_DATABASE_ID` (API 2022-06-28); query de idempotência no endpoint
  correspondente. Nunca loga token nem payload.
- **Tailwind CSS v3 compilado** (`assets/app.css` commitado, sem CDN em
  runtime): utilitários para layout/espaçamento/responsivo no HTML; CSS
  customizado mínimo e só temático em `src/input.css` (bevels, degradês,
  papel pautado, carimbo, scanlines, relógio fósforo, estados). Rebuild:
  `npm run build:css`. O grid da sala usa utilitários de colunas/ordem por
  breakpoint no lugar das `grid-template-areas` da v2, com o mesmo resultado
  visual (verificado nos screenshots).
- **Contraste**: fim do degradê escurecido para `#0b639e`, texto secundário
  `#333333`, botão desabilitado `#454545`, foco `#b35c00` com contorno de 3px.

## Proibições metodológicas aplicadas

- Ordem **A1 → A2 → A3 fixa, sem aleatorização** — decisão documentada:
  comparabilidade entre sessões vale mais que contrabalancear ordem neste
  experimento (a validação do backend rejeita qualquer outra ordem).
- **Gamificação só diegética**: ficha atual, arquivadas, turno, carimbo e
  status do terminal. Proibidos e ausentes: pontos, conquistas, ranking,
  recompensas, níveis, som de vitória.
- **Sem susto, sem tese revelada, sem OSINT**: o banner/consentimento é
  honesto sobre o registro, mas não revela hipótese nem o que as variações
  testam. Nenhum dado do participante é pesquisado ou solicitado.
- **Nenhum dado pessoal**: sem campos de texto; `session_id` aleatório gerado
  localmente (`crypto.randomUUID` com fallback); o backend rejeita qualquer
  campo fora do schema.
- Dados das fichas integralmente fictícios; nenhum material real entra aqui.

## Changelog — 17/12/2026: classificação → registro

- **Ação central trocada**: o participante registra o indivíduo no livro
  escolhendo a seção de destino (Fauna / Internos / Arquivo Morto; Seção de
  Manejo surge em A3), sem certo/errado e sem feedback de acerto. Decisão
  moral dentro do mesmo gesto, rotina única e explicável — princípios do
  gênero de rotina narrativa (Papers, Please-like) discutidos com o autor.
- **Ambiguidade documental**: campos que servem a dois mundos (procedência,
  condição, manejo, admissão, baixa) em vez de metáfora entregue; sinais
  suficientes para concluir, insuficientes para encerrar. A1 discreta, A2
  divergente (admissão 21 × livro 12, rasura), A3 contaminada (arquivo
  registra o arquivista). Horror é a instituição, não o indivíduo.
- **Estética de folheto antigo**: papel envelhecido em CSS puro (manchas,
  foxing, vinco, furos de arquivamento, bordas gastas), campos numerados
  tipo quesitos, respostas em itálica marrom, selo genérico, ofício numerado
  — linguagem visual inspirada em documentos de época do acervo do projeto,
  sem copiar conteúdo, nome ou imagem de documento real. Envelhecimento
  progride A1→A3 mantendo contraste e legibilidade.
- **Animação de troca de documento**: folha arquivada sai deslizando
  (450 ms) e a próxima entra sobre a mesa (450 ms); painel documental entra
  em 250 ms. Procedimento travado só durante a transição; tempos da ficha
  contam após a entrada. `prefers-reduced-motion`: troca instantânea.
- **Telemetria schema v2**: `destino` e `hesitacao_registro_ms` por ficha;
  validação cliente/backend e testes atualizados (11/11 backend, E2E
  desktop/mobile do percurso completo). Envio automático segue desativado.
