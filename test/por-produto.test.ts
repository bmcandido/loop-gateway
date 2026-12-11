import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type DependenciasGateway, processar } from '../src/core/gateway.ts';
import { verificadorPorProduto } from '../src/core/licenca-app.ts';
import { ErroGateway } from '../src/core/tipos.ts';
import { motivoSankhya, vendedorPorEmail } from '../src/core/vendedor.ts';
import { regraDoServico } from '../src/core/servicos.ts';
import { LICENCA_TESTE, licencaDe } from './fixtures.ts';

const CNPJ = '36841880000176';
const CARRINHO = 'LoopEcommerceConsumidorAppSP.doConferirCarrinho';
const VISUAL = 'LoopPortalVisualSP.doConsultar';

function montar(produtosDaLicenca: string[]) {
  const chamadas: { servico: string; modulo: string }[] = [];
  const conferidos: (string | undefined)[] = [];
  const deps = {
    validador: { validar: async () => { throw new Error('sem token'); } },
    assinar: async () => { throw new Error('visitante não assina'); },
    licencaDoApp: async (_jws: unknown, produto?: string) => {
      if (!produtosDaLicenca.includes(produto ?? '')) throw new ErroGateway(403, 'LICENCA_INATIVA', 'x');
      return { cnpj: CNPJ };
    },
    licenca: async (_cnpj: string, produto?: string) => { conferidos.push(produto); },
    sankhya: () => ({
      async chamar(servico: string, modulo: string) {
        chamadas.push({ servico, modulo });
        return { status: '1', responseBody: { success: true } };
      },
    }),
  } as unknown as DependenciasGateway;
  return { deps, chamadas, conferidos };
}

const pedir = (serviceName: string, deps: DependenciasGateway) =>
  processar({ metodo: 'POST', caminho: '/servico', licenca: 'JWS', corpo: { serviceName, requestBody: {} } }, deps);

test('serviço do e-commerce vai ao contexto do add-on dele e exige o produto dele', async () => {
  const { deps, chamadas, conferidos } = montar(['LoopEcommerce']);
  assert.equal((await pedir(CARRINHO, deps)).status, 200);
  assert.deepEqual(chamadas, [{ servico: CARRINHO, modulo: 'loop-b2bb2c' }]);
  assert.deepEqual(conferidos, ['LoopEcommerce']);
});

test('serviço do portal continua no contexto e no produto do portal', async () => {
  const { deps, chamadas, conferidos } = montar(['LoopPortal']);
  assert.equal((await pedir(VISUAL, deps)).status, 200);
  assert.deepEqual(chamadas, [{ servico: VISUAL, modulo: 'loop-portal' }]);
  assert.deepEqual(conferidos, ['LoopPortal']);
});

test('licença de um produto não abre o outro', async () => {
  const soPortal = montar(['LoopPortal']);
  assert.equal((await pedir(CARRINHO, soPortal.deps)).status, 403);
  assert.equal(soPortal.chamadas.length, 0);
  const soEcommerce = montar(['LoopEcommerce']);
  assert.equal((await pedir(VISUAL, soEcommerce.deps)).status, 403);
  assert.equal(soEcommerce.chamadas.length, 0);
});

const FULANO = { uid: 'u1', email: 'vendedor@loja.com', origem: 'SUPABASE', emailVerificado: true };
const NATIVO = 'CACSP.incluirNota';

function comVendedor(ativo: boolean | null) {
  const m = montar(['LoopEcommerce']);
  m.deps.validador = { validar: async () => FULANO } as never;
  m.deps.vendedorAtivo = ativo === null ? undefined : async () => ativo;
  return m;
}
const logado = (serviceName: string, deps: DependenciasGateway, requestBody: Record<string, unknown> = {}) =>
  processar({ metodo: 'POST', caminho: '/servico', licenca: 'JWS', authorization: `Bearer ${'x'.repeat(30)}`, corpo: { serviceName, requestBody } }, deps);

test('sem login nada da força de vendas passa', async () => {
  const { deps, chamadas } = montar(['LoopEcommerce']);
  for (const s of [NATIVO, 'DbExplorerSP.executeQuery', 'LoopEcommerceConfigSP.doConsultar', 'LoopEcommerceConsultaProdutosSP.doConsultar']) {
    assert.equal((await pedir(s, deps)).status, 401);
  }
  assert.equal(chamadas.length, 0);
});

test('login sem vínculo de vendedor é recusado, e o vendedor entra no contexto certo', async () => {
  const fora = comVendedor(false);
  const r = await logado(NATIVO, fora.deps);
  assert.equal(r.status, 403);
  assert.equal((r.corpo as { codigoGateway: string }).codigoGateway, 'SEM_VINCULO_VENDEDOR');
  assert.equal(fora.chamadas.length, 0);
  assert.equal((await logado(NATIVO, comVendedor(null).deps)).status, 403);

  const dentro = comVendedor(true);
  assert.equal((await logado(NATIVO, dentro.deps)).status, 200);
  assert.equal((await logado('DbExplorerSP.executeQuery', dentro.deps, { sql: 'SELECT 1 FROM DUAL' })).status, 200);
  assert.deepEqual(dentro.chamadas, [
    { servico: NATIVO, modulo: 'mgecom' },
    { servico: 'DbExplorerSP.executeQuery', modulo: 'mge' },
  ]);
});

test('segredos, telas administrativas e serviços desconhecidos ficam fora até para o vendedor', async () => {
  const { deps, chamadas } = comVendedor(true);
  for (const s of [
    'LoopEcommerceIntegrationSecretsSP.doSalvar',
    'LoopEcommerceConfigSP.doSalvar',
    'LoopSupaBaseServiceSP.doConsultar',
    'ActionExecutorSP.executeJava',
    'LoopEcommerceUsersSP.do.Consultar',
    'LoopEcommerceUsersSP.doSalvarAcesso',
    'LoopEcommerceUsersSP.doEnviarRedefinicaoSenha',
    'LoopEcommerceQueryConfigSP.doSalvar',
    'LoopEcommerceBannersSP.doSalvar',
    'LoopEcommerceVitrinesSP.doSalvar',
    'LoopEcommerceGoogleMapsSP.doSalvar',
    'LoopEcommerceEmailSP.testarSmtp',
    'LoopEcommerceRelatoriosSP.doExcluir',
    'LoopEcommerceProdutosSP.doSalvar',
    'BaixaFinanceiroSP.baixarTitulo',
    'AdiantamentoEmprestimoSP.gerarAdiantamentoEmprestimo',
    'CACSP.excluirNotas',
    'CACSP.cancelarNota',
    'CRUDServiceProvider.loadRecords',
    'CRUDServiceProvider.loadView',
  ]) {
    assert.equal((await logado(s, deps)).status, 403, s);
  }
  assert.equal(chamadas.length, 0);
});

test('caixas fechados do PDV passam só com login de vendedor', async () => {
  const s = 'LoopEcommercePdvSP.doCaixasFechados';
  assert.equal((await logado(s, comVendedor(true).deps, { codEmp: 1 })).status, 200);
  assert.equal((await logado(s, comVendedor(false).deps, { codEmp: 1 })).status, 403);
  assert.equal((await pedir(s, montar(['LoopEcommerce']).deps)).status, 401);
});

test('cliente da venda do PDV (pesquisa e cadastro) passa só com login de vendedor', async () => {
  for (const s of ['LoopEcommercePdvSP.doPesquisarCliente', 'LoopEcommercePdvSP.doCadastrarCliente']) {
    assert.equal((await logado(s, comVendedor(true).deps, { codEmp: 1 })).status, 200, s);
    assert.equal((await logado(s, comVendedor(false).deps, { codEmp: 1 })).status, 403, s);
    assert.equal((await pedir(s, montar(['LoopEcommerce']).deps)).status, 401, s);
  }
});

test('substituição do operador do PDV passa só com login de vendedor', async () => {
  for (const s of ['LoopEcommercePdvSP.doOperadores', 'LoopEcommercePdvSP.doSubstituirCaixa']) {
    assert.equal((await logado(s, comVendedor(true).deps, { codEmp: 1 })).status, 200, s);
    assert.equal((await logado(s, comVendedor(false).deps, { codEmp: 1 })).status, 403, s);
  }
});

test('receber títulos do PDV passa só com login de vendedor', async () => {
  for (const s of ['LoopEcommercePdvSP.doRecContexto', 'LoopEcommercePdvSP.doRecTitulos', 'LoopEcommercePdvSP.doRecReceber',
    'LoopEcommercePdvSP.doRecLancamentos']) {
    assert.equal((await logado(s, comVendedor(true).deps, { codEmp: 1 })).status, 200, s);
    assert.equal((await logado(s, comVendedor(false).deps, { codEmp: 1 })).status, 403, s);
    assert.equal((await pedir(s, montar(['LoopEcommerce']).deps)).status, 401, s);
  }
});

test('TEF pela internet do PDV passa só com login de vendedor', async () => {
  for (const s of ['LoopEcommercePdvSP.doTefNuvemCobrar', 'LoopEcommercePdvSP.doTefNuvemStatus',
    'LoopEcommercePdvSP.doTefNuvemCancelar']) {
    assert.equal((await logado(s, comVendedor(true).deps, { codEmp: 1 })).status, 200, s);
    assert.equal((await logado(s, comVendedor(false).deps, { codEmp: 1 })).status, 403, s);
    assert.equal((await pedir(s, montar(['LoopEcommerce']).deps)).status, 401, s);
  }
});

test('afiliado: a área dele passa com login, sem ser vendedor, e nunca sem login', async () => {
  for (const m of ['doPerfil', 'doIncluirPedido', 'doMinhasVendas', 'doDetalheVenda', 'doMinhasNotas', 'doMeuFinanceiro',
    'doResumo', 'doRelatorio', 'doBoleto', 'doSalvarFoto', 'doDocumento',
    'doAvaliacoesPendentes', 'doAvaliacaoPedido', 'doAvaliarPedido',
    'doSacTipos', 'doSacs', 'doSacDetalhe', 'doAbrirSac', 'doResponderSac', 'doEncerrarSac', 'doSacAnexo',
    'doRegistrarPush', 'doRemoverPush', 'doPesquisasPendentes', 'doPesquisa', 'doResponderPesquisa']) {
    const s = `LoopEcommerceAfiliadoAppSP.${m}`;
    const fora = comVendedor(false);
    fora.deps.assinar = (async () => 'assinado') as never;
    assert.equal((await logado(s, fora.deps)).status, 200, s);
    assert.deepEqual(fora.chamadas, [{ servico: s, modulo: 'loop-b2bb2c' }]);
    assert.equal((await pedir(s, montar(['LoopEcommerce']).deps)).status, 401, s);
  }
  assert.equal(regraDoServico('LoopEcommerceAfiliadoAdminSP.doSalvar'), undefined);
});

test('catálogo e miniaturas sem vendedor só no contexto do afiliado', async () => {
  for (const s of ['LoopEcommerceConsultaProdutosSP.doConsultar', 'LoopEcommeceHelperControllerSP.doConsultarImagensProdutosLista']) {
    const status = async (corpo: Record<string, unknown>) => (await logado(s, comVendedor(false).deps, corpo)).status;
    assert.equal(await status({ contextoAfiliado: true, accessToken: 'jwt' }), 200, s);
    for (const corpo of [{}, { contextoAfiliado: 'true', accessToken: 'jwt' }, { contextoAfiliado: true }, { contextoAfiliado: true, accessToken: '' }]) {
      assert.equal(await status(corpo), 403, s + JSON.stringify(corpo));
    }
    assert.equal((await logado(s, comVendedor(true).deps)).status, 200, s);
    assert.equal((await pedir(s, montar(['LoopEcommerce']).deps)).status, 401, s);
  }
  assert.equal((await logado('ConsultaProdutosSP.consultaProdutos', comVendedor(false).deps, { contextoAfiliado: true, accessToken: 'jwt' })).status, 403);
});

test('cancelamentos do app passam só pelos serviços do Add-on, com login de vendedor', async () => {
  const metodos = ['LoopEcommercePdvSP.doVendasFiscais', 'LoopEcommercePdvSP.doCancelarVenda', 'LoopEcommerceFaturamentoVendedorSP.doCancelarPedido'];
  for (const s of metodos) {
    assert.equal((await logado(s, comVendedor(true).deps, { codEmp: 1 })).status, 200, s);
    assert.equal((await logado(s, comVendedor(false).deps, { codEmp: 1 })).status, 403, s);
    assert.equal((await pedir(s, montar(['LoopEcommerce']).deps)).status, 401, s);
  }
  for (const s of ['CACSP.cancelarNota', 'ServicosNfeSP.consultarSituacaoDaNota']) {
    assert.equal((await logado(s, comVendedor(true).deps)).status, 403, s);
  }
});

test('a senha de SMTP não volta na configuração do vendedor', async () => {
  const { deps } = comVendedor(true);
  deps.sankhya = () => ({
    async chamar() {
      return { status: '1', responseBody: { data: { codEmp: 1, smtpPass: 'x', loopChaveCliente: 'y' } } };
    },
  }) as never;
  const r = await logado('LoopEcommerceConfigSP.doConsultar', deps);
  assert.deepEqual((r.corpo as { responseBody: unknown }).responseBody, { data: { codEmp: 1 } });
});

test('visitante não alcança catálogo e imagens, e lê os dados públicos da loja', async () => {
  const { deps, chamadas } = montar(['LoopEcommerce']);
  for (const s of ['LoopEcommerceConsultaProdutosSP.doConsultar', 'LoopEcommeceHelperControllerSP.doConsultarImagensProduto', 'LoopEcommeceHelperControllerSP.doConsultarImagensProdutosLista']) {
    assert.equal((await pedir(s, deps)).status, 401);
  }
  assert.equal(chamadas.length, 0);
  assert.equal((await pedir('LoopEcommerceConfigSP.doLojaPublica', deps)).status, 200);
});

test('consulta do vendedor: resultado por e-mail, com cache, e falha não vira "não é vendedor"', async () => {
  let consultas = 0;
  let resposta: unknown = { status: '1', responseBody: { rows: [[1]] } };
  const consulta = vendedorPorEmail(() => ({ chamar: async () => { consultas++; return resposta; } }) as never);
  assert.equal(await consulta(CNPJ, 'a@b.com'), true);
  assert.equal(await consulta(CNPJ, 'A@B.COM '), true);
  assert.equal(consultas, 1);
  assert.equal(await consulta(CNPJ, "x'or'1@b.com"), false);
  // "ı" e "ſ" viram "I" e "S" em maiúsculas: domínio parecido não casa com o verdadeiro.
  assert.equal(await consulta(CNPJ, 'vendedor@l\u0131nk.com'), false);
  assert.equal(await consulta(CNPJ, 'vendedor@\u017Fite.com'), false);
  assert.equal(consultas, 1);
  resposta = { status: '1', responseBody: { rows: [] } };
  assert.equal(await consulta(CNPJ, 'c@d.com'), false);
  resposta = { status: '0' };
  await assert.rejects(consulta(CNPJ, 'e@f.com'));
});

test('verificador real: confere o JWS contra o produto do serviço', async () => {
  const verificar = verificadorPorProduto([LICENCA_TESTE]);
  const ecommerce = licencaDe(CNPJ, [{ active: true, produto_id: '5c2a1fe8-aab1-42c3-aa8e-c1e93cd6b6a2' }]);
  assert.deepEqual(await verificar(ecommerce, 'LoopEcommerce'), { cnpj: CNPJ });
  await assert.rejects(verificar(ecommerce, 'LoopPortal'), (e: ErroGateway) => e.codigo === 'LICENCA_INATIVA');
  await assert.rejects(verificar(ecommerce), (e: ErroGateway) => e.codigo === 'LICENCA_INATIVA');
});

test('SQL recusado e gravação fora das entidades do app não chegam ao Sankhya', async () => {
  const { deps, chamadas } = comVendedor(true);
  const eventos: { codigo?: string; detalhe?: string }[] = [];
  deps.registrar = (ev) => eventos.push(ev);
  const r = await logado('DbExplorerSP.executeQuery', deps, { sql: 'SELECT SMTPPASS FROM LOOPB2BB2CCONFIG' });
  assert.equal(r.status, 403);
  assert.equal(eventos[0].codigo, 'CONSULTA_RECUSADA');
  assert.equal(eventos[0].detalhe, 'coluna SMTPPASS');
  assert.equal((await logado('DatasetSP.save', deps, { entityName: 'TSIUSU' })).status, 403);
  assert.equal((await logado('DatasetSP.removeRecord', deps, { entityName: 'CabecalhoNota' })).status, 403);
  assert.equal((await logado('CRUDServiceProvider.saveRecord', deps, { dataSet: { rootEntity: 'TGFPAR' } })).status, 403);
  assert.equal(chamadas.length, 0);

  assert.equal((await logado('DatasetSP.save', deps, { entityName: 'CabecalhoNota' })).status, 200);
  assert.equal((await logado('DatasetSP.removeRecord', deps, { entityName: 'LOOPB2BB2CVISITA' })).status, 200);
  assert.equal((await logado('CRUDServiceProvider.saveRecord', deps, { dataSet: { rootEntity: 'LOOPB2BB2CVISITA' } })).status, 200);
  assert.equal(chamadas.length, 3);
});

test('envio de WhatsApp do vendedor vai ao Hub do cliente; métodos antigos saem da lista', () => {
  const regra = regraDoServico('LoopHubMensageriaSP.doEnviarMensagem');
  assert.equal(regra?.modulo, 'loop-whatsapp');
  assert.equal(regra?.acesso, 'VENDEDOR');
  assert.equal(regraDoServico('LoopHubMensageriaSP.registrarEnvioExterno'), undefined);
  assert.equal(regraDoServico('LoopHubMensageriaSP.doReenviarMensagem'), undefined);
});

test('página do Link é pública, no contexto do Add-on, e só com token no formato certo', () => {
  for (const servico of [
    'LoopPaymentLinkPublicoSP.doAbrirLink',
    'LoopPaymentLinkPublicoSP.doConsultar',
    'LoopSecurePaymentSP.doConsultarModo',
    'LoopSecurePaymentSP.doProcessar',
    'LoopSecurePaymentSP.doConsultarStatusPix',
    'LoopSecurePaymentSP.doConsultarImagensPedido',
  ]) {
    const regra = regraDoServico(servico);
    assert.equal(regra?.acesso, 'PUBLICO');
    assert.equal(regra?.modulo, 'loop-link-pagamento');
    assert.equal(regra?.produto, 'LoopPaymentLink');
    assert.equal(regra?.conferir?.({ token: 'AbCdEfGhIjKlMnOpQrStUv' }), null);
    assert.ok(regra?.conferir?.({ token: 'curto' }));
    assert.ok(regra?.conferir?.({ token: "' OR 1=1 --aaaaaaaaaaaa" }));
    assert.ok(regra?.conferir?.({}));
  }
  assert.equal(regraDoServico('LoopPaymentLinkPublicoSP.outroServico'), undefined);
  assert.equal(regraDoServico('LoopSecurePaymentSP.doGerarChave'), undefined);
});

const ABRIR_LINK = 'LoopPaymentLinkPublicoSP.doAbrirLink';
const pedirLink = (token: string, deps: DependenciasGateway) =>
  processar({ metodo: 'POST', caminho: '/servico', licenca: 'JWS', corpo: { serviceName: ABRIR_LINK, requestBody: { token } } }, deps);

test('página do Link vai ao Add-on dele; licença de outro produto e token inválido não chegam ao Sankhya', async () => {
  const comLink = montar(['LoopPaymentLink']);
  assert.equal((await pedirLink('AbCdEfGhIjKlMnOpQrStUv', comLink.deps)).status, 200);
  assert.deepEqual(comLink.chamadas, [{ servico: ABRIR_LINK, modulo: 'loop-link-pagamento' }]);
  assert.deepEqual(comLink.conferidos, ['LoopPaymentLink']);

  const soPortal = montar(['LoopPortal']);
  assert.equal((await pedirLink('AbCdEfGhIjKlMnOpQrStUv', soPortal.deps)).status, 403);
  assert.equal(soPortal.chamadas.length, 0);

  const tokenRuim = montar(['LoopPaymentLink']);
  assert.equal((await pedirLink('12345678901234&OP=CIELO', tokenRuim.deps)).status, 403);
  assert.equal(tokenRuim.chamadas.length, 0);
});

test('ícone do Link vem do Add-on dele, sem exigir token de link', () => {
  const regra = regraDoServico('LoopPaymentLinkPublicoSP.doIcone');
  assert.equal(regra?.modulo, 'loop-link-pagamento');
  assert.equal(regra?.produto, 'LoopPaymentLink');
  assert.equal(regra?.conferir, undefined);
});


test('M18: consultar e simular impostos do pedido passam só para o vendedor logado, no contexto do Add-on', async () => {
  for (const s of ['LoopEcommerceTributosPedidoSP.doConsultar', 'LoopEcommerceTributosPedidoSP.doSimular']) {
    const regra = regraDoServico(s);
    assert.ok(regra, s);
    assert.equal(regra?.acesso, regraDoServico('LoopEcommerceLiberacoesSP.doMinhas')?.acesso, s);
    assert.equal(regra?.modulo, regraDoServico('LoopEcommerceLiberacoesSP.doMinhas')?.modulo, s);
  }
  assert.equal(regraDoServico('LoopEcommerceTributosPedidoSP.doExcluir'), undefined);
  const { deps, chamadas } = montar(['LoopEcommerce']);
  assert.equal((await pedir('LoopEcommerceTributosPedidoSP.doSimular', deps)).status, 401);
  assert.equal(chamadas.length, 0);
  const dentro = comVendedor(true);
  assert.equal((await logado('LoopEcommerceTributosPedidoSP.doSimular', dentro.deps, { codEmp: 1, anos: [2026] })).status, 200);
});

test('conferência do vendedor: chamadas juntas dividem a consulta e falha passageira tenta de novo', async () => {
  let consultas = 0;
  const respostas: unknown[] = [{ status: '0', statusMessage: 'falha passageira' }, { status: '1', responseBody: { rows: [[1]] } }];
  const consulta = vendedorPorEmail(() => ({
    chamar: async () => { consultas++; await new Promise((r) => setTimeout(r, 5)); return respostas.shift() ?? { status: '1', responseBody: { rows: [[1]] } }; },
  }) as never);
  const juntas = await Promise.all([consulta(CNPJ, 'v@b.com'), consulta(CNPJ, 'v@b.com'), consulta(CNPJ, 'V@B.COM')]);
  assert.deepEqual(juntas, [true, true, true]);
  assert.equal(consultas, 2, 'uma consulta compartilhada, com uma nova tentativa');
});

test('conferência do vendedor: erro do Sankhya vai para o log sem e-mail nem trecho do SQL', async () => {
  const consulta = vendedorPorEmail(() => ({
    chamar: async () => ({ status: '0', statusMessage: "ORA-00904: \"US\".\"EMAIL\": invalid identifier WHERE 'FULANO@X.COM' IN" }),
  }) as never);
  await assert.rejects(consulta(CNPJ, 'fulano@x.com'), (e: ErroGateway) => {
    assert.equal(e.codigo, 'VENDEDOR_INDISPONIVEL');
    assert.match(e.detalhe ?? '', /ORA-00904/);
    assert.doesNotMatch(e.detalhe ?? '', /FULANO|fulano/i);
    return true;
  });
  assert.equal(motivoSankhya({ status: '3' }), 'status 3');
});

test('E6: Pix por nota vai ao Add-on do Link, só para o vendedor logado e com o corpo no formato', async () => {
  const corpos: Record<string, Record<string, unknown>> = {
    'LoopPixNotaSP.doCriarPixNota': { codEmp: 1, nunota: '123', idLocal: 'app-pix-0001' },
    'LoopPixNotaSP.doStatusPixNota': { codEmp: '1', nunota: 123, txid: 'LP0000000012320261120101010' },
  };
  for (const [servico, corpo] of Object.entries(corpos)) {
    const regra = regraDoServico(servico);
    assert.equal(regra?.acesso, 'VENDEDOR', servico);
    assert.equal(regra?.modulo, 'loop-link-pagamento', servico);
    assert.equal(regra?.conferir?.(corpo), null, servico);
    assert.ok(regra?.conferir?.({ ...corpo, codEmp: '1 OR 1=1' }), servico);
    assert.ok(regra?.conferir?.({ ...corpo, nunota: 12345678901 }), servico);
    assert.ok(regra?.conferir?.({ ...corpo, nunota: undefined }), servico);
  }
  const criar = regraDoServico('LoopPixNotaSP.doCriarPixNota');
  assert.ok(criar?.conferir?.({ codEmp: 1, nunota: 1, idLocal: 'curto' }));
  const status = regraDoServico('LoopPixNotaSP.doStatusPixNota');
  assert.ok(status?.conferir?.({ codEmp: 1, nunota: 1, txid: "LP' OR 1=1 --" }));
  assert.equal(regraDoServico('LoopPixNotaSP.doBaixar'), undefined);

  const { deps, chamadas } = montar(['LoopEcommerce']);
  assert.equal((await pedir('LoopPixNotaSP.doCriarPixNota', deps)).status, 401);
  assert.equal(chamadas.length, 0);
  const fora = comVendedor(false);
  assert.equal((await logado('LoopPixNotaSP.doCriarPixNota', fora.deps, corpos['LoopPixNotaSP.doCriarPixNota'])).status, 403);
  assert.equal(fora.chamadas.length, 0);
  const dentro = comVendedor(true);
  assert.equal((await logado('LoopPixNotaSP.doCriarPixNota', dentro.deps, { codEmp: 1, nunota: 1, idLocal: 'x' })).status, 403);
  assert.equal(dentro.chamadas.length, 0);
  assert.equal((await logado('LoopPixNotaSP.doCriarPixNota', dentro.deps, corpos['LoopPixNotaSP.doCriarPixNota'])).status, 200);
  assert.deepEqual(dentro.chamadas, [{ servico: 'LoopPixNotaSP.doCriarPixNota', modulo: 'loop-link-pagamento' }]);
});

test('Link no fim da venda: só o vendedor logado, empresa e pedido numéricos, no Add-on do Link', async () => {
  const regra = regraDoServico('LoopPaymentLinkAppSP.doGerarLinkPedido');
  assert.equal(regra?.acesso, 'VENDEDOR');
  assert.equal(regra?.modulo, 'loop-link-pagamento');
  assert.equal(regra?.conferir?.({ codEmp: 57, nunota: '2179984' }), null);
  assert.ok(regra?.conferir?.({ codEmp: '1 OR 1=1', nunota: 1 }));
  assert.ok(regra?.conferir?.({ codEmp: 1 }));
  assert.equal(regraDoServico('LoopPaymentLinkAppSP.doGerarLinkVenda'), undefined);

  const { deps, chamadas } = montar(['LoopEcommerce']);
  assert.equal((await pedir('LoopPaymentLinkAppSP.doGerarLinkPedido', deps)).status, 401);
  assert.equal(chamadas.length, 0);
  const dentro = comVendedor(true);
  assert.equal((await logado('LoopPaymentLinkAppSP.doGerarLinkPedido', dentro.deps, { codEmp: 1, nunota: 10 })).status, 200);
  assert.deepEqual(dentro.chamadas, [{ servico: 'LoopPaymentLinkAppSP.doGerarLinkPedido', modulo: 'loop-link-pagamento' }]);
});

test('Venda de balcão: só os métodos do contrato, para o usuário do app logado, no Add-on do e-commerce', async () => {
  const metodos = ['doContexto', 'doProdutos', 'doImagemProduto', 'doComandas', 'doVendasDia', 'doResumoDia', 'doFechamentoComissao', 'doAbrir', 'doDetalhe', 'doLancar',
    'doCliente', 'doCancelarItem', 'doCancelar', 'doFinalizar', 'doImprimirConta', 'doTrocarComanda', 'doJuntar', 'doMoverItens',
    'doPedirConta', 'doReabrir', 'doTaxa', 'doPendencias', 'doResponderEntrada', 'doResponderPedido', 'doAtenderChamado',
    'doNovoCodigo', 'doRemoverPessoa', 'doSetores', 'doPreparo', 'doPreparoSituacao', 'doEnviarPreparo'].map((m) => `LoopEcommerceBalcaoSP.${m}`);
  for (const s of metodos) {
    assert.equal(regraDoServico(s)?.acesso, 'VENDEDOR', s);
    assert.equal(regraDoServico(s)?.modulo, 'loop-b2bb2c', s);
  }
  // O cadastro e os QR Codes das comandas são da tela do Sankhya, não do app.
  for (const s of ['LoopEcommerceBalcaoSP.doExcluir', 'LoopEcommercePdvGestaoSP.doSalvarComanda', 'LoopEcommercePdvGestaoSP.doQrComandas',
    'LoopEcommercePdvGestaoSP.doSalvarSetorPreparo']) {
    assert.equal(regraDoServico(s), undefined, s);
  }
  const { deps, chamadas } = montar(['LoopEcommerce']);
  assert.equal((await pedir(metodos[0], deps)).status, 401);
  assert.equal(chamadas.length, 0);
  const fora = comVendedor(false);
  assert.equal((await logado(metodos[0], fora.deps, { codEmp: 1 })).status, 403);
  assert.equal(fora.chamadas.length, 0);
  const dentro = comVendedor(true);
  assert.equal((await logado('LoopEcommerceBalcaoSP.doLancar', dentro.deps, { codEmp: 1, idVenda: 1 })).status, 200);
  assert.deepEqual(dentro.chamadas, [{ servico: 'LoopEcommerceBalcaoSP.doLancar', modulo: 'loop-b2bb2c' }]);
});

test('cliente na mesa é público e só passa com token ou sessão no formato certo', async () => {
  const token = 'ABCDEFGHJKLMNPQRSTUVWXYZ23';
  const sessao = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';
  const por = { token: ['doMesa', 'doEntrar'], sessao: ['doSituacao', 'doCardapio', 'doImagem', 'doPedir', 'doDados', 'doChamar'] };
  for (const [campo, metodos] of Object.entries(por)) {
    for (const m of metodos) {
      const regra = regraDoServico(`LoopEcommerceComandaSP.${m}`);
      assert.equal(regra?.acesso, 'PUBLICO', m);
      assert.equal(regra?.modulo, 'loop-b2bb2c', m);
      assert.equal(regra?.produto, 'LoopEcommerce', m);
      assert.equal(regra?.conferir?.({ [campo]: campo === 'token' ? token : sessao }), null, m);
      // Token não serve de sessão, nem o contrário; lista e objeto não passam por texto.
      for (const ruim of [campo === 'token' ? sessao : token, '', "' OR 1=1 --aaaaaaaaaaaa", 'a'.repeat(65), [token], { a: 1 }, null, undefined]) {
        const motivo = regra?.conferir?.({ [campo]: ruim });
        assert.ok(motivo, `${m} ${JSON.stringify(ruim)}`);
        // O motivo vai para o log: nunca leva o valor recebido.
        if (typeof ruim === 'string' && ruim) assert.ok(!motivo.includes(ruim));
      }
    }
  }
  assert.equal(regraDoServico('LoopEcommerceComandaSP.doOutro'), undefined);

  const chamar = (metodo: string, corpo: Record<string, unknown>, deps: DependenciasGateway) => processar(
    { metodo: 'POST', caminho: '/servico', licenca: 'JWS', corpo: { serviceName: `LoopEcommerceComandaSP.${metodo}`, requestBody: corpo } }, deps);
  const dentro = montar(['LoopEcommerce']);
  assert.equal((await chamar('doMesa', { token }, dentro.deps)).status, 200);
  assert.deepEqual(dentro.chamadas, [{ servico: 'LoopEcommerceComandaSP.doMesa', modulo: 'loop-b2bb2c' }]);
  assert.equal((await chamar('doPedir', { sessao: 'curta' }, dentro.deps)).status, 403);
  assert.equal(dentro.chamadas.length, 1);
  const semLicenca = montar(['LoopPortal']);
  assert.equal((await chamar('doMesa', { token }, semLicenca.deps)).status, 403);
  assert.equal(semLicenca.chamadas.length, 0);
});

test('pesquisa de pós-venda do cliente é pública e só passa com token no formato certo', () => {
  const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';
  for (const m of ['doPesquisa', 'doResponder']) {
    const regra = regraDoServico(`LoopEcommercePesquisaSP.${m}`);
    assert.equal(regra?.acesso, 'PUBLICO', m);
    assert.equal(regra?.produto, 'LoopEcommerce', m);
    assert.equal(regra?.conferir?.({ token }), null, m);
    for (const ruim of ['', 'curto', token + 'x', "' OR 1=1 --aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", [token], null, undefined]) {
      const motivo = regra?.conferir?.({ token: ruim });
      assert.ok(motivo, `${m} ${JSON.stringify(ruim)}`);
      if (typeof ruim === 'string' && ruim) assert.ok(!motivo.includes(ruim));
    }
  }
  assert.equal(regraDoServico('LoopEcommercePesquisaSP.doListar'), undefined);
  assert.equal(regraDoServico('LoopEcommercePosVendaSP.doModelos'), undefined);
});

test('SAC do afiliado: gestor no app como vendedor logado; tela da equipe nunca pelo gateway', async () => {
  for (const m of ['doContadores', 'doSacs', 'doSacDetalhe', 'doResponderSac', 'doAlterarSac', 'doSacAnexo']) {
    const s = `LoopEcommerceSacAppSP.${m}`;
    assert.equal(regraDoServico(s)?.acesso, regraDoServico('LoopEcommerceLiberacoesSP.doDecidir')?.acesso, s);
    assert.equal(regraDoServico(s)?.modulo, regraDoServico('LoopEcommerceLiberacoesSP.doDecidir')?.modulo, s);
    assert.equal((await pedir(s, montar(['LoopEcommerce']).deps)).status, 401, s);
  }
  for (const m of ['doListar', 'doDetalhe', 'doResponder', 'doAlterar', 'doTipos', 'doSalvarTipo', 'doConfig', 'doSalvarConfig']) {
    assert.equal(regraDoServico(`LoopEcommerceSacSP.${m}`), undefined, m);
  }
});
