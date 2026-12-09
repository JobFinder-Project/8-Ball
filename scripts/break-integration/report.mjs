import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
const root = 'docs/retomada-p0-03';
const comparison = JSON.parse(fs.readFileSync(`${root}/comparison.json`, 'utf8'));
const strong = comparison.datasets.filter((d) => d.scenario === 'strong');
const load = (file) => JSON.parse(gunzipSync(fs.readFileSync(file)).toString());
const models = strong.map((d) => ({
  profile: d.profile,
  dir: d.dir,
  cases: fs
    .readdirSync(`${root}/${d.dir}`)
    .filter((f) => /^\d+\.json.gz$/.test(f))
    .sort()
    .map((file) => {
      const { result: r } = load(`${root}/${d.dir}/${file}`);
      const round = (x) => Math.round(x * 100) / 100;
      return {
        seed: r.physicalSeed,
        input: r.input,
        initial: r.initialPositions.map((b) => [b.slot, round(b.x), round(b.y), 1]),
        gaps: r.geometry.gaps,
        graph: r.geometry.exactEdges,
        captures: r.captures,
        frames: r.trajectory
          .filter((f) => f.time <= 1.51)
          .map((f) => ({
            t: f.time,
            p: f.positions.map((p) => [p[0], round(p[1]), round(p[2]), p[3]]),
          })),
        final: r.finalAll.map((b) => [b.physicalSlot, round(b.x), round(b.y), b.active ? 1 : 0]),
        receipt: r.compliant
          ? {
              law: r.profile.config.contactModel.damping,
              substeps: r.compliant.substeps,
              duration: r.compliant.elapsed,
            }
          : { law: 'PGS', duration: 0 },
      };
    }),
}));
const n = (value, digits = 3) => (Number.isFinite(value) ? value.toFixed(digits) : '—');
const rows = strong
  .map(
    (d) =>
      `<tr><th>${d.profile}</th><td>${d.n}</td><td>${n(d.perceptual.anonymousD.min)}</td><td>${n(d.perceptual.anonymousD.median)}</td><td>${n(d.perceptual.fractionAboveD * 100, 1)}%</td><td>${d.perceptual.passed ? 'passou' : 'falhou'}</td><td>${n(d.meanH)}</td><td>${n(d.meanB)}</td><td>${n(d.recoil.mean * 100, 2)}%</td></tr>`,
  )
  .join('');
const costs = comparison.online
  .map(
    (d) =>
      `<tr><th>${d.n} salas / ${d.workers} worker(s) / ${d.tableId}</th><td>${n(d.acknowledgementsMs.p95, 1)} ms</td><td>${n(d.computeMs.p95, 0)} ms</td><td>${n(d.queueToFirstChunkMs.max / 1000, 2)} s</td><td>${n(d.eventLoopP95Ms, 1)} ms</td><td>${n(d.eventLoopMaxMs, 1)} ms</td></tr>`,
  )
  .join('');
const controls = comparison.datasets
  .filter((d) => d.scenario !== 'strong')
  .map(
    (d) =>
      `<tr><th>${d.scenario}</th><td>${d.n}</td><td>${d.perSeed.every((r) => r.passed) ? 'todos passaram' : 'falha'}</td><td>${n(d.recoil.mean * 100, 2)}%</td></tr>`,
  )
  .join('');
const payload = JSON.stringify({ models }).replaceAll('<', '\\u003c');
const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>P0-03 · Integração experimental</title>
<style>:root{color-scheme:dark;font:16px/1.5 system-ui;background:#101b18;color:#eef3ed}body{max-width:1180px;margin:auto;padding:24px}h1{font-size:clamp(1.8rem,4vw,3rem);line-height:1.1}h2{margin-top:2.5rem}a{color:#8ed7ff}nav{display:flex;gap:20px;flex-wrap:wrap}p{max-width:90ch}.status{padding:16px;border:1px solid #d5b85e;border-radius:12px;background:#2c281b}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}.card,.panel{padding:16px;border:1px solid #47665a;border-radius:12px;background:#182922}.card strong{display:block;font-size:1.8rem}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:.9rem}td,th{padding:10px;text-align:left;border-bottom:1px solid #47665a}label{display:block;margin:12px 0}select,input,button{font:inherit;max-width:100%;padding:8px;background:#10221b;color:#fff;border:1px solid #708c80;border-radius:6px}input[type=range]{width:95%}.compare{display:grid;grid-template-columns:1fr 1fr;gap:14px}canvas{width:100%;background:#153b2b;aspect-ratio:2/1;border-radius:10px}code,pre{background:#09140e;padding:4px;border-radius:4px}pre{overflow:auto;padding:12px}.seed{word-break:break-all;font:12px monospace}summary{cursor:pointer}.small{font-size:.86rem;color:#c5d4cd}@media(max-width:700px){body{padding:14px}.compare{grid-template-columns:1fr}td,th{padding:7px}}</style>
<header><p>BAR POOL · RETOMADA DA P0-03 · 09/12/2026</p><h1>Diversidade física, agora integrada</h1><p class="status">Candidata experimental <strong>LAB-LN-SUPPORT</strong>. Não promovida ao padrão; P0-03 continua aberta para avaliação do autor. Nenhum commit ou staging.</p>
<nav><a href="#diagnostico">Diagnóstico</a><a href="#evidencia">Comparar percursos</a><a href="#metricas">Métricas</a><a href="#custo">Concorrência</a><a href="#manual">Avaliação manual</a><a href="README.md">Relatório técnico completo</a></nav></header>
<section id="diagnostico"><h2>Dois problemas diferentes</h2><p>As variantes CAB existiam, mas o menu e a simulação do multiplayer usavam configuração experimental desativada. Além dessa desconexão, CAB-LN-B2 era insuficiente: a geometria conservadora anulava muitos deslocamentos e os percursos variavam pouco no começo.</p><p>A candidata conserva a lei LN já estudada e troca somente a montagem: bolas posteriores são assentadas em apoios, com folgas e deslocamentos transversais limitados. Não há rotação global da candidata, força/mira escondidas, impulsos sorteados ou seleção de resultados.</p>
<div class="cards"><div class="card"><strong>32 + 32</strong>seeds offline no navegador e em salas reais locais</div><div class="card"><strong>2,71 D</strong>mediana perceptual nas 32 salas</div><div class="card"><strong>0 mm</strong>diferença núcleo × worker nos três tempos</div><div class="card"><strong>1,14 D</strong>mínimo entre os 496 pares das 32 salas</div></div></section>
<section id="evidencia"><h2>Percursos sem números ou cores</h2><p>Todos os casos disponíveis, sem escolher uma abertura bonita. A posição de cada centro foi arredondada apenas para desenhar este HTML (0,01 mm); os brutos preservam os floats. Bolas capturadas ficam como contornos nos endpoints. Compare seeds diferentes com controles iguais, ou a mesma seed nos modelos. O eixo temporal é relativo ao lançamento.</p>
<label>Tempo: <output id="time-label">0,50 s</output><input id="time" type="range" min="0" max="1.5" step=".01" value=".5"></label><label><input id="final" type="checkbox"> Mostrar repouso final em vez do tempo selecionado</label>
<div class="compare">${['a', 'b'].map((side) => `<div class="panel"><label>Modelo ${side.toUpperCase()} <select id="model-${side}"></select></label><label>Montagem <select id="seed-${side}"></select></label><canvas id="canvas-${side}" width="1000" height="500" aria-label="Centros físicos na mesa"></canvas><p class="seed" id="label-${side}"></p><details><summary>Configuração e execução</summary><pre id="detail-${side}"></pre></details></div>`).join('')}</div></section>
<section id="metricas"><h2>Critérios anteriores preservados</h2><p>Distância é a média aritmética do RMS-Hungarian em 0,5 / 1 / 1,5 s. Gates: mínimo &gt;0,5 D; mediana &gt;2 D; mais de 95% dos pares &gt;1 D. Os pares são correlacionados, não 496 experimentos independentes. Padrão e CAB têm oito controles pareados; a candidata tem 32. Não comparar suas médias como um ensaio balanceado.</p><div class="scroll"><table><thead><tr><th>Modelo</th><th>n</th><th>Mín. D</th><th>Mediana D</th><th>Pares &gt;1 D</th><th>Gate</th><th>H final</th><th>B final</th><th>Recuo</th></tr></thead><tbody>${rows}</tbody></table></div>
<p>A candidata não é superior em todas as métricas: H/B, capturas e a posição final da branca ainda exigem julgamento de jogabilidade. Recuo é permitido; não foi cortado. No lote de 32 houve 28 chegadas à tabela de origem, sem sequência completa observada — zero não prova impossibilidade.</p>
<p>Ganho energético observado: zero; resíduo máximo normalizado do ledger &lt;6,41·10⁻⁸; erro linear &lt;2,65·10⁻¹⁵; angular &lt;2,14·10⁻¹⁴; nenhuma sobreposição final. Episódios da candidata até 1,97 ms. A convergência h/h2/h4, reflexão e relabeling são verificadas em testes próprios; isso não certifica uma resina real nem dinâmica vertical.</p>
<details><summary>Controles adicionais: duas seeds por condição</summary><table><thead><tr><th>Condição</th><th>n</th><th>Gates físicos</th><th>Recuo médio</th></tr></thead><tbody>${controls}</tbody></table><p>Triagem de regressão, não probabilidade populacional. Uma tacada fraca que não chega ao rack não recebe espalhamento artificial.</p></details></section>
<section id="custo"><h2>Concorrência medida localmente</h2><div class="scroll"><table><thead><tr><th>Carga</th><th>ACK p95</th><th>Cálculo p95</th><th>Maior espera pelo 1º lote</th><th>Loop p95</th><th>Loop máx.</th></tr></thead><tbody>${costs}</tbody></table></div>
<p>O cálculo roda em worker threads, não no loop de sockets. Mas a fila é real: 32 aberturas juntas com dois workers não são uma capacidade homologada. O coletor também comprime/grava timelines e acrescenta custo no processo principal. Números deste computador não são previsão da Cloudflare nem FPS de celular. Não houve implantação pública.</p></section>
<section id="manual"><h2>Como avaliar</h2><p>O padrão continua na raiz. No desenvolvimento, a URL abaixo entra pelo menu e conserva a escolha de mesa:</p><pre>npm run dev:server  # padrão, sem variável experimental
npm run dev
http://127.0.0.1:5173/
http://127.0.0.1:5173/?sbp=LAB-LN-SUPPORT</pre><p>Para multiplayer experimental, pare o backend padrão e inicie somente o backend local de laboratório:</p><pre>EXPERIMENTAL_BREAK_PROFILE=LAB-LN-SUPPORT WORKERS=2 npm run dev:server</pre><p>Abra dois perfis independentes no menu e escolha a mesma mesa. A URL do cliente não decide a física online. Um aviso identifica o servidor experimental. Console DEV:</p><pre>window.__breakGame.physics
window.__breakGame.physicsExecution</pre><p>Antes do contato, o recibo de execução fica ausente. Após a abertura, deve mostrar LN, duração consumida e subpassos. Para replay offline, acrescente <code>&amp;seed=</code> e os 64 caracteres hexadecimais de uma montagem. Sem seed fixa, “Nova partida” cria outra. Atualizar uma partida online preserva a seed da sala.</p><p>Compare máxima/neutro/ângulo zero; depois força moderada, posição, corte e efeito. Teste 7/9 pés, recarga durante o movimento e abas ocultas. A promoção e o encerramento dependem do autor.</p>
<p><a href="comparison.json">Dados comparativos completos</a> · <a href="baseline.json">Baseline de preservação</a> · <a href="README.md">Auditoria, seeds, ressalvas e reprodução</a></p></section>
<script type="application/json" id="data">${payload}</script><script>
const data=JSON.parse(document.getElementById('data').textContent), $=id=>document.getElementById(id);
for(const side of ['a','b']){const model=$('model-'+side),seed=$('seed-'+side);data.models.forEach((m,i)=>model.add(new Option(m.profile,i)));model.value=side==='a'?data.models.findIndex(m=>m.profile==='CAB-LN-B2'):data.models.findIndex(m=>m.profile==='LAB-LN-SUPPORT');const fill=()=>{seed.replaceChildren();data.models[model.value].cases.forEach((c,i)=>seed.add(new Option((i+1)+' · '+c.seed.slice(0,12),i)));if(side==='b'&&seed.options.length>1)seed.value='1';draw()};model.onchange=fill;seed.onchange=draw;fill()}
function draw(){if(!$('seed-a').options.length||!$('seed-b').options.length)return;const t=Number($('time').value);$('time-label').textContent=t.toFixed(2)+' s';for(const side of ['a','b']){const m=data.models[$('model-'+side).value],c=m.cases[$('seed-'+side).value];if(!c)continue;const canvas=$('canvas-'+side),ctx=canvas.getContext('2d'),scale=canvas.width/1981;ctx.fillStyle='#174833';ctx.fillRect(0,0,canvas.width,canvas.height);let points=c.initial;if($('final').checked)points=c.final;else for(const f of c.frames){if(f.t>t+1e-8)break;points=f.p}ctx.strokeStyle='#769b80';ctx.strokeRect(1,1,canvas.width-2,canvas.height-2);for(const p of points){ctx.beginPath();ctx.arc(p[1]*scale,p[2]*scale,28.575*scale,0,Math.PI*2);ctx.fillStyle=p[0]===0?'#ffc15e':'#f0f5ed';if(p[3])ctx.fill();else{ctx.strokeStyle='#f0f5ed';ctx.stroke()}}$('label-'+side).textContent=c.seed;$('detail-'+side).textContent=JSON.stringify({input:c.input,execution:c.receipt,geometricEdges:c.graph.length,captures:c.captures.length},null,2)}}
$('time').oninput=draw;$('final').onchange=draw;draw();
</script></html>`;
fs.writeFileSync(`${root}/index.html`, html);
process.stdout.write(
  JSON.stringify({
    file: `${root}/index.html`,
    bytes: html.length,
    models: models.map((m) => ({ profile: m.profile, cases: m.cases.length })),
  }) + '\n',
);
