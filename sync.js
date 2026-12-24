// Para fixar a nuvem no código, preencha url E chave (16 a 40 letras minúsculas ou números).
const NUVEM_PADRAO = { url: '', chave: '', modo: 'sse', intervalo: 3000 };
const VALIDADE = 12 * 60 * 60 * 1000;
const RE_CHAVE = /^[a-z0-9]{16,40}$/;
const ROTULO_STATUS = { local: 'Só neste aparelho', conectando: 'Conectando…', online: 'Nuvem conectada', offline: 'Sem conexão, tentando' };

export const PERFIS = {
  clinica: { nome: 'Clínica / Hospital', exemplo: 'Ex.: Consultório 3', ajustes: { velocidade: 0.9, mascara: 'inicial', preaviso: 'ding', repeticao: 0, contraste: false, repetirDestino: false } },
  olhos: { nome: 'Hospital de Olhos', exemplo: 'Ex.: Sala de Exames 2', ajustes: { velocidade: 0.85, mascara: 'inicial', preaviso: 'ding', repeticao: 30, contraste: true, repetirDestino: true } },
  balcao: { nome: 'Balcão / Pedido', exemplo: 'Ex.: Balcão 2', ajustes: { velocidade: 0.9, mascara: 'nenhuma', preaviso: 'pulso', repeticao: 0, contraste: false, repetirDestino: false } }
};

const CONFIG_PADRAO = { perfil: 'clinica', voz: 'feminina', velocidade: 0.9, preaviso: 'ding', repeticao: 0, contraste: false, contador: false, mascara: 'inicial', mascaraNaFala: true, repetirDestino: false };

const ler = (k, padrao) => {
  try {
    const v = JSON.parse(localStorage.getItem(k));
    return v === null ? padrao : v;
  } catch (e) {
    return padrao;
  }
};
const gravar = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn(e); }
};
const aleatorio = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
const limpar = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const novoId = () => Date.now().toString(36) + aleatorio(4);
const urlValida = u => /^https:\/\/[a-z0-9.-]+\.(firebaseio\.com|firebasedatabase\.app)$/.test(u);

export const normalizarUnidade = v => {
  const t = String(v || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
  return /^\d+$/.test(t) ? 'KUMI-' + t : t;
};
export const gerarUnidade = () => 'KUMI-' + (100 + Math.floor(Math.random() * 900));

const endereco = new URL(location.href);
export const unidade = normalizarUnidade(endereco.searchParams.get('unidade')) || ler('kumi:unidade', '') || gerarUnidade();
gravar('kumi:unidade', unidade);

const pareamento = new URLSearchParams(endereco.hash.slice(1));
if (urlValida(pareamento.get('nuvem') || '') && RE_CHAVE.test(pareamento.get('chave') || '')) {
  gravar('kumi:nuvem', { url: pareamento.get('nuvem'), chave: pareamento.get('chave') });
}

const CHAVE_ESTADO = 'kumi:estado:' + unidade;
const CHAVE_PENDENTES = 'kumi:pendentes:' + unidade;
const ouvintes = [];
const ouvintesStatus = [];
const canal = 'BroadcastChannel' in window ? new BroadcastChannel('kumisora-' + unidade) : null;
let estado = { itens: {}, config: {} };
let status = 'local';
let enviando = false;
let puxando = false;
let puxarDeNovo = false;
let jaPuxou = false;
let conectado = false;

function carregar() {
  const e = ler(CHAVE_ESTADO, null) || estado;
  return { itens: e.itens || {}, config: e.config || {} };
}

function podar(e) {
  const limite = Date.now() - VALIDADE;
  Object.keys(e.itens).forEach(id => {
    if (e.itens[id].atualizado < limite) delete e.itens[id];
  });
}

export function obterNuvem() {
  const salvo = ler('kumi:nuvem', {});
  const n = Object.assign({}, NUVEM_PADRAO, salvo);
  if (!n.chave) {
    n.chave = aleatorio(20);
    gravar('kumi:nuvem', Object.assign({}, salvo, { chave: n.chave }));
  }
  return n;
}

function marcarPendentes(caminhos) {
  if (!obterNuvem().url || !caminhos.length) return;
  gravar(CHAVE_PENDENTES, Array.from(new Set(ler(CHAVE_PENDENTES, []).concat(caminhos))));
}

const avisar = inicial => ouvintes.forEach(fn => fn(listar(), inicial));

function mudarStatus(novo) {
  status = novo;
  ouvintesStatus.forEach(fn => fn(status, ROTULO_STATUS[status]));
}

function tocarData(alvo) {
  alvo.atualizado = Math.max(Date.now(), (alvo.atualizado || 0) + 1);
}

function alterar(fn) {
  estado = carregar();
  const caminhos = fn(estado);
  podar(estado);
  gravar(CHAVE_ESTADO, estado);
  marcarPendentes(caminhos);
  avisar(false);
  if (canal) canal.postMessage(1);
  enviar();
}

export const listar = () => Object.values(carregar().itens);
export const buscar = id => carregar().itens[id];
export const obterConfig = () => Object.assign({}, CONFIG_PADRAO, carregar().config, { vozURI: ler('kumi:vozURI', '') });

export function salvarConfig(parcial) {
  const resto = Object.assign({}, parcial);
  if (resto.vozURI !== undefined) gravar('kumi:vozURI', resto.vozURI);
  delete resto.vozURI;
  alterar(e => {
    if (!Object.keys(resto).length) return [];
    e.config = Object.assign({}, e.config, resto);
    tocarData(e.config);
    return ['config'];
  });
}

export const aplicarPerfil = p => salvarConfig(Object.assign({ perfil: p }, PERFIS[p].ajustes));

function marcarChamada(i) {
  i.status = 'chamando';
  i.chamadoEm = Date.now();
  i.primeira = i.primeira || i.chamadoEm;
  i.chamada = novoId();
}

export function adicionar(dados, chamarAgora) {
  const item = {
    id: novoId(),
    nome: limpar(dados.nome, 60),
    senha: limpar(dados.senha, 12),
    destino: limpar(dados.destino, 40),
    prioridade: dados.prioridade === true,
    status: 'aguardando',
    criado: Date.now(),
    chamadoEm: 0,
    primeira: 0,
    chamada: ''
  };
  if (!item.nome && !item.senha) return null;
  if (chamarAgora) marcarChamada(item);
  alterar(e => {
    tocarData(item);
    e.itens[item.id] = item;
    return ['itens/' + item.id];
  });
  return item;
}

function editar(id, fn) {
  alterar(e => {
    const item = e.itens[id];
    if (!item) return [];
    fn(item);
    tocarData(item);
    return ['itens/' + id];
  });
}

export const chamar = (id, destino) => editar(id, i => {
  i.destino = i.destino || limpar(destino, 40);
  marcarChamada(i);
});
export const encerrar = (id, novoStatus) => editar(id, i => { i.status = novoStatus; });

export function mascarar(nome, tipo) {
  const limpo = String(nome || '').trim();
  const partes = limpo.split(/\s+/);
  if (tipo === 'nenhuma' || partes.length < 2) return limpo;
  if (tipo === 'primeiro') return partes[0];
  return partes[0] + ' ' + partes[partes.length - 1].charAt(0).toUpperCase() + '.';
}

export function textoFila() {
  const itens = listar();
  const aguardando = itens.filter(i => i.status === 'aguardando').length;
  if (!aguardando) return 'Ninguém aguardando na fila';
  const horarios = itens.map(i => i.primeira).filter(Boolean).sort((a, b) => a - b).slice(-9);
  const intervalos = horarios.slice(1).map((h, n) => h - horarios[n]).filter(d => d < 90 * 60000);
  const base = aguardando + (aguardando === 1 ? ' pessoa na fila' : ' pessoas na fila');
  if (intervalos.length < 2) return base + ' · calculando a espera';
  const media = intervalos.reduce((a, b) => a + b, 0) / intervalos.length;
  return base + ' · espera estimada: ' + Math.max(1, Math.round(aguardando * media / 60000)) + ' min';
}

export const linkPara = pagina => pagina + '?unidade=' + unidade;

export function linkPareado(pagina) {
  const n = obterNuvem();
  const u = new URL(linkPara(pagina), location.href);
  if (n.url) u.hash = new URLSearchParams({ nuvem: n.url, chave: n.chave }).toString();
  return u.href;
}

export function salvarNuvem({ url, chave, modo }) {
  const atual = obterNuvem();
  const limpa = limpar(url, 200).replace(/\/+$/, '');
  if (limpa && !urlValida(limpa)) return false;
  if (chave && !RE_CHAVE.test(chave)) return false;
  gravar('kumi:nuvem', { url: limpa, chave: chave || atual.chave, modo: modo || atual.modo });
  const e = carregar();
  marcarPendentes(Object.keys(e.itens).map(id => 'itens/' + id).concat(e.config.atualizado ? ['config'] : []));
  return true;
}

const base = n => n.url + '/unidades/' + unidade + '_' + n.chave;

async function pedir(url, opcoes) {
  const controle = new AbortController();
  const limite = setTimeout(() => controle.abort(), 8000);
  try {
    const r = await fetch(url, Object.assign({ cache: 'no-store', signal: controle.signal }, opcoes));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(limite);
  }
}

const valorEm = caminho => {
  const e = carregar();
  return caminho === 'config' ? e.config : e.itens[caminho.slice(6)] || null;
};

async function enviar() {
  const n = obterNuvem();
  if (!n.url || enviando) return;
  enviando = true;
  try {
    let pendentes = ler(CHAVE_PENDENTES, []);
    while (pendentes.length) {
      const caminho = pendentes[0];
      const corpo = JSON.stringify(valorEm(caminho));
      await pedir(base(n) + '/' + caminho + '.json', { method: 'PUT', body: corpo });
      pendentes = ler(CHAVE_PENDENTES, []).filter(c => c !== caminho);
      if (JSON.stringify(valorEm(caminho)) !== corpo) pendentes.push(caminho);
      gravar(CHAVE_PENDENTES, pendentes);
      mudarStatus('online');
    }
  } catch (e) {
    mudarStatus('offline');
  }
  enviando = false;
}

function mesclar(remoto) {
  estado = carregar();
  podar(estado);
  const limite = Date.now() - VALIDADE;
  const vencidos = [];
  let mudou = false;
  Object.keys(remoto.itens || {}).forEach(id => {
    const novo = remoto.itens[id];
    const atual = estado.itens[id];
    if (novo.atualizado < limite) return vencidos.push('itens/' + id);
    if (!atual || novo.atualizado > atual.atualizado) {
      estado.itens[id] = novo;
      mudou = true;
    }
  });
  if (remoto.config && (remoto.config.atualizado || 0) > (estado.config.atualizado || 0)) {
    estado.config = remoto.config;
    mudou = true;
  }
  gravar(CHAVE_ESTADO, estado);
  marcarPendentes(vencidos);
  return mudou;
}

async function puxar() {
  const n = obterNuvem();
  if (!n.url) return;
  if (puxando) {
    puxarDeNovo = true;
    return;
  }
  puxando = true;
  try {
    const remoto = await pedir(base(n) + '.json') || {};
    const inicial = !jaPuxou;
    jaPuxou = true;
    mudarStatus('online');
    if (mesclar(remoto)) {
      avisar(inicial);
      if (canal) canal.postMessage(1);
    }
    enviar();
  } catch (e) {
    mudarStatus('offline');
  }
  puxando = false;
  if (puxarDeNovo) {
    puxarDeNovo = false;
    puxar();
  }
}

export function conectar() {
  const n = obterNuvem();
  if (conectado || !n.url) return;
  conectado = true;
  mudarStatus('conectando');
  let fonte = null;
  if (n.modo === 'sse' && window.EventSource) {
    fonte = new EventSource(base(n) + '.json');
    fonte.addEventListener('put', puxar);
    fonte.addEventListener('patch', puxar);
  }
  let ultima = Date.now();
  setInterval(() => {
    const aoVivo = fonte && fonte.readyState === 1;
    if (Date.now() - ultima < (aoVivo ? 20000 : n.intervalo)) return;
    ultima = Date.now();
    puxar();
  }, 1000);
  addEventListener('online', puxar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) puxar(); });
  puxar();
}

export function ouvir(fn) {
  ouvintes.push(fn);
  fn(listar(), true);
}

export function aoMudarStatus(fn) {
  ouvintesStatus.push(fn);
  fn(status, ROTULO_STATUS[status]);
}

export function receberPayloadExterno(json) {
  let d;
  try {
    d = typeof json === 'string' ? JSON.parse(json) : json;
  } catch (e) {
    return { ok: false, erro: 'JSON inválido.' };
  }
  if (!d || normalizarUnidade(d.unidade) !== unidade) return { ok: false, erro: 'Unidade diferente da deste aparelho.' };
  if (d.chave_api !== obterNuvem().chave) return { ok: false, erro: 'Chave da unidade inválida.' };
  const item = adicionar(d, true);
  return item ? { ok: true, id: item.id } : { ok: false, erro: 'Informe nome ou senha.' };
}

function recarregar() {
  estado = carregar();
  avisar(false);
}
addEventListener('storage', e => { if (e.key === CHAVE_ESTADO) recarregar(); });
if (canal) canal.onmessage = recarregar;