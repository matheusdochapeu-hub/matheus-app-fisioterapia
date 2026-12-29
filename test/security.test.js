const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../atendimentos.html'), 'utf-8');

function extrairBlocoAnexos() {
  const inicio = html.indexOf('function escapeJsAttr(s)');
  const fimFn = html.indexOf('function patientFileDataUrlSafe_', inicio);
  assert.ok(inicio >= 0 && fimFn > inicio, 'helpers de anexo devem existir');
  const prox = html.indexOf('\nfunction ', fimFn + 'function patientFileDataUrlSafe_'.length);
  return html.slice(inicio, prox < 0 ? html.length : prox);
}

test('anexos de paciente só aceitam PDF/PNG/JPEG/WebP', () => {
  assert.ok(html.includes('accept="application/pdf,image/png,image/jpeg,image/webp"'));
  assert.ok(!html.includes('accept="application/pdf,image/*"'), 'não deve aceitar image/*');
  assert.ok(!html.includes('accept="image/*"'), 'não deve aceitar image/*');
});

test('upload e abertura de anexo usam validação de tipo', () => {
  assert.ok(html.includes('patientFileDataUrlSafe_(base64)'));
  assert.ok(html.includes('patientFileDataUrlSafe_(f.dataUrl)') || html.includes('validatePatientBlob_'));
  assert.ok(html.includes('PATIENT_FILE_MAX_BYTES') || html.includes('MAX_PATIENT_FILE_BYTES'));
});

test('validação de anexo rejeita SVG/HTML e aceita PDF/PNG', () => {
  const bloco = extrairBlocoAnexos();
  const safe = new Function(`${bloco}\nreturn patientFileDataUrlSafe_;`)();

  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%%EOF').toString('base64');
  const svg = 'data:image/svg+xml;base64,' + Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
  const svgComoPng = 'data:image/png;base64,' + Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
  const htmlComoPng = 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64');
  const htmlPuro = 'data:text/html;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64');

  assert.equal(safe(png), true);
  assert.equal(safe(pdf), true);
  assert.equal(safe(svg), false);
  assert.equal(safe(svgComoPng), false);
  assert.equal(safe(htmlComoPng), false);
  assert.equal(safe(htmlPuro), false);
});

test('Scarlet HTML & index.html: CSP completa, referrer, frame-busting, POST get_data, bloqueio SVG assinatura, jsPDF 4.2.1 + SRI e cache v128', () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf-8');
  const swJs = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf-8');

  assert.ok(indexHtml.includes('http-equiv="Content-Security-Policy"'), 'index.html deve ter CSP');
  assert.ok(indexHtml.includes('name="referrer" content="strict-origin-when-cross-origin"'));
  assert.ok(html.includes('upgrade-insecure-requests;'));
  assert.ok(html.includes("form-action 'self'"));
  assert.ok(html.includes("frame-src 'self'"));
  assert.ok(html.includes('window.top !== window.self'), 'frame-busting presente');
  assert.ok(html.includes("action: 'get_data'"), 'loadData/runDiagnostico migraram para POST get_data');
  assert.ok(!html.includes('jspdf/2.5.1'), 'jsPDF 2.5.1 antigo deve ser removido');
  assert.ok(html.includes('https://cdnjs.cloudflare.com/ajax/libs/jspdf/4.2.1/jspdf.umd.min.js'));
  assert.ok(html.includes('integrity="sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3"'));
  assert.ok(html.includes('crossorigin="anonymous"'));
  assert.ok(swJs.includes("CACHE_VERSION = 'atend-v128'"));
  assert.ok(html.includes('sw.js?v=atend-v128'));
  assert.ok(html.includes('isSafeSignatureDataUrl_'));
  assert.ok(html.includes("escapeHtml(prevSigUrl)"));
  assert.ok(html.includes('escapeHtml(dataUrl)'));
  assert.ok(html.includes('PATIENT_PHOTO_MAX_BYTES'));
  assert.ok(html.includes('safeIdRe'));

  const vm = require('node:vm');
  const startIdx = html.indexOf('var PATIENT_FILE_MAX_BYTES =');
  const endIdx = html.indexOf('function appendQuickText(');
  const sigStart = html.indexOf('function isSafeSignatureDataUrl_(');
  const sigEnd = html.indexOf('function clearSavedSignatureDataUrl(');
  const sb = {
    config: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: { getElementById: () => null },
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    String, Number, Boolean, Array, Object, RegExp, Math, Date, JSON,
    escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
  };
  vm.createContext(sb);
  vm.runInContext(html.slice(startIdx, endIdx) + '\n' + html.slice(sigStart, sigEnd), sb);

  const svgSig = 'data:image/svg+xml;base64,' + Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
  const pngSig = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal(sb.saveSignatureDataUrl(svgSig), false, 'SVG em saveSignatureDataUrl deve ser bloqueado');
  assert.equal(sb.saveSignatureDataUrl(pngSig), true, 'PNG válido em saveSignatureDataUrl deve ser aceito');
});

test('Scarlet Code.gs: rate limit de ACCESS_TOKEN, POST get_data, sem vazamento em logs/test_calendar/doGet, prototype guard e validações', () => {
  const vm = require('node:vm');
  const codeGs = fs.readFileSync(path.join(__dirname, '../Code.gs'), 'utf-8');
  const logs = [];
  const props = new Map([['ACCESS_TOKEN', 'sc_tok_seguro_123'], ['TOKEN_MAX_ATTEMPTS', '4']]);
  const sheets = new Map();
  function makeSheet(name) {
    const rows = [];
    return {
      _rows: rows,
      getName: () => name,
      getLastRow: () => rows.length,
      getMaxColumns: () => Math.max(30, rows[0] ? rows[0].length : 0),
      insertColumnsAfter: () => {},
      setFrozenRows: () => {},
      appendRow: (arr) => rows.push(arr.slice()),
      getDataRange: () => ({ getValues: () => (rows.length ? rows.map(r => r.slice()) : [['']]) }),
      getRange: (r, c, nr = 1, nc = 1) => ({
        setFontWeight: () => {},
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j])),
        setValue: (v) => { while (rows.length < r) rows.push([]); while (rows[r - 1].length < c) rows[r - 1].push(''); rows[r - 1][c - 1] = v; },
        setValues: (vals) => {
          for (let i = 0; i < vals.length; i++) {
            const ri = r - 1 + i;
            while (rows.length <= ri) rows.push([]);
            for (let j = 0; j < vals[i].length; j++) {
              const ci = c - 1 + j;
              while (rows[ri].length <= ci) rows[ri].push('');
              rows[ri][ci] = vals[i][j];
            }
          }
        }
      })
    };
  }
  const ss = {
    getSheetByName: (n) => sheets.get(n) || null,
    insertSheet: (n) => { const s = makeSheet(n); sheets.set(n, s); return s; },
    deleteSheet: (sh) => sheets.delete(sh.getName())
  };
  const calMock = { getId: () => 'scarletsantos7@gmail.com', getName: () => 'Scarlet' };
  const sb = {
    console: { warn: () => {}, log: () => {}, error: () => {} },
    Logger: { log: (m) => logs.push(String(m)) },
    Utilities: { getUuid: () => '12345678-1234-1234-1234-1234567890ab' },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => props.get(k) || null,
        setProperty: (k, v) => props.set(k, String(v)),
        deleteProperty: (k) => props.delete(k)
      })
    },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'scarletsantos7@gmail.com' }) },
    CalendarApp: { getDefaultCalendar: () => calMock, getCalendarById: () => calMock, getAllCalendars: () => [calMock] },
    Maps: {
      DirectionFinder: { Mode: { DRIVING: 'DRIVING' } },
      newDirectionFinder: () => ({
        setLanguage() { return this; },
        setOrigin() { return this; },
        setDestination() { return this; },
        setMode() { return this; },
        getDirections: () => { throw new Error('INTERNAL_MAPS_KEY_SECRET'); }
      })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    ContentService: { MimeType: { JSON: 'JSON', JAVASCRIPT: 'JS' }, createTextOutput: (t) => ({ getContent: () => t, setMimeType() { return this; } }) },
    Date, Math, JSON, String, Number, Boolean, Array, Object, RegExp, Error
  };
  vm.createContext(sb);
  vm.runInContext(codeGs, sb);

  // 1. ativarProtecaoPorToken NÃO loga o token no Logger
  const newTok = sb.ativarProtecaoPorToken('sc_super_secreto_456');
  assert.equal(newTok, 'sc_super_secreto_456');
  assert.equal(logs.some(l => l.includes('sc_super_secreto_456')), false, 'Logger não pode imprimir o token');

  // 2. JSON.parse error genérico
  const badJson = JSON.parse(sb.doPost({ postData: { contents: '{bad' } }).getContent());
  assert.equal(badJson.success, false);
  assert.equal(badJson.error, 'Payload JSON inválido.');

  // 3. POST get_data autenticado funciona e doGet não expõe organizer
  const postDataRes = JSON.parse(sb.doPost({
    postData: { contents: JSON.stringify({ action: 'get_data', token: 'sc_super_secreto_456' }) }
  }).getContent());
  assert.equal(postDataRes.success, true);
  assert.equal(postDataRes.organizer, undefined);
  const getRes = JSON.parse(sb.doGet({ parameter: { token: 'sc_super_secreto_456' } }).getContent());
  assert.equal(getRes.organizer, undefined);

  // 4. test_calendar não retorna effectiveUser
  const testCalRes = JSON.parse(sb.doPost({
    postData: { contents: JSON.stringify({ action: 'test_calendar', token: 'sc_super_secreto_456', calendarId: 'scarletsantos7@gmail.com' }) }
  }).getContent());
  assert.equal(testCalRes.success, true);
  assert.equal(testCalRes.effectiveUser, undefined);
  assert.equal(testCalRes.contaOk, true);

  // 5. calc_routes_batch limite 50 e erro genérico Maps
  const over50 = JSON.parse(sb.doPost({
    postData: { contents: JSON.stringify({ action: 'calc_routes_batch', token: 'sc_super_secreto_456', pairs: Array.from({ length: 51 }, (_, i) => ({ key: 'k' + i, origin: 'A', destination: 'B' })) }) }
  }).getContent());
  assert.equal(over50.success, false);
  const mapsErr = JSON.parse(sb.doPost({
    postData: { contents: JSON.stringify({ action: 'calc_routes_batch', token: 'sc_super_secreto_456', pairs: [{ key: 'k1', origin: 'A', destination: 'B' }] }) }
  }).getContent());
  assert.equal(mapsErr.routes.k1.ok, false);
  assert.equal(mapsErr.routes.k1.error.includes('INTERNAL_MAPS_KEY_SECRET'), false);

  // 6. Bloqueia __proto__ em body.item e não sobrescreve action/token
  const protoRes = JSON.parse(sb.doPost({
    postData: { contents: '{"action":"create_patient","token":"sc_super_secreto_456","item":{"__proto__":{"x":1}}}' }
  }).getContent());
  assert.equal(protoRes.success, false);

  // 7. Formula injection +1+IMPORTXML, allowlist em save_config, Valor >= 0 e Status válido
  assert.equal(sb.sanitizeSpreadsheetCell_('+1+IMPORTXML("http://x","//a")'), "'+1+IMPORTXML(\"http://x\",\"//a\")");
  const cfgRes = JSON.parse(sb.doPost({
    postData: { contents: JSON.stringify({ action: 'save_config', token: 'sc_super_secreto_456', config: { NomeProfissional: 'Scarlet', ChaveInvalida: 'x' } }) }
  }).getContent());
  assert.deepEqual(Array.from(cfgRes.savedKeys), ['NomeProfissional']);

  const negVal = JSON.parse(sb.doPost({
    postData: { contents: JSON.stringify({ action: 'create', token: 'sc_super_secreto_456', id: 'a1', nome: 'Pac', data: '2026-12-01', valor: -10 }) }
  }).getContent());
  assert.equal(negVal.success, false);
  const badStatus = JSON.parse(sb.doPost({
    postData: { contents: JSON.stringify({ action: 'update_status', token: 'sc_super_secreto_456', id: 'a1', status: 'Invalido' }) }
  }).getContent());
  assert.equal(badStatus.success, false);

  // 8. Rate limit de ACCESS_TOKEN após 4 tentativas erradas bloqueia mesmo o token certo
  for (let i = 0; i < 4; i++) {
    const fail = JSON.parse(sb.doPost({ postData: { contents: JSON.stringify({ action: 'get_data', token: 'errado' }) } }).getContent());
    assert.equal(fail.success, false);
  }
  const locked = JSON.parse(sb.doPost({ postData: { contents: JSON.stringify({ action: 'get_data', token: 'sc_super_secreto_456' }) } }).getContent());
  assert.equal(locked.success, false);
  assert.equal(locked.rateLimited, true);
});
