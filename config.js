// Configuração do Experimento A.
//
// reportEndpoint: URL pública da função serverless que recebe o relatório
// (api/relatorio.js publicado na Vercel), por exemplo:
//   reportEndpoint: "https://SEU-PROJETO.vercel.app/api/relatorio"
//
// Enquanto estiver vazio (""), o envio fica DESATIVADO: o botão "Enviar
// relatório" aparece desabilitado na tela final e o participante só pode
// baixar o registro em JSON (ou sair sem enviar). Nenhum segredo vai neste
// arquivo — ele é público; token e IDs ficam nas variáveis de ambiente da
// Vercel (ver README.md).
window.EXPERIMENTO_A_CONFIG = { reportEndpoint: "" };
