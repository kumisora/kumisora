import { mascarar } from './sync.js';

const sintese = window.speechSynthesis || null;
const FEM = /francisca|luciana|fernanda|maria|vit[oó]ria|camila|helena/i;
const MASC = /ant[oô]nio|daniel|felipe|ricardo|thiago|marcos|reed/i;
const BR = /^pt[-_]br/i;
const espera = ms => new Promise(ok => setTimeout(ok, ms));
const fila = [];
let ctx = null;
let liberado = false;
let rodando = false;
let emUso = null;

export const temVoz = () => !!sintese;
export const audioLiberado = () => liberado;
export const audioOcupado = () => rodando || fila.length > 0;

export function vozesPt() {
  if (!sintese) return [];
  const ordem = v => (BR.test(v.lang) ? 0 : 1);
  return sintese.getVoices().filter(v => /^pt/i.test(v.lang)).sort((a, b) => ordem(a) - ordem(b));
}

export function aoMudarVozes(fn) {
  if (!sintese) return;
  if (sintese.addEventListener) sintese.addEventListener('voiceschanged', fn);
  else sintese.onvoiceschanged = fn;
}

if (sintese) {
  sintese.getVoices();
  aoMudarVozes(() => sintese.getVoices());
}

function escolherVoz(config) {
  const todas = vozesPt();
  const masculino = config.voz === 'masculina';
  const especifica = todas.find(v => v.voiceURI === config.vozURI);
  if (especifica) return { voz: especifica, tom: todas.length > 1 ? 1 : masculino ? 0.78 : 1.06 };
  const brasil = todas.filter(v => BR.test(v.lang));
  const lista = brasil.length ? brasil : todas;
  const feminina = lista.find(v => FEM.test(v.name));
  if (masculino) {
    const nomeada = lista.find(v => MASC.test(v.name));
    if (nomeada) return { voz: nomeada, tom: 1 };
    const outra = lista.find(v => v !== (feminina || lista[0]) && !FEM.test(v.name));
    return { voz: outra || lista[0], tom: 0.78 };
  }
  if (feminina) return { voz: feminina, tom: 1 };
  return { voz: lista.find(v => !MASC.test(v.name)) || lista[0], tom: 1.06 };
}

export function montarTexto(c, config) {
  if (c.texto) return c.texto;
  const nome = (config.mascaraNaFala ? mascarar(c.nome, config.mascara) : c.nome || '').replace(/\.$/, '');
  const base = [c.senha && 'Senha ' + c.senha, nome, c.destino].filter(Boolean).join(', ') + '.';
  return config.repetirDestino && c.destino ? base + ' Repetindo: ' + c.destino + '.' : base;
}

function nota(freq, atraso, duracao, volume) {
  const t = ctx.currentTime + atraso;
  const osc = ctx.createOscillator();
  const ganho = ctx.createGain();
  osc.frequency.value = freq;
  ganho.gain.setValueAtTime(0.0001, t);
  ganho.gain.exponentialRampToValueAtTime(volume, t + 0.02);
  ganho.gain.exponentialRampToValueAtTime(0.0001, t + duracao);
  osc.connect(ganho);
  ganho.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + duracao + 0.02);
}

async function preAviso(tipo) {
  if (!ctx || tipo === 'nenhum') return;
  if (ctx.state !== 'running') ctx.resume();
  if (tipo === 'pulso') {
    nota(660, 0, 0.18, 0.4);
    nota(880, 0.22, 0.22, 0.4);
    return espera(440);
  }
  nota(880, 0, 0.42, 0.4);
  nota(1320, 0, 0.42, 0.12);
  return espera(420);
}

function vozDoNavegador(texto, config) {
  return new Promise(ok => {
    if (!sintese) return ok(false);
    const fala = new SpeechSynthesisUtterance(texto);
    const { voz, tom } = escolherVoz(config);
    if (voz) fala.voice = voz;
    fala.lang = voz ? voz.lang.replace('_', '-') : 'pt-BR';
    fala.rate = Number(config.velocidade) || 0.9;
    fala.pitch = tom;
    let comecou = false;
    let acabou = false;
    let vigia = 0;
    const fim = () => {
      if (acabou) return;
      acabou = true;
      clearTimeout(vigia);
      ok(comecou);
    };
    fala.onstart = () => { comecou = true; };
    fala.onend = () => { comecou = true; fim(); };
    fala.onerror = fim;
    vigia = setTimeout(() => { sintese.cancel(); fim(); }, 4000 + texto.length * 150 / fala.rate);
    if (sintese.speaking || sintese.pending) sintese.cancel();
    sintese.resume();
    emUso = fala;
    sintese.speak(emUso);
  });
}

const provedores = { navegador: vozDoNavegador };

const ficarVisivel = () => new Promise(ok => {
  const conferir = () => {
    if (document.hidden) return;
    document.removeEventListener('visibilitychange', conferir);
    ok();
  };
  document.addEventListener('visibilitychange', conferir);
  conferir();
});

async function processar() {
  if (rodando || !liberado) return;
  rodando = true;
  while (fila.length) {
    const { chamado, config, valido, ok } = fila.shift();
    try {
      if (valido()) {
        await preAviso(config.preaviso);
        await espera(180);
        const falar = provedores[config.provedor] || provedores.navegador;
        const texto = montarTexto(chamado, config);
        const saiu = await falar(texto, config);
        if (!saiu && document.hidden) {
          await ficarVisivel();
          if (valido()) await falar(texto, config);
        }
        await espera(800);
      }
    } catch (e) {
      console.error(e);
    }
    ok();
  }
  rodando = false;
}

export function falarChamado(chamado, config, valido = () => true) {
  return new Promise(ok => {
    fila.push({ chamado, config, valido, ok });
    processar();
  });
}

export function desbloquearAudio() {
  const Contexto = window.AudioContext || window.webkitAudioContext;
  if (Contexto && !ctx) ctx = new Contexto();
  if (ctx) ctx.resume();
  if (!liberado && sintese) {
    const mudo = new SpeechSynthesisUtterance(' ');
    mudo.volume = 0;
    sintese.speak(mudo);
  }
  liberado = true;
  processar();
}

export function testarSaida(config) {
  desbloquearAudio();
  return falarChamado({ texto: 'Teste de som do Kumisora. Se você ouviu na caixa, a saída está correta.' }, config);
}

export function testarVoz(config) {
  desbloquearAudio();
  return falarChamado({ senha: '42', nome: 'Gabriel', destino: 'Consultório 3' }, config);
}