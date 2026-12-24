export const logoSVG = (tam = 32) => `<svg class="logo" width="${tam}" height="${tam}" viewBox="0 0 100 100" aria-hidden="true"><rect class="q1" x="6" y="6" width="40" height="40" fill="#111111"/><rect class="q2" x="54" y="6" width="40" height="40" fill="#111111"/><rect class="q3" x="6" y="54" width="40" height="40" fill="#111111"/><circle class="q4" cx="74" cy="74" r="20" fill="#E63926"/></svg>`;

export const faviconURI = () => 'data:image/svg+xml,' + encodeURIComponent(logoSVG(64).replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'));

export function aplicarFavicon() {
  const link = document.createElement('link');
  link.rel = 'icon';
  link.href = faviconURI();
  document.head.append(link);
}

export function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto) e.textContent = texto;
  return e;
}

export async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch (e) {
    prompt('Copie o texto abaixo:', texto);
    return false;
  }
}

export const fimDaIntro = new Promise(resolver => {
  const estilo = el('style', '', `
#intro{position:fixed;top:0;right:0;bottom:0;left:0;z-index:9999;background:#FFFFFF;color:#111111;display:flex;flex-direction:column;align-items:center;justify-content:center;animation:k-sai .3s linear 1.7s forwards}
#intro .logo{overflow:visible}
#intro .logo rect{fill:#111111}
#intro .q1{animation:k-q1 .6s ease-out both}
#intro .q2{animation:k-q2 .6s ease-out .15s both}
#intro .q3{animation:k-q3 .6s ease-out .3s both}
#intro .q4{transform-box:fill-box;transform-origin:center;animation:k-q4 .35s ease-out .9s both}
#intro strong{margin-top:18px;font-size:2rem;animation:k-nome .35s ease-out .9s both}
@keyframes k-q1{from{opacity:0;transform:translate(-40px,0)}}
@keyframes k-q2{from{opacity:0;transform:translate(0,-40px)}}
@keyframes k-q3{from{opacity:0;transform:translate(0,40px)}}
@keyframes k-q4{from{opacity:0;transform:scale(0)}}
@keyframes k-nome{from{opacity:0}}
@keyframes k-sai{to{opacity:0}}`);
  const capa = el('div');
  capa.id = 'intro';
  capa.innerHTML = logoSVG(140) + '<strong>Kumisora</strong>';
  document.head.append(estilo);
  document.body.append(capa);
  document.body.classList.add('pronto');
  setTimeout(() => {
    capa.remove();
    estilo.remove();
    dispatchEvent(new Event('kumisora:intro-fim'));
    resolver();
  }, 2000);
});

aplicarFavicon();
document.querySelectorAll('[data-logo]').forEach(e => { e.innerHTML = logoSVG(30); });