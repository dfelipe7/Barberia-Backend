#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

function escaparHtml(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const inputPath = path.resolve(
  process.argv[2] || 'iast-jest-results.json',
);
const outputPath = path.resolve(process.argv[3] || 'iast-report.html');

async function main() {
  const raw = await readFile(inputPath, 'utf-8');
  const data = JSON.parse(raw);

  const totalTests = data.numTotalTests ?? 0;
  const passedTests = data.numPassedTests ?? 0;
  const failedTests = data.numFailedTests ?? 0;
  const totalSuites = data.numTotalTestSuites ?? 0;
  const passedSuites = data.numPassedTestSuites ?? 0;
  const durationSec = data.startTime
    ? ((Date.now() - data.startTime) / 1000).toFixed(1)
    : '0.0';

  const filas = [];
  for (const suite of data.testResults ?? []) {
    const archivo = path.relative(process.cwd(), suite.name || 'suite');
    for (const test of suite.assertionResults ?? []) {
      const ok = test.status === 'passed';
      const titulo = [...(test.ancestorTitles ?? []), test.title].join(' › ');
      const duracion = `${test.duration ?? 0} ms`;
      filas.push({
        archivo,
        titulo,
        estado: test.status?.toUpperCase() || 'UNKNOWN',
        ok,
        duracion,
        error: ok ? '' : (test.failureMessages ?? []).join('\n').slice(0, 400),
      });
    }
  }

  const filasHtml = filas
    .map(
      (f, idx) => `
      <tr class="row-item" data-status="${f.ok ? 'pass' : 'fail'}" data-search="${escaparHtml(`${f.archivo} ${f.titulo}`.toLowerCase())}">
        <td>${idx + 1}</td>
        <td><code>${escaparHtml(f.archivo)}</code></td>
        <td>${escaparHtml(f.titulo)}${f.error ? `<pre class="err-box">${escaparHtml(f.error)}</pre>` : ''}</td>
        <td><span class="badge ${f.ok ? 'badge-pass' : 'badge-fail'}">${escaparHtml(f.estado)}</span></td>
        <td>${escaparHtml(f.duracion)}</td>
      </tr>`,
    )
    .join('\n');

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Reporte Interactivo de Seguridad en Runtime (IAST / Multitenant)</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0b1220; color: #e2e8f0; margin: 0; padding: 24px; }
    .container { max-width: 1200px; margin: 0 auto; }
    .card { background: #111b2e; border: 1px solid #1e293b; border-radius: 12px; padding: 20px; margin-bottom: 20px; }
    h1 { margin: 0 0 6px; font-size: 1.4rem; color: #38bdf8; }
    .sub { margin: 0; color: #94a3b8; font-size: 0.9rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-top: 16px; }
    .stat { background: #0f172a; border: 1px solid #1e293b; border-radius: 8px; padding: 12px; }
    .stat span { display: block; font-size: 0.78rem; color: #94a3b8; }
    .stat strong { font-size: 1.4rem; color: #f8fafc; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
    input { flex: 1; min-width: 240px; padding: 8px 12px; border-radius: 8px; border: 1px solid #334155; background: #0f172a; color: #f8fafc; }
    button { padding: 8px 14px; border-radius: 8px; border: 1px solid #334155; background: #1e293b; color: #e2e8f0; cursor: pointer; }
    button.active { background: #0284c7; border-color: #38bdf8; color: #fff; }
    table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
    th, td { text-align: left; padding: 10px; border-bottom: 1px solid #1e293b; vertical-align: top; }
    th { color: #94a3b8; font-size: 0.75rem; text-transform: uppercase; }
    code { color: #7dd3fc; font-size: 0.8rem; }
    .badge { padding: 3px 8px; border-radius: 999px; font-weight: 700; font-size: 0.75rem; }
    .badge-pass { background: rgba(16, 185, 129, 0.16); color: #34d399; }
    .badge-fail { background: rgba(239, 68, 68, 0.16); color: #f87171; }
    .err-box { margin: 8px 0 0; padding: 8px; background: #1f1215; color: #fca5a5; border-radius: 6px; white-space: pre-wrap; font-size: 0.75rem; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <h1>Pruebas Interactivas de Seguridad en Runtime (IAST / Multitenant)</h1>
      <p class="sub">Ejecutado contra MariaDB 11.4 real con instrumentación Datadog IAST/AppSec (${escaparHtml(new Date().toISOString())})</p>
      <div class="grid">
        <div class="stat"><span>Suites</span><strong>${passedSuites} / ${totalSuites}</strong></div>
        <div class="stat"><span>Pruebas Aprobadas</span><strong style="color:#34d399">${passedTests}</strong></div>
        <div class="stat"><span>Pruebas Fallidas</span><strong style="color:${failedTests > 0 ? '#f87171' : '#34d399'}">${failedTests}</strong></div>
        <div class="stat"><span>Total Casos</span><strong>${totalTests}</strong></div>
        <div class="stat"><span>Duración</span><strong>${escaparHtml(durationSec)}s</strong></div>
      </div>
    </div>

    <div class="card">
      <div class="toolbar">
        <input id="search" type="text" placeholder="Filtrar por archivo o caso de prueba..." oninput="filtrar()" />
        <button class="active" onclick="setFiltro('all', this)">Todos (${totalTests})</button>
        <button onclick="setFiltro('pass', this)">Aprobados (${passedTests})</button>
        <button onclick="setFiltro('fail', this)">Fallidos (${failedTests})</button>
      </div>
      <table>
        <thead>
          <tr><th>#</th><th>Suite</th><th>Caso de Prueba</th><th>Estado</th><th>Tiempo</th></tr>
        </thead>
        <tbody>${filasHtml}</tbody>
      </table>
    </div>
  </div>
  <script>
    let filtro = 'all';
    function setFiltro(valor, btn) {
      filtro = valor;
      document.querySelectorAll('.toolbar button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      filtrar();
    }
    function filtrar() {
      const q = document.getElementById('search').value.toLowerCase();
      document.querySelectorAll('.row-item').forEach((row) => {
        const matchEstado = filtro === 'all' || row.dataset.status === filtro;
        const matchTexto = row.dataset.search.includes(q);
        row.style.display = matchEstado && matchTexto ? '' : 'none';
      });
    }
  </script>
</body>
</html>`;

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, html, 'utf-8');
  console.log(`[IAST-REPORT] Generado en ${outputPath} (${passedTests}/${totalTests} passed)`);
}

main().catch((err) => {
  console.error('[IAST-REPORT] Error:', err);
  process.exit(1);
});
