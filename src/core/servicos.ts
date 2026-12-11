import { motivoRecusaSql } from './filtro-sql.ts';
import type { ModuloSankhya } from './tipos.ts';

/**
 * PUBLICO: chamado antes do login (tela de entrada). O codUsuPortal é
 *          removido do corpo, então o Add-on trata como visitante.
 * USUARIO: exige token de login válido.
 * VENDEDOR: exige login válido e vendedor ativo no Sankhya do cliente. Só o login não basta:
 *           o cadastro no app é aberto a qualquer pessoa.
 */
export type Acesso = 'PUBLICO' | 'USUARIO' | 'VENDEDOR';

/** Produto que o serviço exige na licença (código em `clientesProdutos`). */
export type ProdutoGateway = 'LoopPortal' | 'LoopEcommerce' | 'LoopPaymentLink';

export interface RegraServico {
  acesso: Acesso;
  modulo: ModuloSankhya;
  produto: ProdutoGateway;
  /** Campos retirados da resposta antes de voltar ao app. */
  ocultar?: readonly string[];
  /** Confere o corpo antes de chamar o Sankhya: devolve o motivo da recusa ou null. */
  conferir?: (corpo: Record<string, unknown>) => string | null;
  /** VENDEDOR: corpo que também passa só com o login, porque o Add-on confere a pessoa por outro vínculo. */
  semVendedor?: (corpo: Record<string, unknown>) => boolean;
}

/** Contexto do Add-on do Portal (rootProject.name de loopPortal-sankhya-addon/settings.gradle). */
export const CONTEXTO_ADDON: ModuloSankhya = 'loop-portal';

/** Contexto do Add-on do E-commerce. O nome antigo continua no Add-on de propósito. */
export const CONTEXTO_ECOMMERCE: ModuloSankhya = 'loop-b2bb2c';

/** Contexto do Add-on do Hub: quem conhece a instância da empresa e a chave da Loop API. */
export const CONTEXTO_WHATSAPP: ModuloSankhya = 'loop-whatsapp';

/** Contexto do Add-on do Link de Pagamento. */
export const CONTEXTO_LINK: ModuloSankhya = 'loop-link-pagamento';

const usuario = (modulo: ModuloSankhya = CONTEXTO_ADDON): RegraServico => ({ acesso: 'USUARIO', modulo, produto: 'LoopPortal' });
const publico: RegraServico = { acesso: 'PUBLICO', modulo: CONTEXTO_ADDON, produto: 'LoopPortal' };
const publicoEcommerce: RegraServico = { acesso: 'PUBLICO', modulo: CONTEXTO_ECOMMERCE, produto: 'LoopEcommerce' };

/**
 * Lista FECHADA do que o app pode chamar. Tudo fora daqui é recusado,
 * inclusive DbExplorerSP (SQL livre), CRUDServiceProvider e os serviços
 * nativos do Sankhya (boleto, relatórios, notas, renegociação): esses só
 * rodam dentro do Add-on, depois de conferir a posse.
 */
/**
 * Página de pagamento: quem recebe o link não tem login. O pedido vem do token do link, resolvido no
 * Add-on; o token inválido nem chega ao Sankhya do cliente.
 */
const TOKEN_LINK = /^[A-Za-z0-9_-]{22}$/;
const publicoLink: RegraServico = {
  acesso: 'PUBLICO',
  modulo: CONTEXTO_LINK,
  produto: 'LoopPaymentLink',
  conferir: (corpo) => (typeof corpo.token === 'string' && TOKEN_LINK.test(corpo.token) ? null : 'token do link inválido'),
};

/**
 * Cliente na mesa (QR Code da comanda), sem login. O Add-on acha empresa, mesa e pessoa pelo token do QR Code ou pela
 * sessão da entrada, nunca pelo resto do corpo. Fora do formato, nem chega ao Sankhya do cliente.
 */
const publicoComanda = (campo: 'token' | 'sessao', formato: RegExp): RegraServico => ({
  ...publicoEcommerce,
  conferir: (corpo) => {
    const valor = corpo[campo];
    return typeof valor === 'string' && formato.test(valor) ? null : `${campo} da comanda inválido`;
  },
});
const comandaToken = publicoComanda('token', /^[A-Za-z0-9]{16,64}$/);
const comandaSessao = publicoComanda('sessao', /^[A-Za-z0-9_-]{43}$/);

/**
 * Pesquisa de pós-venda do cliente (link de uso único do e-mail), sem login. O Add-on acha o convite só pelo hash do
 * token; fora do formato, nem chega ao Sankhya do cliente.
 */
const pesquisaToken: RegraServico = {
  ...publicoEcommerce,
  conferir: (corpo) => (typeof corpo.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(corpo.token) ? null : 'token da pesquisa inválido'),
};

export const SERVICOS: Readonly<Record<string, RegraServico>> = Object.freeze({
  'LoopEcommerceComandaSP.doMesa': comandaToken,
  'LoopEcommerceComandaSP.doEntrar': comandaToken,
  'LoopEcommerceComandaSP.doSituacao': comandaSessao,
  'LoopEcommerceComandaSP.doCardapio': comandaSessao,
  'LoopEcommerceComandaSP.doImagem': comandaSessao,
  'LoopEcommerceComandaSP.doPedir': comandaSessao,
  'LoopEcommerceComandaSP.doDados': comandaSessao,
  'LoopEcommerceComandaSP.doChamar': comandaSessao,
  'LoopEcommercePesquisaSP.doPesquisa': pesquisaToken,
  'LoopEcommercePesquisaSP.doResponder': pesquisaToken,

  'LoopPaymentLinkPublicoSP.doAbrirLink': publicoLink,
  // Ícone ao publicar: o site ainda não tem link aberto, e a resposta traz só imagens que ele já mostra.
  'LoopPaymentLinkPublicoSP.doIcone': { acesso: 'PUBLICO', modulo: CONTEXTO_LINK, produto: 'LoopPaymentLink' },
  'LoopPaymentLinkPublicoSP.doConsultar': publicoLink,
  // Canal do Add-on: o Add-on confere se pedido e empresa são os do token. doGerarChave fica fora.
  'LoopSecurePaymentSP.doConsultarModo': publicoLink,
  'LoopSecurePaymentSP.doProcessar': publicoLink,
  'LoopSecurePaymentSP.doConsultarStatusPix': publicoLink,
  'LoopSecurePaymentSP.doConsultarImagensPedido': publicoLink,

  // E-commerce: conferência do carrinho, sem gravar (visitante também usa)
  'LoopEcommerceConsumidorAppSP.doConferirCarrinho': publicoEcommerce,

  // E-commerce: abertura da loja e vitrine. LoopEcommerceConfigSP.doConsultar fica fora:
  // devolve dados internos e a senha de SMTP. doLojaPublica traz só o que o visitante vê.
  // Catálogo e imagens de produto também ficam fora até o Add-on ter serviço próprio para o
  // visitante: os atuais trazem campos internos e não conferem os produtos liberados.
  'LoopEcommerceConfigSP.doLojaPublica': publicoEcommerce,
  'LoopEcommerceVitrinesSP.doConfiguracaoLoja': publicoEcommerce,
  'LoopEcommerceConsultaProdutosSP.doConsultarGrupos': publicoEcommerce,
  'LoopEcommerceBannersSP.doListarAtivos': publicoEcommerce,
  'LoopEcommerceBannersSP.doImagem': publicoEcommerce,
  'LoopEcommerceConsumidorAppSP.doAvaliacoesProduto': publicoEcommerce,

  // Antes do login
  'LoopPortalVisualSP.doConsultar': publico,
  'LoopPortalBannerSP.doListarAtivos': publico,
  'LoopPortalBannerSP.doImagem': publico,
  'LoopPortalAppSP.consultarConfig': publico,
  'LoopPortalAppSP.validarCadastro': publico,

  // Cliente logado (antes era SQL livre no app)
  'LoopPortalAppSP.meuUsuario': usuario(),
  'LoopPortalAppSP.consultarAvisos': usuario(),
  // Foto do próprio usuário: o Add-on usa a identidade assinada, não o corpo.
  'LoopPortalAppSP.minhaFoto': usuario(),
  'LoopPortalAppSP.salvarFoto': usuario(),
  'LoopPortalAppSP.removerFoto': usuario(),

  // Atividade do app
  'LoopPortalAtividadeSP.iniciarSessao': usuario(),
  'LoopPortalAtividadeSP.pulso': usuario(),
  'LoopPortalAtividadeSP.encerrarSessao': usuario(),

  // Contratos e financeiro
  'LoopPortalContratoSP.consultarContratos': usuario(),
  'LoopPortalContratoSP.consultarAnexos': usuario(),
  'LoopPortalContratoSP.obterAnexo': usuario(),
  'LoopPortalFinanceiroSP.consultarPainel': usuario(),
  'LoopPortalFinanceiroSP.contarTitulos': usuario(),
  'LoopPortalFinanceiroSP.consultarTitulos': usuario(),
  'LoopPortalFinanceiroSP.consultarDetalhamentos': usuario(),

  // SAC
  'LoopPortalSacSP.consultarSac': usuario(),
  'LoopPortalSacSP.consultarHistorico': usuario(),
  'LoopPortalSacSP.consultarApoios': usuario(),
  'LoopPortalSacSP.abrirSac': usuario(),
  'LoopPortalSacSP.responderSac': usuario(),
  'LoopPortalSacSP.encerrarSac': usuario(),
  // Anexos do chamado: o add-on confere o dono do SAC, o tipo pelo conteúdo e o tamanho.
  'LoopPortalSacSP.anexarArquivo': usuario(),
  'LoopPortalSacSP.consultarAnexos': usuario(),
  'LoopPortalSacSP.baixarAnexo': usuario(),

  // Campanhas e renegociação
  'LoopPortalCampanhaSP.doConsultarCampanhas': usuario(),
  // Renegociação: regras, valores e efetivação decididos no Add-on.
  // (LoopPortalRenegociacaoSP gravava o que o app mandava: fora do gateway.)
  'LoopPortalRenegociarSP.titulosAptos': usuario(),
  'LoopPortalRenegociarSP.simular': usuario(),
  'LoopPortalRenegociarSP.consultarSimulacao': usuario(),
  'LoopPortalRenegociarSP.confirmar': usuario(),
  'LoopPortalRenegociarSP.minhasRenegociacoes': usuario(),

  // Pagamentos. Registrar, confirmar e cancelar ficam fora: o estado do
  // pagamento não é gravado pelo cliente (o PIX ainda não passa pelo gateway).
  'LoopPortalPagamentoConfigV2SP.consultarStatusPortal': usuario(),
  'LoopPortalPagamentoSP.consultarPagamentos': usuario(),
  'LoopPortalPagamentoSP.enviarComprovante': usuario(),
  'LoopPortalPagamentoSP.processarCartao': usuario(),
  // Situação do último pagamento com cartão do título (concilia o que ficou sem resposta).
  'LoopPortalPagamentoSP.consultarCartao': usuario(),
  // PIX Itaú por QR Code: o add-on cria e consulta a cobrança no banco (mTLS).
  'LoopPortalPagamentoSP.gerarPix': usuario(),
  'LoopPortalPagamentoSP.consultarPix': usuario(),

  // Documentos (boleto, nota, recibos, relatórios): o PDF volta na resposta.
  'LoopPortalDocumentoSP.gerar': usuario(),
  // Relatórios cadastrados no portal, já filtrados pelo perfil (sem o arquivo do relatório).
  'LoopPortalDocumentoSP.relatorios': usuario(),
  'LoopPortalDocumentoSP.pesquisarLookup': usuario(),
  // Declaração anual de quitação e demonstrativo de repasse: o add-on decide títulos e perfil.
  'LoopPortalDocumentoSP.declaracaoQuitacao': usuario(),
  'LoopPortalDocumentoSP.demonstrativoRepasse': usuario(),
});

const vendedor = (modulo: ModuloSankhya, ocultar?: readonly string[], conferir?: RegraServico['conferir']): RegraServico => ({
  acesso: 'VENDEDOR',
  modulo,
  produto: 'LoopEcommerce',
  ...(ocultar ? { ocultar } : {}),
  ...(conferir ? { conferir } : {}),
});

/** Gravações genéricas: só nas entidades que o app grava. */
const so = (entidades: readonly string[], ler: (corpo: Record<string, unknown>) => unknown) => (corpo: Record<string, unknown>) => {
  const entidade = ler(corpo);
  return typeof entidade === 'string' && entidades.includes(entidade) ? null : `entidade ${String(entidade)}`;
};
const entidadeDoDataset = (corpo: Record<string, unknown>) => corpo.entityName;
const entidadeDoCrud = (corpo: Record<string, unknown>) => (corpo.dataSet as { rootEntity?: unknown } | undefined)?.rootEntity;

/** Serviços genéricos, com o corpo conferido: SQL filtrado e gravação só onde o app grava. */
const GENERICOS_VENDEDOR: Readonly<Record<string, RegraServico>> = Object.freeze({
  'DbExplorerSP.executeQuery': vendedor('mge', undefined, (corpo) => motivoRecusaSql(corpo.sql)),
  'CRUDServiceProvider.saveRecord': vendedor('mge', undefined, so(['LOOPPAYMENTLINK', 'LOOPB2BB2CVISITA', 'LOOPDELIVERYERRORLOG'], entidadeDoCrud)),
  'DatasetSP.save': vendedor('mge', undefined, so(['CabecalhoNota'], entidadeDoDataset)),
  'DatasetSP.removeRecord': vendedor('mge', undefined, so(['LOOPB2BB2CVISITA'], entidadeDoDataset)),
});

/**
 * Serviços nativos do Sankhya usados pela força de vendas, cada um no contexto em que responde.
 * Baixa de título, adiantamento e exclusão ou cancelamento de nota ficam fora: o app não os chama.
 */
const NATIVOS_VENDEDOR: Readonly<Record<string, ModuloSankhya>> = Object.freeze({
  'AnexoSistemaSP.salvar': 'mge',
  'CACSP.incluirNota': 'mgecom',
  'CACSP.incluirAlterarCabecalhoNota': 'mgecom',
  'CACSP.incluirAlterarItemNota': 'mgecom',
  'CACSP.confirmarNota': 'mgecom',
  'ConsultaProdutosSP.consultaProdutos': 'mgecom',
  'EdicaoSerieSP.incluirSerie': 'mgecom',
  'SelecaoDocumentoSP.faturar': 'mgecom',
  'ServicosNfeSP.confirmarNota': 'mgecom',
});

/**
 * Métodos do Add-on que a força de vendas chama, um a um (levantados no código do app). Telas
 * administrativas (salvar, excluir, permissões), segredos e conexões ficam fora.
 */
const METODOS_VENDEDOR: ReadonlySet<string> = new Set([
  'LoopEcommeceHelperControllerSP.doConsultarImagensProduto',
  'LoopEcommerceCentroResultadoSP.doConsultar',
  'LoopEcommerceClientesVendedorSP.doAssumirCliente',
  'LoopEcommerceClientesVendedorSP.doCadastrar',
  'LoopEcommerceClientesVendedorSP.doConsultar',
  'LoopEcommerceDashboardSP.doConsultarResumo',
  'LoopEcommerceDynamicConfigSP.doConsultarMetadata',
  'LoopEcommerceDynamicConfigSP.doExecutarLookup',
  'LoopEcommerceEmailSP.doEnviarPedido',
  'LoopEcommerceEmpresasSP.doConsultarEmpresaConfig',
  'LoopEcommerceGoogleMapsSP.doGeocodificar',
  // Roteiro da Agenda: coordenadas do parceiro (o Add-on confere sessao e Somente Clientes Vinculados).
  'LoopEcommerceGeocodificacaoSP.doGarantirCoordenadas',
  // PDV embarcado: o Add-on confere sessao, perfil caixa/gerente_loja e o terminal pareado (deviceId).
  'LoopEcommercePdvSP.doContexto',
  // Pareamento por código: só para apps e add-ons ainda na versão antiga. Remover quando todos atualizarem.
  'LoopEcommercePdvSP.doGerarPareamento',
  'LoopEcommercePdvSP.doParearTerminal',
  // Terminal escolhido no app (sem código de pareamento) e PIN do gerente nos cancelamentos.
  'LoopEcommercePdvSP.doTerminais',
  'LoopEcommercePdvSP.doEscolherTerminal',
  'LoopEcommercePdvSP.doAutorizarGerente',
  // Pedido já gravado faturado no caixa da loja (NFC-e ou NF-e conforme o cliente).
  'LoopEcommercePdvSP.doBuscarPedidos',
  'LoopEcommercePdvSP.doPedidoParaFaturar',
  'LoopEcommercePdvSP.doFaturarPedido',
  // Itens a mais no pedido que já está no caixa: o Add-on cria (e desfaz) um pedido complementar do mesmo cliente.
  'LoopEcommercePdvSP.doPedidoComplementar',
  'LoopEcommercePdvSP.doExcluirComplementar',
  // Pix do caixa pelo WhatsApp do LoopHub: o Add-on confere o terminal, aceita só o BR Code da chave Pix da loja e
  // repassa à mensageria do Hub (LoopHubMensageriaSP.doEnviarMensagem) no mesmo servidor.
  'LoopEcommercePdvSP.doWhatsappHub',
  // Cliente da venda: pesquisa na TGFPAR (só clientes ativos, CPF mascarado) e cadastro no caixa, que o Add-on só
  // aceita com "Cadastro de cliente no PDV?" ligado na loja.
  'LoopEcommercePdvSP.doPesquisarCliente',
  'LoopEcommercePdvSP.doCadastrarCliente',
  'LoopEcommercePdvSP.doEnviarPixWhatsapp',
  // Foto do produto no caixa (miniatura, uma chamada por produto).
  'LoopEcommercePdvSP.doImagemProduto',
  'LoopEcommercePdvSP.doProdutos',
  'LoopEcommercePdvSP.doAbrirCaixa',
  'LoopEcommercePdvSP.doMovimento',
  'LoopEcommercePdvSP.doRegistrarVenda',
  'LoopEcommercePdvSP.doStatusFiscal',
  'LoopEcommercePdvSP.doCancelarVenda',
  // O caixa avisa que imprimiu o cupom (data e quantidade); o Add-on confere terminal e idLocal.
  'LoopEcommercePdvSP.doRegistrarImpressao',
  'LoopEcommercePdvSP.doVendasFiscais',
  'LoopEcommercePdvSP.doFecharCaixa',
  'LoopEcommercePdvSP.doResumoCaixa',
  // Caixas fechados (só leitura): o Add-on filtra pelo perfil, gerente vê a loja e operador só o terminal dele.
  'LoopEcommercePdvSP.doCaixasFechados',
  'LoopEcommercePdvSP.doSaudeFiscal',
  'LoopEcommercePdvSP.doReabrirCaixa',
  // Substituição do operador com o caixa aberto: o Add-on confere quem passa, quem assume e o idLocal.
  'LoopEcommercePdvSP.doOperadores',
  'LoopEcommercePdvSP.doSubstituirCaixa',
  // Menu Pagamentos do PDV (contas a pagar pelo caixa): o Add-on confere sessão, perfil, terminal, caixa aberto,
  // PIN do gerente (alçada da sangria) e idLocal. A foto da nota nunca é enviada: só o QR Code/chave de acesso.
  'LoopEcommercePdvSP.doPagContexto',
  'LoopEcommercePdvSP.doPagPesquisar',
  'LoopEcommercePdvSP.doPagTitulos',
  'LoopEcommercePdvSP.doPagLerDocumento',
  'LoopEcommercePdvSP.doPagPagarTitulos',
  'LoopEcommercePdvSP.doPagLancarDocumento',
  'LoopEcommercePdvSP.doPagLancamentos',
  'LoopEcommercePdvSP.doPagSalvarModelo',
  'LoopEcommercePdvSP.doPagExcluirModelo',
  // Menu Receber títulos do PDV (contas a receber pelo caixa): o Add-on confere sessão, perfil, terminal, caixa aberto,
  // parâmetro da loja e idLocal. Operador só pesquisa informando o cliente ou o número (LGPD); CPF/CNPJ volta mascarado.
  'LoopEcommercePdvSP.doRecContexto',
  'LoopEcommercePdvSP.doRecTitulos',
  'LoopEcommercePdvSP.doRecReceber',
  'LoopEcommercePdvSP.doRecLancamentos',
  // TEF pela internet (Stone/Cielo LIO): o Add-on confere sessão, terminal e provedor da loja; o caixa só cobra,
  // consulta e cancela a cobrança pela referência da venda (credenciais da operadora ficam no servidor da loja).
  'LoopEcommercePdvSP.doTefNuvemCobrar',
  'LoopEcommercePdvSP.doTefNuvemStatus',
  'LoopEcommercePdvSP.doTefNuvemCancelar',
  // Venda de balcão e comandas: o Add-on confere sessão, perfil (balcão, caixa ou gerente da loja), empresa de cada
  // venda e comanda, loja com o balcão ligado e PIN do gerente nos cancelamentos. O cadastro de comandas fica fora.
  'LoopEcommerceBalcaoSP.doContexto',
  'LoopEcommerceBalcaoSP.doProdutos',
  'LoopEcommerceBalcaoSP.doImagemProduto',
  'LoopEcommerceBalcaoSP.doComandas',
  'LoopEcommerceBalcaoSP.doVendasDia',
  // Boas-vindas do vendedor (resumo do dia e vendas fechadas) e fechamento de comissão do mês: só leitura, escopo no Add-on.
  'LoopEcommerceBalcaoSP.doResumoDia',
  'LoopEcommerceBalcaoSP.doFechamentoComissao',
  'LoopEcommerceBalcaoSP.doAbrir',
  'LoopEcommerceBalcaoSP.doDetalhe',
  'LoopEcommerceBalcaoSP.doLancar',
  'LoopEcommerceBalcaoSP.doCliente',
  'LoopEcommerceBalcaoSP.doCancelarItem',
  'LoopEcommerceBalcaoSP.doCancelar',
  'LoopEcommerceBalcaoSP.doFinalizar',
  'LoopEcommerceBalcaoSP.doImprimirConta',
  // Salão: trocar de mesa, juntar, separar conta, pedir a conta, taxa e reabrir (PIN do gerente conferido no Add-on).
  'LoopEcommerceBalcaoSP.doTrocarComanda',
  'LoopEcommerceBalcaoSP.doJuntar',
  'LoopEcommerceBalcaoSP.doMoverItens',
  'LoopEcommerceBalcaoSP.doPedirConta',
  'LoopEcommerceBalcaoSP.doReabrir',
  'LoopEcommerceBalcaoSP.doTaxa',
  // Pedido pelo cliente na mesa: o vendedor aceita a entrada e os pedidos e atende os chamados.
  'LoopEcommerceBalcaoSP.doPendencias',
  'LoopEcommerceBalcaoSP.doResponderEntrada',
  'LoopEcommerceBalcaoSP.doResponderPedido',
  'LoopEcommerceBalcaoSP.doAtenderChamado',
  'LoopEcommerceBalcaoSP.doNovoCodigo',
  'LoopEcommerceBalcaoSP.doRemoverPessoa',
  // Preparo (cozinha, bar, copa). O cadastro dos setores fica fora, na tela do Sankhya.
  'LoopEcommerceBalcaoSP.doSetores',
  'LoopEcommerceBalcaoSP.doPreparo',
  'LoopEcommerceBalcaoSP.doPreparoSituacao',
  'LoopEcommerceBalcaoSP.doEnviarPreparo',
  // E3: caixa do vendedor externo e baixa do título (o Add-on confere vendedor, caixa aberto e idLocal).
  'LoopEcommerceCaixaExternoSP.doCaixa',
  'LoopEcommerceCaixaExternoSP.doAbrirCaixa',
  'LoopEcommerceCaixaExternoSP.doReceber',
  'LoopEcommerceCaixaExternoSP.doMovimento',
  'LoopEcommerceCaixaExternoSP.doFecharCaixa',
  // E4: o vendedor fatura o pedido no celular (o Add-on confere sessão, "pode faturar", TOP da configuração e idLocal).
  'LoopEcommerceFaturamentoVendedorSP.doFaturarPedido',
  'LoopEcommerceFaturamentoVendedorSP.doCancelarPedido',
  'LoopEcommerceFaturamentoVendedorSP.doStatusNota',
  'LoopEcommerceFaturamentoVendedorSP.doEnviarNota',
  'LoopEcommerceFaturamentoVendedorSP.doResumoVendas',
  'LoopEcommerceFaturamentoVendedorSP.doFormasRecebimento',
  // M24: perfis do usuário (vendedor, televendas, promotor, gestor) e os módulos de cada um.
  'LoopEcommercePerfisAppSP.doMeusPerfis',
  // M03: crédito do cliente (o Add-on confere vínculo e o parâmetro da empresa).
  'LoopEcommerceCreditoClienteSP.doConsultar',
  // M20/M04: perfil comercial do vendedor e liberação de desconto (o Add-on confere vendedor e gestor).
  'LoopEcommercePerfilComercialSP.doMeuPerfil',
  'LoopEcommerceLiberacoesSP.doSolicitar',
  'LoopEcommerceLiberacoesSP.doPendentes',
  'LoopEcommerceLiberacoesSP.doDetalhe',
  'LoopEcommerceLiberacoesSP.doDecidir',
  // "Minhas liberações" do vendedor e M18: tributos do pedido como o Sankhya gravou (escopo no Add-on)
  'LoopEcommerceLiberacoesSP.doMinhas',
  // SAC do afiliado no perfil Gestor: o Add-on confere a sessão e o perfil (Gestor ou Gerente de loja) na empresa.
  'LoopEcommerceSacAppSP.doContadores',
  'LoopEcommerceSacAppSP.doSacs',
  'LoopEcommerceSacAppSP.doSacDetalhe',
  'LoopEcommerceSacAppSP.doResponderSac',
  'LoopEcommerceSacAppSP.doAlterarSac',
  'LoopEcommerceSacAppSP.doSacAnexo',
  'LoopEcommerceTributosPedidoSP.doConsultar',
  // M18: simulação de impostos (nota temporária gravada e excluída pelo Add-on; escopo no Add-on)
  'LoopEcommerceTributosPedidoSP.doSimular',
  // Abastecimento de Pedidos (fase 1): o Add-on confere sessão (accessToken), vendedor, pedido visível e a ativação
  // (LoopEcommerce + LoopStok); o LoopStok é chamado por dentro do Sankhya, nunca pelo gateway.
  'LoopEcommerceAbastecimentoVendedorSP.doSituacao',
  'LoopEcommerceAbastecimentoVendedorSP.doDisponibilidade',
  'LoopEcommerceAbastecimentoVendedorSP.doSimular',
  'LoopEcommerceAbastecimentoVendedorSP.doSolicitar',
  'LoopEcommerceAbastecimentoVendedorSP.doAcompanhar',
  'LoopEcommerceAbastecimentoVendedorSP.doStatusPedidos',
  // Fase 2: cancelar item/solicitação (motivo e chave obrigatórios), pedido alterado, aviso de faturamento e avisos do vendedor.
  'LoopEcommerceAbastecimentoVendedorSP.doCancelarItem',
  'LoopEcommerceAbastecimentoVendedorSP.doCancelarSolicitacao',
  'LoopEcommerceAbastecimentoVendedorSP.doAvisarAlteracao',
  'LoopEcommerceAbastecimentoVendedorSP.doAvisarFaturamento',
  'LoopEcommerceAbastecimentoVendedorSP.doAvisos',
  'LoopEcommerceAbastecimentoVendedorSP.doMarcarAvisosLidos',
  // Push (FCM) do app do vendedor: registrar/remover o token do aparelho. O Add-on confere a sessão (accessToken) e
  // só guarda o token com o Abastecimento ativo; o envio é feito pelo job do Add-on, nunca pelo gateway.
  'LoopEcommercePushSP.doRegistrarToken',
  'LoopEcommercePushSP.doRemoverToken',
  'LoopEcommerceAgendaSP.doContexto',
  'LoopEcommerceAgendaSP.doConectar',
  'LoopEcommerceAgendaSP.doConcluirConexao',
  'LoopEcommerceAgendaSP.doDesconectar',
  'LoopEcommerceAgendaSP.doEventos',
  'LoopEcommerceContratosAppSP.doAnexarDocumento',
  'LoopEcommerceContratosAppSP.doAssinaturaIniciar',
  'LoopEcommerceContratosAppSP.doAssinaturaPdf',
  'LoopEcommerceContratosAppSP.doAssinaturaStatus',
  'LoopEcommerceContratosAppSP.doConfig',
  'LoopEcommerceContratosAppSP.doDetalhe',
  'LoopEcommerceContratosAppSP.doDocumentos',
  'LoopEcommerceContratosAppSP.doFormulario',
  'LoopEcommerceContratosAppSP.doGravar',
  'LoopEcommerceContratosAppSP.doListar',
  'LoopEcommerceContratosAppSP.doMarcarVenda',
  'LoopEcommerceContratosAppSP.doModelos',
  'LoopEcommerceContratosAppSP.doPendenciaVenda',
  'LoopEcommerceContratosAppSP.doPesquisar',
  'LoopEcommerceContratosAppSP.doValidar',
  'LoopEcommerceDocumentoSP.doGerarNota',
  'LoopEcommerceDocumentoSP.doGerarRelatorio',
  'LoopEcommerceDocumentoSP.doPesquisarLookup',
  'LoopEcommerceLeadsSP.doAtualizarEtapa',
  'LoopEcommerceLeadsSP.doAtualizarLead',
  'LoopEcommerceLeadsSP.doCadastrarManual',
  'LoopEcommerceLeadsSP.doConsultar',
  'LoopEcommerceLeadsSP.doConsultarLead',
  'LoopEcommerceLeadsSP.doReconciliarDocumentos',
  'LoopEcommerceLeadsSP.doRegistrarAtividade',
  'LoopEcommerceLeadsSP.doVincularDocumento',
  'LoopEcommerceLeadsSP.doVincularParceiro',
  'LoopEcommerceLeadsSP.doVincularVisita',
  'LoopEcommerceNaturezasSP.doConsultar',
  'LoopEcommerceNegociacoesSP.doConsultar',
  'LoopEcommerceProdutosSP.doConsultar',
  'LoopEcommerceProjetosSP.doConsultar',
  'LoopEcommerceQueryConfigSP.doConsultar',
  'LoopEcommerceRelatoriosSP.doConsultarComArquivo',
  'LoopEcommerceTabelaPrecoSP.doConsultarTabelaPreco',
  'LoopEcommerceTipoOperacaoSP.doConsultar',
  'LoopEcommerceTopFatOrcSP.doConsultar',
  'LoopEcommerceTopFatPedSP.doConsultar',
  'LoopEcommerceUsersSP.doBuscarFoto',
  'LoopEcommerceUsersSP.doConsultar',
]);

/**
 * E6: Pix por nota, no Add-on do Link. Só o vendedor logado (mesma conferência dos métodos do E-commerce); o corpo
 * diz só qual nota. Valor, títulos e banco o Add-on tira do Sankhya, e confere empresa, nota de venda confirmada e
 * títulos Pix em aberto.
 */
const ID_SANKHYA = /^\d{1,10}$/;
const ID_LOCAL = /^[A-Za-z0-9_-]{8,64}$/;
const TXID = /^[A-Za-z0-9]{26,35}$/;
const idSankhya = (v: unknown) => (typeof v === 'number' || typeof v === 'string') && ID_SANKHYA.test(String(v).trim());
const conferirPixNota = (extra: 'idLocal' | 'txid') => (corpo: Record<string, unknown>): string | null => {
  if (!idSankhya(corpo.codEmp)) return 'codEmp inválido';
  if (!idSankhya(corpo.nunota)) return 'nunota inválida';
  if (extra === 'idLocal') return typeof corpo.idLocal === 'string' && ID_LOCAL.test(corpo.idLocal) ? null : 'idLocal inválido';
  return typeof corpo.txid === 'string' && TXID.test(corpo.txid) ? null : 'txid inválido';
};
const PIX_NOTA_VENDEDOR: Readonly<Record<string, RegraServico>> = Object.freeze({
  'LoopPixNotaSP.doCriarPixNota': vendedor(CONTEXTO_LINK, undefined, conferirPixNota('idLocal')),
  'LoopPixNotaSP.doStatusPixNota': vendedor(CONTEXTO_LINK, undefined, conferirPixNota('txid')),
  // Link de pagamento no fim da venda do app ("Enviar link no fim da venda"). O corpo só diz empresa e pedido; o
  // Add-on do Link confere o pedido da empresa e gera o link pela configuração do Sankhya.
  'LoopPaymentLinkAppSP.doGerarLinkPedido': vendedor(CONTEXTO_LINK, undefined, (corpo) =>
    !idSankhya(corpo.codEmp) ? 'codEmp inválido' : !idSankhya(corpo.nunota) ? 'nunota inválida' : null),
});

/**
 * Área do afiliado: não é vendedor, então basta o login aqui. Em cada método o Add-on confere o accessToken no Supabase e
 * o vínculo ativo do e-mail (AfiliadoSessao); parceiro, empresa, preço e negociação nunca vêm do corpo.
 */
const AFILIADO: RegraServico = { acesso: 'USUARIO', modulo: CONTEXTO_ECOMMERCE, produto: 'LoopEcommerce' };
const METODOS_AFILIADO: ReadonlySet<string> = new Set([
  'LoopEcommerceAfiliadoAppSP.doPerfil',
  'LoopEcommerceAfiliadoAppSP.doIncluirPedido',
  'LoopEcommerceAfiliadoAppSP.doMinhasVendas',
  'LoopEcommerceAfiliadoAppSP.doDetalheVenda',
  'LoopEcommerceAfiliadoAppSP.doMinhasNotas',
  'LoopEcommerceAfiliadoAppSP.doMeuFinanceiro',
  // Portal do afiliado: boas-vindas (resumo), relatórios do período, boleto de título em aberto e foto do perfil.
  'LoopEcommerceAfiliadoAppSP.doResumo',
  'LoopEcommerceAfiliadoAppSP.doRelatorio',
  'LoopEcommerceAfiliadoAppSP.doBoleto',
  'LoopEcommerceAfiliadoAppSP.doSalvarFoto',
  // Impressão do pedido e da nota fiscal (DANFE) dos parceiros do afiliado, pelo modelo do Sankhya.
  'LoopEcommerceAfiliadoAppSP.doDocumento',
  // Avalie sua compra: atendimento e produtos dos pedidos dos parceiros do afiliado, depois da entrega.
  'LoopEcommerceAfiliadoAppSP.doAvaliacoesPendentes',
  'LoopEcommerceAfiliadoAppSP.doAvaliacaoPedido',
  'LoopEcommerceAfiliadoAppSP.doAvaliarPedido',
  // SAC do afiliado: chamados dos parceiros dele (o Add-on resolve o escopo pela sessão) e o aparelho para os avisos.
  'LoopEcommerceAfiliadoAppSP.doSacTipos',
  'LoopEcommerceAfiliadoAppSP.doSacs',
  'LoopEcommerceAfiliadoAppSP.doSacDetalhe',
  'LoopEcommerceAfiliadoAppSP.doAbrirSac',
  'LoopEcommerceAfiliadoAppSP.doResponderSac',
  'LoopEcommerceAfiliadoAppSP.doEncerrarSac',
  'LoopEcommerceAfiliadoAppSP.doSacAnexo',
  'LoopEcommerceAfiliadoAppSP.doRegistrarPush',
  'LoopEcommerceAfiliadoAppSP.doRemoverPush',
  // Pesquisa de pós-venda dos pedidos dos parceiros do afiliado (aviso no app).
  'LoopEcommerceAfiliadoAppSP.doPesquisasPendentes',
  'LoopEcommerceAfiliadoAppSP.doPesquisa',
  'LoopEcommerceAfiliadoAppSP.doResponderPesquisa',
]);

/** Catálogo e miniaturas: do vendedor ou, com contextoAfiliado, do afiliado (o Add-on recusa quem não tem o vínculo). */
const CATALOGO: RegraServico = {
  ...vendedor(CONTEXTO_ECOMMERCE),
  semVendedor: (corpo) => corpo.contextoAfiliado === true && typeof corpo.accessToken === 'string' && corpo.accessToken !== '',
};

const METODOS_CATALOGO: ReadonlySet<string> = new Set([
  'LoopEcommerceConsultaProdutosSP.doConsultar',
  'LoopEcommeceHelperControllerSP.doConsultarImagensProdutosLista',
]);

/** Configuração da loja para o vendedor: a senha de SMTP não sai do servidor. */
const CONFIG_VENDEDOR = vendedor(CONTEXTO_ECOMMERCE, ['smtpPass', 'loopChaveCliente']);

export function regraDoServico(serviceName: string): RegraServico | undefined {
  if (Object.prototype.hasOwnProperty.call(SERVICOS, serviceName)) return SERVICOS[serviceName];
  if (serviceName === 'LoopEcommerceConfigSP.doConsultar') return CONFIG_VENDEDOR;
  if (METODOS_AFILIADO.has(serviceName)) return AFILIADO;
  if (METODOS_CATALOGO.has(serviceName)) return CATALOGO;
  if (Object.prototype.hasOwnProperty.call(GENERICOS_VENDEDOR, serviceName)) return GENERICOS_VENDEDOR[serviceName];
  if (Object.prototype.hasOwnProperty.call(NATIVOS_VENDEDOR, serviceName)) return vendedor(NATIVOS_VENDEDOR[serviceName]);
  // O vendedor envia pelo Hub do cliente: o token da Loop API não sai do gateway.
  if (serviceName === 'LoopHubMensageriaSP.doEnviarMensagem') return vendedor(CONTEXTO_WHATSAPP);
  if (Object.prototype.hasOwnProperty.call(PIX_NOTA_VENDEDOR, serviceName)) return PIX_NOTA_VENDEDOR[serviceName];
  return METODOS_VENDEDOR.has(serviceName) ? vendedor(CONTEXTO_ECOMMERCE) : undefined;
}
