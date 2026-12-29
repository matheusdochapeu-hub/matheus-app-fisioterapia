/**
 * Conector entre o app de controle de atendimentos e esta planilha.
 * Cria e gerencia automaticamente as abas "Atendimentos", "Pacientes",
 * "Evolucoes", "Exercicios", "Rotinas", "Agendamentos" e "Configuracoes".
 *
 * Organizadora Principal do Aplicativo: scarletsantos7@gmail.com
 */

/* A agenda deste app é SEMPRE a da Scarlet. O deployment deve ser publicado logado
   nesta conta e autorizar o CalendarApp nela (Executar autorizarGoogleAgenda). */
var AGENDA_SCARLET_EMAIL = 'scarletsantos7@gmail.com';
var APP_ORGANIZER_EMAIL = AGENDA_SCARLET_EMAIL;
var DEFAULT_CALENDAR_ID = AGENDA_SCARLET_EMAIL;

var SHEET_ATEND = 'Atendimentos';
var SHEET_PAC = 'Pacientes';
var SHEET_EVO = 'Evolucoes';
var SHEET_AGEND = 'Agendamentos';
var SHEET_CONFIG = 'Configuracoes';
var SHEET_CNPJ = 'CnpjTecnico';

var ATEND_HEADERS = ['ID', 'Paciente', 'Data', 'Hora', 'Valor', 'Status', 'DataPagamento', 'Latitude', 'Longitude', 'CriadoEm'];
var PAC_HEADERS = [
  'ID', 'Nome', 'Telefone', 'ValorPadrao', 'FormaPagamento', 'CriadoEm',
  'Endereco', 'Bairro', 'Cidade', 'DataNascimento', 'Contato02',
  'Documento', 'TCLE', 'Contrato', 'FrequenciaSemanal',
  'DiagClinico', 'DiagFuncional', 'Objetivos', 'Arquivado', 'Foto', 'NomeFantasia', 'OldNome',
  'ReajusteData', 'ReajusteValor', 'ValorAnterior', 'ValorAnteriorAte',
  'ResponsavelPagamento', 'ResponsavelCpf', 'BirthdayEventId', 'Cor'
];
var EVO_HEADERS = ['ID', 'PacienteID', 'PacienteNome', 'Data', 'Hora', 'PA', 'FC', 'EstadoClinico', 'Condutas', 'CriadoEm', 'SPO2', 'Observacoes'];
var AGEND_HEADERS = [
  'ID', 'PacienteID', 'PacienteNome', 'Data', 'Hora', 'DuracaoMin',
  'Valor', 'Status', 'Observacao', 'CalendarEventId', 'CalendarId', 'AtendimentoId', 'CriadoEm'
];
var CONFIG_HEADERS = ['Chave', 'Valor', 'Descricao', 'AtualizadoEm'];
var CNPJ_HEADERS = ['Chave', 'Valor', 'AtualizadoEm'];

var PROP_ACCESS_TOKEN = 'ACCESS_TOKEN';

function sanitizeSpreadsheetCell_(val) {
  if (typeof val !== 'string') return val;
  if (/^[\t\r\n ]*[=+\-@]/.test(val)) {
    return "'" + val;
  }
  return val;
}

function sanitizeRowCells_(arr) {
  return arr.map(function(v) { return sanitizeSpreadsheetCell_(v); });
}

function getScriptPropOrFallback_(propName, fallbackVal) {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService && typeof PropertiesService.getScriptProperties === 'function') {
      var props = PropertiesService.getScriptProperties();
      var v = props ? props.getProperty(propName) : '';
      if (v && String(v).trim()) return String(v).trim();
    }
  } catch (e) {}
  return fallbackVal;
}

function isValidEmailServer_(email) {
  var s = String(email || '').trim();
  if (!s || s.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

var FORBIDDEN_BODY_KEYS_ = {
  '__proto__': true,
  'constructor': true,
  'prototype': true,
  'action': true,
  'token': true,
  'item': true
};

function hasDangerousProtoKeys_(obj) {
  if (!obj || typeof obj !== 'object') return false;
  return Object.prototype.hasOwnProperty.call(obj, '__proto__') ||
    Object.prototype.hasOwnProperty.call(obj, 'constructor') ||
    Object.prototype.hasOwnProperty.call(obj, 'prototype');
}

function mergeBodyItemSafely_(body) {
  if (!body || !body.item || typeof body.item !== 'object' || Array.isArray(body.item)) return;
  var keys = Object.keys(body.item);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (FORBIDDEN_BODY_KEYS_[k] || !Object.prototype.hasOwnProperty.call(body.item, k)) continue;
    if (body[k] === undefined) {
      body[k] = body.item[k];
    }
  }
}

var VALID_ATEND_STATUS_ = { 'Pendente': true, 'Pago': true, 'Recebido': true, 'Cancelado': true };
var VALID_AGEND_STATUS_ = { 'Agendado': true, 'Realizado': true, 'Cancelado': true, 'Ausência': true, 'Férias': true };

function isValidNonNegativeValor_(val, allowEmpty) {
  if (val === undefined || val === null || val === '') return !!allowEmpty;
  if (typeof val === 'number') return isFinite(val) && val >= 0;
  var s = String(val).trim().replace(/[R$\s\u00A0]/g, '');
  if (!s) return !!allowEmpty;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return false;
  if (s.indexOf(',') > -1) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(s)) return false;
  var n = Number(s);
  return isFinite(n) && n >= 0;
}

function validateStringLen_(val, maxLen) {
  if (val === undefined || val === null) return true;
  return String(val).length <= maxLen;
}

var ALLOWED_CONFIG_KEYS_ = {
  OrganizadorPrincipal: true,
  GoogleAgendaID: true,
  EnderecoBase: true,
  ConsumoCarroKmL: true,
  ConsumoKmL: true,
  PrecoGasolina: true,
  NotificacoesPorEmail: true,
  NomeProfissional: true,
  Documento: true,
  EmailGoogle: true,
  Telefone: true,
  CoresPacientes: true,
  AtalhosEstadoClinico: true,
  AtalhosCondutas: true,
  AtalhosObservacoes: true,
  AssinaturaDigital: true
};

var TOKEN_MAX_ATTEMPTS = 10;
var TOKEN_LOCKOUT_SECONDS = 900; // 15 minutos
var _localTokenFailFallback_ = { count: 0, expires: 0 };

function getTokenMaxAttempts_() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService && typeof PropertiesService.getScriptProperties === 'function') {
      var props = PropertiesService.getScriptProperties();
      var raw = props ? props.getProperty('TOKEN_MAX_ATTEMPTS') : '';
      var n = parseInt(raw || '', 10);
      if (isFinite(n) && n > 0) return n;
    }
  } catch (e) {}
  return TOKEN_MAX_ATTEMPTS;
}

function readTokenFailCount_() {
  var key = 'auth_token_fail_v1';
  try {
    if (typeof CacheService !== 'undefined' && CacheService && typeof CacheService.getScriptCache === 'function') {
      var c = CacheService.getScriptCache();
      if (c) {
        var raw = c.get(key);
        return raw ? (parseInt(raw, 10) || 0) : 0;
      }
    }
  } catch (e) {}
  if (_localTokenFailFallback_.expires > Date.now()) return _localTokenFailFallback_.count || 0;
  return 0;
}

function writeTokenFailCount_(count) {
  var key = 'auth_token_fail_v1';
  try {
    if (typeof CacheService !== 'undefined' && CacheService && typeof CacheService.getScriptCache === 'function') {
      var c = CacheService.getScriptCache();
      if (c) {
        if (count <= 0) c.remove(key);
        else c.put(key, String(count), TOKEN_LOCKOUT_SECONDS);
        return;
      }
    }
  } catch (e) {}
  if (count <= 0) {
    _localTokenFailFallback_ = { count: 0, expires: 0 };
  } else {
    var exp = _localTokenFailFallback_.expires > Date.now()
      ? _localTokenFailFallback_.expires
      : (Date.now() + TOKEN_LOCKOUT_SECONDS * 1000);
    _localTokenFailFallback_ = { count: count, expires: exp };
  }
}

function constantTimeEquals_(a, b) {
  var sa = String(a || '');
  var sb = String(b || '');
  if (sa.length !== sb.length) return false;
  var diff = 0;
  for (var i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function getConfiguredAccessToken_() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService && typeof PropertiesService.getScriptProperties === 'function') {
      var props = PropertiesService.getScriptProperties();
      return String((props && props.getProperty(PROP_ACCESS_TOKEN)) || '').trim();
    }
  } catch (e) {}
  return '';
}

function isAuthorizedRequest_(providedToken) {
  var expected = getConfiguredAccessToken_();
  // Sem ACCESS_TOKEN configurado a API nunca fica aberta (dados clínicos sensíveis).
  if (!expected) return { ok: false, tokenConfigured: false, rateLimited: false };
  var maxAttempts = getTokenMaxAttempts_();
  if (readTokenFailCount_() >= maxAttempts) {
    try { console.warn('ACCESS_TOKEN rate limit ativo.'); } catch (eRlLog) {}
    return { ok: false, tokenConfigured: true, rateLimited: true };
  }
  var provided = String(providedToken || '').trim();
  if (!provided || !constantTimeEquals_(provided, expected)) {
    var fails = readTokenFailCount_() + 1;
    writeTokenFailCount_(fails);
    return { ok: false, tokenConfigured: true, rateLimited: fails >= maxAttempts };
  }
  writeTokenFailCount_(0);
  return { ok: true, tokenConfigured: true, rateLimited: false };
}

/**
 * Execute 1 vez no editor do Apps Script para ativar a chave privada (ACCESS_TOKEN).
 * Depois, configure o token gerado em:
 * - App Atendimentos > Configurações > Chave de Acesso Privada
 * - Matrix Finance > Backup & Conexões > Token FisioFlow
 */
function ativarProtecaoPorToken(tokenPersonalizado) {
  var token = String(tokenPersonalizado || '').trim();
  if (!token) {
    token = 'sc_' + Utilities.getUuid().replace(/-/g, '');
  }
  PropertiesService.getScriptProperties().setProperty(PROP_ACCESS_TOKEN, token);
  Logger.log('ACCESS_TOKEN ativado com sucesso.');
  return token;
}

function desativarProtecaoPorToken() {
  PropertiesService.getScriptProperties().deleteProperty(PROP_ACCESS_TOKEN);
  Logger.log('ACCESS_TOKEN removido.');
}

function ensureHeaders_(sheet, expectedHeaders) {
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(expectedHeaders);
    sheet.setFrozenRows(1);
    return;
  }
  var maxCols = sheet.getMaxColumns();
  if (maxCols < expectedHeaders.length) {
    sheet.insertColumnsAfter(maxCols, expectedHeaders.length - maxCols);
  }
  var currentHeaders = sheet.getRange(1, 1, 1, expectedHeaders.length).getValues()[0];
  var matches = expectedHeaders.every(function(h, i) { return currentHeaders[i] === h; });
  if (!matches) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
  }
}

function getSheet_(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  } else {
    ensureHeaders_(sheet, headers);
  }
  return sheet;
}

function getAtendSheet_() { return getSheet_(SHEET_ATEND, ATEND_HEADERS); }
function getPacSheet_()   { return getSheet_(SHEET_PAC, PAC_HEADERS); }
function getEvoSheet_()   { return getSheet_(SHEET_EVO, EVO_HEADERS); }
function getAgendSheet_() { return getSheet_(SHEET_AGEND, AGEND_HEADERS); }
function getCnpjSheet_()  { return getSheet_(SHEET_CNPJ, CNPJ_HEADERS); }

/** Remove automaticamente da planilha abas desnecessárias (ex.: Exercícios e Rotinas) */
function cleanupUnusedSheets_() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return;
    var toDelete = ['Exercicios', 'exercicios', 'Rotinas', 'rotinas'];
    toDelete.forEach(function(sName) {
      var sh = ss.getSheetByName(sName);
      if (sh && ss.getSheets().length > 1) {
        ss.deleteSheet(sh);
      }
    });
  } catch (e) {}
}

function getConfigSheet_() {
  var sheet = getSheet_(SHEET_CONFIG, CONFIG_HEADERS);
  // Otimização: se a aba de configurações já possui o cabeçalho e as chaves padrão, retorna imediatamente sem escritas ou locks
  if (sheet.getLastRow() >= 7) {
    return sheet;
  }

  var data = sheet.getDataRange().getValues();
  var existingKeys = {};
  for (var i = 1; i < data.length; i++) {
    if (data[i][0]) existingKeys[String(data[i][0])] = true;
  }

  var nowIso = new Date().toISOString();
  var cfgOrgEmail = getScriptPropOrFallback_('ORGANIZER_EMAIL', APP_ORGANIZER_EMAIL);
  var cfgCalId = getScriptPropOrFallback_('CALENDAR_ID', DEFAULT_CALENDAR_ID);
  var cfgBaseAddr = getScriptPropOrFallback_('BASE_ADDRESS', 'Rua Maracaju, 88 - Vila Tibério, Ribeirão Preto - SP');
  var defaultConfigs = [
    ['OrganizadorPrincipal', cfgOrgEmail, 'E-mail da fisioterapeuta proprietária e organizadora do aplicativo', nowIso],
    ['GoogleAgendaID', cfgCalId, 'ID da agenda onde os atendimentos são gravados diretamente', nowIso],
    ['EnderecoBase', cfgBaseAddr, 'Endereço base / residencial para rotas e deslocamento', nowIso],
    ['ConsumoCarroKmL', 14, 'Consumo do carro na cidade (km por litro) para cálculo de deslocamento', nowIso],
    ['PrecoGasolina', 6.10, 'Preço de referência do litro de combustível em R$', nowIso],
    ['NotificacoesPorEmail', 'Desativado (gravação direta)', 'Agendamento direto na agenda sem envio de convites ou emails', nowIso]
  ];

  var toAppend = [];
  defaultConfigs.forEach(function(cfg) {
    if (!existingKeys[cfg[0]]) {
      toAppend.push(cfg);
    }
  });

  if (toAppend.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, CONFIG_HEADERS.length).setValues(toAppend);
  }

  try {
    sheet.getRange(1, 1, 1, CONFIG_HEADERS.length).setFontWeight('bold');
  } catch (eFmt) {}

  return sheet;
}

/**
 * Menu personalizado na barra do Google Sheets para facilitar a verificação
 * da organizadora Scarlet Santos e testes de autorização.
 */
function onOpen() {
  try {
    var ui = SpreadsheetApp.getUi();
    ui.createMenu('📅 Fisioterapia (Scarlet)')
      .addItem('👤 Verificar Organizador & Agenda', 'menuVerificarOrganizador')
      .addItem('🔑 Autorizar Google Agenda', 'autorizarGoogleAgenda')
      .addItem('📋 Atualizar Cabeçalhos das Abas (SPO2/Obs)', 'atualizarCabecalhosPlanilha')
      .addItem('⚙️ Atualizar Aba de Configurações', 'menuAtualizarConfiguracoes')
      .addToUi();
  } catch (e) {}
}

function menuVerificarOrganizador() {
  var ui = SpreadsheetApp.getUi();
  var effectiveEmail = '';
  try { effectiveEmail = Session.getEffectiveUser().getEmail(); } catch (e) {}
  var activeUserEmail = '';
  try { activeUserEmail = Session.getActiveUser().getEmail(); } catch (e2) {}
  var resolved = resolveUserCalendar_(DEFAULT_CALENDAR_ID);

  var msg = '👤 Organizadora Principal: ' + APP_ORGANIZER_EMAIL + '\n' +
    '🔑 Conta executando o script: ' + (effectiveEmail || '(não identificada)') + '\n' +
    '📅 Agenda alvo: ' + DEFAULT_CALENDAR_ID + '\n\n';

  if (effectiveEmail && effectiveEmail.toLowerCase() === APP_ORGANIZER_EMAIL.toLowerCase()) {
    msg += '✅ PERFEITO! O script está rodando nativamente na conta de Scarlet Santos.\n' +
      'Os agendamentos são gravados diretamente na agenda principal sem passar por e-mail nenhum.';
  } else if (resolved.isDirectShared) {
    msg += '✅ COMPARTILHADA! A agenda de Scarlet foi compartilhada com a conta executora.\n' +
      'Os agendamentos são gravados diretamente na agenda de Scarlet sem envio de convites por e-mail.';
  } else {
    msg += 'ℹ️ O script está sendo executado por ' + (effectiveEmail || 'outra conta') + '.\n' +
      'Para que os eventos fiquem nativamente com Scarlet como organizadora direta:\n\n' +
      'Opção 1 (Recomendada): Scarlet abre esta planilha, clica em Extensões > Apps Script > Implantar > Nova Implantação ("Executar como: Eu") e cola a nova URL no app.\n\n' +
      'Opção 2: Scarlet abre calendar.google.com, vai na agenda dela > Compartilhar > adiciona ' + effectiveEmail + ' com permissão "Fazer alterações nos eventos".';
  }

  ui.alert('Status do Organizador & Google Agenda', msg, ui.ButtonSet.OK);
}

function menuAtualizarConfiguracoes() {
  getConfigSheet_();
  SpreadsheetApp.getUi().alert('Configurações atualizadas com sucesso na aba "' + SHEET_CONFIG + '".');
}

function atualizarCabecalhosPlanilha() {
  getAtendSheet_();
  getPacSheet_();
  getEvoSheet_();
  getAgendSheet_();
  getConfigSheet_();
  SpreadsheetApp.getUi().alert('✅ Cabeçalhos da planilha verificados e atualizados com sucesso (incluindo SPO2 e Observações na aba Evoluções)!');
}

function getTimeZone_() {
  try {
    return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || 'America/Sao_Paulo';
  } catch(e) {
    return 'America/Sao_Paulo';
  }
}

function formatCellValue_(header, value) {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    var tz = getTimeZone_();
    if (header === 'Data' || header === 'DataPagamento' || header === 'DataNascimento' || header === 'ReajusteData' || header === 'ValorAnteriorAte') {
      return Utilities.formatDate(value, tz, 'yyyy-MM-dd');
    }
    if (header === 'Hora') {
      return Utilities.formatDate(value, tz, 'HH:mm');
    }
    // Protege chaves de configuração numéricas que o Sheets pode converter em data por locale pt-BR (ex: '6.10' virando 06/10)
    if (header === 'Valor' && value.getFullYear && value.getFullYear() > 2000) {
      var d = value.getDate();
      var m = value.getMonth() + 1;
      if ((m === 10 && d === 6) || (m === 6 && d === 10)) return 6.10;
    }
    return Utilities.formatDate(value, tz, "yyyy-MM-dd'T'HH:mm:ss");
  }
  return value;
}

function sheetToObjects_(sheet) {
  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var rows = [];
  for (var i = 1; i < data.length; i++) {
    var obj = {};
    for (var j = 0; j < headers.length; j++) {
      obj[headers[j]] = formatCellValue_(headers[j], data[i][j]);
    }
    // Protege PrecoGasolina caso o Google Sheets tenha formatado como data
    if (obj['Chave'] === 'PrecoGasolina' && (typeof obj['Valor'] === 'string' && /^\d{4}-\d{2}-\d{2}/.test(obj['Valor']))) {
      obj['Valor'] = 6.10;
    }
    rows.push(obj);
  }
  return rows;
}

function getRowObjectById_(sheet, id) {
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return null;
  var headers = data[0];
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      var obj = {};
      for (var j = 0; j < headers.length; j++) {
        obj[headers[j]] = formatCellValue_(headers[j], data[i][j]);
      }
      return obj;
    }
  }
  return null;
}

function deleteRowById_(sheet, id) {
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return null;
  var headers = data[0];
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      var rowObj = {};
      for (var h = 0; h < headers.length; h++) {
        rowObj[headers[h]] = data[i][h];
      }
      sheet.deleteRow(i + 1);
      return rowObj;
    }
  }
  return null;
}

/**
 * Atualiza múltiplos campos de uma linha identificada por id em uma única operação de leitura e gravação no Sheets.
 * Reduz N leituras e N gravações a apenas 1 leitura e 1 gravação por linha.
 */
function updateRowObjectById_(sheet, id, fieldsObj) {
  if (!fieldsObj || typeof fieldsObj !== 'object') return null;
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return null;
  var headers = data[0];
  var colMap = {};
  for (var c = 0; c < headers.length; c++) {
    colMap[headers[c]] = c;
  }
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      var changed = false;
      for (var key in fieldsObj) {
        if (fieldsObj.hasOwnProperty(key)) {
          var colIdx = colMap[key];
          if (colIdx !== undefined && colIdx >= 0) {
            data[i][colIdx] = sanitizeSpreadsheetCell_(fieldsObj[key]);
            changed = true;
          }
        }
      }
      if (changed) {
        sheet.getRange(i + 1, 1, 1, headers.length).setValues([data[i]]);
      }
      var rowObj = {};
      for (var h = 0; h < headers.length; h++) {
        rowObj[headers[h]] = data[i][h];
      }
      return rowObj;
    }
  }
  return null;
}

function updateRowsObjectByIds_(sheet, ids, fieldsObj) {
  if (!Array.isArray(ids) || !ids.length || !fieldsObj || typeof fieldsObj !== 'object') return [];
  var idSet = {};
  for (var k = 0; k < ids.length; k++) {
    idSet[String(ids[k])] = true;
  }
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  var headers = data[0];
  var colMap = {};
  for (var c = 0; c < headers.length; c++) {
    colMap[headers[c]] = c;
  }
  var updatedIds = [];
  for (var i = 1; i < data.length; i++) {
    var rowId = String(data[i][0]);
    if (!idSet[rowId]) continue;
    var changed = false;
    for (var key in fieldsObj) {
      if (fieldsObj.hasOwnProperty(key)) {
        var colIdx = colMap[key];
        if (colIdx !== undefined && colIdx >= 0) {
          data[i][colIdx] = sanitizeSpreadsheetCell_(fieldsObj[key]);
          changed = true;
        }
      }
    }
    if (changed) {
      sheet.getRange(i + 1, 1, 1, headers.length).setValues([data[i]]);
    }
    updatedIds.push(rowId);
  }
  return updatedIds;
}

/** Remove TODAS as linhas cujo valor na coluna colIndex (0-based) seja igual a value. */
function deleteRowsByField_(sheet, colIndex, value) {
  var data = sheet.getDataRange().getValues();
  for (var i = data.length - 1; i >= 1; i--) {
    if (String(data[i][colIndex]) === String(value)) {
      sheet.deleteRow(i + 1);
    }
  }
}

/** Apaga todos os itens de rotina de um paciente num rótulo específico (vazio = "principal"). */
function deleteRoutineByLabel_(pacienteId, rotulo) {
  var sheet = getRotSheet_();
  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var cPac = headers.indexOf('PacienteID');
  var cRot = headers.indexOf('Rotulo');
  var alvo = String(rotulo || '');
  for (var i = data.length - 1; i >= 1; i--) {
    var rot = cRot > -1 ? String(data[i][cRot] || '') : '';
    if (String(data[i][cPac]) === String(pacienteId) && rot === alvo) {
      sheet.deleteRow(i + 1);
    }
  }
}

/** Renomeia o rótulo de todos os itens de um paciente que estejam no rótulo antigo. */
function renameRoutineLabel_(pacienteId, rotuloAntigo, rotuloNovo) {
  var sheet = getRotSheet_();
  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var cPac = headers.indexOf('PacienteID');
  var cRot = headers.indexOf('Rotulo');
  if (cRot === -1) return;
  var de = String(rotuloAntigo || '');
  for (var i = 1; i < data.length; i++) {
    var rot = String(data[i][cRot] || '');
    if (String(data[i][cPac]) === String(pacienteId) && rot === de) {
      sheet.getRange(i + 1, cRot + 1).setValue(rotuloNovo || '');
    }
  }
}

function updateFieldById_(sheet, id, colName, value) {
  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var col = headers.indexOf(colName) + 1;
  if (col === 0) return;
  var safeValue = sanitizeSpreadsheetCell_(value);
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      sheet.getRange(i + 1, col).setValue(safeValue);
      break;
    }
  }
}

/** Atualiza todas as linhas onde matchColName == matchVal, definindo targetColName = newVal. */
function updateRowsByField_(sheet, matchColName, matchVal, targetColName, newVal) {
  if (!matchVal) return;
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return;
  var headers = data[0];
  var cMatch = headers.indexOf(matchColName);
  var cTarget = headers.indexOf(targetColName);
  if (cMatch === -1 || cTarget === -1) return;
  var targetStr = String(matchVal).trim();
  var safeNewVal = sanitizeSpreadsheetCell_(newVal);
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][cMatch] || '').trim() === targetStr) {
      sheet.getRange(i + 1, cTarget + 1).setValue(safeNewVal);
    }
  }
}

function updateAtendField_(id, colName, value) {
  updateFieldById_(getAtendSheet_(), id, colName, value);
}

/* ---------- Integração Google Agenda (CalendarApp) ---------- */
/**
 * Execute esta função uma vez pelo botão "Executar" no editor do Apps Script
 * para autorizar o acesso automático ao Google Agenda (CalendarApp).
 */
function autorizarGoogleAgenda() {
  var cal = CalendarApp.getDefaultCalendar();
  Logger.log('Google Agenda autorizado com sucesso: ' + (cal ? cal.getName() : 'OK'));
}

/**
 * DIAGNÓSTICO (rodar no editor do Apps Script, não no app).
 * Selecione a função "diagnosticarAgenda" e clique em Executar: o log mostra
 * qual conta o script está usando e se a agenda da Scarlet está acessível.
 */
function diagnosticarAgenda() {
  var linhas = [];
  function log(msg) { linhas.push(msg); Logger.log(msg); }

  log('=== Diagnóstico do Google Agenda ===');
  log('Agora: ' + new Date().toString());
  log('Agenda esperada (constante): ' + AGENDA_SCARLET_EMAIL);

  try { log('Usuário efetivo: ' + (Session.getEffectiveUser().getEmail() || '(vazio)')); }
  catch (e1) { log('Usuário efetivo: ERRO ' + e1.message); }
  try { log('Usuário ativo: ' + (Session.getActiveUser().getEmail() || '(vazio)')); }
  catch (e2) { log('Usuário ativo: ERRO ' + e2.message); }

  try {
    var padrao = CalendarApp.getDefaultCalendar();
    log('Agenda padrão: ' + (padrao ? padrao.getId() + ' | ' + padrao.getName() : 'null'));
  } catch (e3) {
    log('Agenda padrão: ERRO ' + e3.message + '  -> falta autorizar o CalendarApp (rodar autorizarGoogleAgenda).');
  }

  try {
    var todas = CalendarApp.getAllCalendars() || [];
    log('Agendas acessíveis: ' + todas.length);
    for (var i = 0; i < todas.length; i++) {
      log('  [' + i + '] ' + todas[i].getId() + ' | ' + todas[i].getName());
    }
  } catch (e4) { log('Agendas acessíveis: ERRO ' + e4.message); }

  try {
    var r = resolveUserCalendar_(AGENDA_SCARLET_EMAIL);
    log('Resolução para ' + AGENDA_SCARLET_EMAIL + ': mode=' + r.mode +
        ' | calendário=' + (r.cal ? 'OK' : 'null') +
        ' | calendarId=' + r.calendarId +
        ' | aviso=' + (r.warning || '-'));
    if (r.cal) {
      try {
        var evs = r.cal.getEventsForDay(new Date());
        log('Eventos de hoje na agenda resolvida: ' + evs.length);
        for (var k = 0; k < Math.min(evs.length, 5); k++) {
          log('  - ' + evs[k].getTitle() + ' @ ' + evs[k].getStartTime());
        }
      } catch (e5) { log('Eventos de hoje: ERRO ' + e5.message); }
    }
  } catch (e6) { log('Resolução: ERRO ' + e6.message); }

  log('=== fim do diagnóstico (copie este log) ===');
  return linhas.join('\n');
}

function pad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

function parseScheduleDates_(dataStr, horaStr, duracaoMin) {
  var dParts = String(dataStr || '').split('-');
  if (dParts.length !== 3) return null;
  var y = parseInt(dParts[0], 10);
  var m = parseInt(dParts[1], 10);
  var d = parseInt(dParts[2], 10);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return null;

  var horaClean = String(horaStr || '').trim().toLowerCase();
  var isAllDay = !horaClean || horaClean.indexOf('dia') !== -1 || horaClean.indexOf('inteiro') !== -1 || horaClean === 'bloqueio';

  var hh = 9;
  var mm = 0;
  var dur = parseInt(duracaoMin, 10);

  if (isAllDay) {
    hh = 8;
    mm = 0;
    if (!dur || dur <= 0) dur = 720; // 08:00 às 20:00 (12 horas)
  } else {
    var hParts = horaClean.split(':');
    hh = parseInt(hParts[0] || '9', 10);
    mm = parseInt(hParts[1] || '0', 10);
    if (isNaN(hh) || isNaN(mm)) {
      hh = 8;
      mm = 0;
      if (!dur || dur <= 0) dur = 720;
    } else {
      if (!dur || dur <= 0) dur = 50;
    }
  }

  var tz = 'America/Sao_Paulo';
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss && ss.getSpreadsheetTimeZone()) {
      tz = ss.getSpreadsheetTimeZone();
    }
  } catch (e) {}

  var dateFormatted = dParts[0] + '-' + pad2_(m) + '-' + pad2_(d) + ' ' + pad2_(hh) + ':' + pad2_(mm) + ':00';
  var start = null;
  try {
    start = Utilities.parseDate(dateFormatted, tz, 'yyyy-MM-dd HH:mm:ss');
  } catch (e2) {}

  if (!start || isNaN(start.getTime())) {
    start = new Date(y, m - 1, d, hh, mm, 0);
  }
  if (!start || isNaN(start.getTime())) return null;

  var end = new Date(start.getTime() + dur * 60000);
  return { start: start, end: end };
}

var _resolvedCalendarCache = {};

function isForbiddenDevCalendar_(calOrEmail) {
  if (!calOrEmail) return false;
  var em = (typeof calOrEmail === 'string' ? calOrEmail : (calOrEmail.getId ? calOrEmail.getId() : '')).toLowerCase();
  return em.indexOf('matheusrodrigues1917@usp.br') !== -1 || em.indexOf('@usp.br') !== -1;
}

function getPatientCalendarColorId_(patientIdOrName) {
  var str = String(patientIdOrName || 'Paciente').trim().toLowerCase();
  var hash = 0;
  for (var i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return String((Math.abs(hash) % 11) + 1);
}

function resolveUserCalendar_(calendarId) {
  var cid = String(calendarId || DEFAULT_CALENDAR_ID || '').trim().toLowerCase();
  if (_resolvedCalendarCache[cid]) {
    return _resolvedCalendarCache[cid];
  }

  var defaultCal = null;
  try {
    var rawDef = CalendarApp.getDefaultCalendar();
    if (rawDef && !isForbiddenDevCalendar_(rawDef)) {
      defaultCal = rawDef;
    }
  } catch (e) {}

  var effectiveEmail = '';
  try { effectiveEmail = Session.getEffectiveUser().getEmail().toLowerCase(); } catch (e2) {}

  var KNOWN_SCARLET_EMAILS = [AGENDA_SCARLET_EMAIL];
  var isTargetScarlet = KNOWN_SCARLET_EMAILS.indexOf(cid) !== -1;
  var isCallerScarlet = effectiveEmail && (KNOWN_SCARLET_EMAILS.indexOf(effectiveEmail) !== -1);

  // Se executado pela conta de desenvolvimento (USP), nunca permite usar a agenda USP como default
  if (isForbiddenDevCalendar_(effectiveEmail)) {
    defaultCal = null;
  }

  // 1. Se executado nativamente pela conta de Scarlet Santos
  var isOwner = isCallerScarlet || (effectiveEmail && effectiveEmail === cid);
  if (isOwner && defaultCal) {
    var resNative = {
      cal: defaultCal,
      calendarId: cid,
      isOwner: true,
      isDirectShared: false,
      mode: 'direct_native'
    };
    _resolvedCalendarCache[cid] = resNative;
    return resNative;
  }

  // 2. Se for especificada a agenda de Scarlet e ela estiver compartilhada diretamente com permissão de edição
  var emailsToTry = [cid];
  if (isTargetScarlet) {
    KNOWN_SCARLET_EMAILS.forEach(function(em) {
      if (emailsToTry.indexOf(em) === -1) emailsToTry.push(em);
    });
  }

  for (var i = 0; i < emailsToTry.length; i++) {
    var target = emailsToTry[i];
    if (isForbiddenDevCalendar_(target)) continue;
    var customCal = null;
    try {
      customCal = CalendarApp.getCalendarById(target);
    } catch (e3) {}
    if (customCal && !isForbiddenDevCalendar_(customCal)) {
      var resCustom = {
        cal: customCal,
        calendarId: target,
        isOwner: false,
        isDirectShared: true,
        mode: 'direct_shared'
      };
      _resolvedCalendarCache[cid] = resCustom;
      return resCustom;
    }
  }

  // Busca inteligente em todas as agendas acessíveis pelo usuário executor (CalendarApp.getAllCalendars)
  try {
    var allCals = CalendarApp.getAllCalendars() || [];
    for (var cIdx = 0; cIdx < allCals.length; cIdx++) {
      var c = allCals[cIdx];
      if (!c || isForbiddenDevCalendar_(c)) continue;
      var cIdLow = String(c.getId() || '').toLowerCase();
      var cNameLow = String(c.getName() || '').toLowerCase();
      if (cIdLow === cid || cNameLow === cid || (isTargetScarlet && (cNameLow.indexOf('scarlet') > -1 || cIdLow.indexOf('scarlet') > -1))) {
        var resSmart = {
          cal: c,
          calendarId: c.getId(),
          isOwner: false,
          isDirectShared: true,
          mode: 'direct_shared'
        };
        _resolvedCalendarCache[cid] = resSmart;
        return resSmart;
      }
    }
  } catch (eAll) {}

  // 3. Não achou a agenda da Scarlet: NÃO grava em outra conta (o evento ficaria fora da agenda dela).
  if (isForbiddenDevCalendar_(effectiveEmail) || !defaultCal || isForbiddenDevCalendar_(defaultCal)) {
    var resBlocked = {
      cal: null,
      calendarId: cid || APP_ORGANIZER_EMAIL,
      targetGuest: APP_ORGANIZER_EMAIL,
      isOwner: false,
      isDirectShared: false,
      mode: 'blocked_dev_account',
      warning: 'Agenda de Scarlet (' + APP_ORGANIZER_EMAIL + ') não encontrada com permissão de escrita. Bloqueada criação de eventos na conta do desenvolvedor (USP).'
    };
    _resolvedCalendarCache[cid] = resBlocked;
    return resBlocked;
  }

  var resFallback = {
    cal: null,
    calendarId: AGENDA_SCARLET_EMAIL,
    targetGuest: AGENDA_SCARLET_EMAIL,
    isOwner: false,
    isDirectShared: false,
    mode: 'blocked_outra_conta',
    warning: 'Este app só grava na agenda de ' + AGENDA_SCARLET_EMAIL + '. A conta logada (' + (effectiveEmail || 'desconhecida') + ') não tem essa agenda com permissão de escrita — publique o app logado na conta da Scarlet e rode autorizarGoogleAgenda. Nada foi gravado em outra agenda.'
  };
  _resolvedCalendarCache[cid] = resFallback;
  return resFallback;
}

/** Preenche automaticamente endereço, telefone e NomeFantasia do paciente caso não venham no payload. */
function enrichScheduleItemWithPatient_(item) {
  if (!item) return item;
  if ((!item.endereco || !item.telefone || !item.pacienteDisplay) && item.pacienteId) {
    try {
      var pRow = getRowObjectById_(getPacSheet_(), item.pacienteId);
      if (pRow) {
        if (!item.pacienteDisplay) {
          item.pacienteDisplay = pRow.NomeFantasia || pRow.Nome || item.pacienteNome || 'Paciente';
        }
        if (!item.telefone && pRow.Telefone) {
          item.telefone = String(pRow.Telefone);
        }
        if (!item.endereco) {
          var locParts = [pRow.Endereco, pRow.Bairro, pRow.Cidade].filter(function(x) { return !!x; });
          item.endereco = locParts.join(', ');
        }
      }
    } catch (e) {}
  }
  return item;
}

/** Bloqueio de agenda (férias / ausência), não um atendimento de paciente. */
function isBlockItem_(item) {
  return !!item && (item.pacienteId === '__BLOQUEIO__' || item.status === 'Ausência' || item.status === 'Férias' || item.tipo === 'Bloqueio');
}

function buildCalendarTitleAndDesc_(item) {
  var isBlock = isBlockItem_(item);
  if (isBlock) {
    var bTitle = (item.pacienteNome || '🏖️ Férias');
    if (item.observacao) bTitle += ': ' + item.observacao;
    var bLines = [
      '🚫 Bloqueio de Horário / Ausência de Trabalho',
      'Tipo: ' + (item.pacienteNome || 'Férias / Ausência'),
      'Motivo: ' + (item.observacao || 'Registrado no App Fisioterapia'),
      'Organizadora: ' + APP_ORGANIZER_EMAIL,
      'Sincronizado automaticamente (sem envio de e-mails).'
    ];
    return {
      title: bTitle,
      description: bLines.join('\n'),
      location: ''
    };
  }

  // Formato estrito exigido pelo usuário: "nome do paciente" e só
  var title = item.pacienteDisplay || item.pacienteNome || 'Paciente';
  var descLines = [
    'Paciente: ' + (item.pacienteNome || item.pacienteDisplay || ''),
    'Organizadora: ' + APP_ORGANIZER_EMAIL
  ];
  if (item.telefone) descLines.push('Telefone: ' + item.telefone);
  if (item.observacao) descLines.push('Observações: ' + item.observacao);
  descLines.push('Sincronizado diretamente pelo App Fisioterapia (sem envio de e-mails).');

  return {
    title: title,
    description: descLines.join('\n'),
    location: item.endereco || ''
  };
}

function createCalendarEventForSchedule_(item) {
  try {
    enrichScheduleItemWithPatient_(item);
    var dates = parseScheduleDates_(item.data, item.hora, item.duracaoMin);
    if (!dates) return { eventId: '', warning: 'Data/hora inválida para o Google Agenda.' };
    var resolved = resolveUserCalendar_(item.calendarId);
    if (!resolved.cal || isForbiddenDevCalendar_(resolved.cal)) {
      return { eventId: '', warning: resolved.warning || 'Agenda de Scarlet não autorizada para escrita direta. Bloqueada gravação na conta pessoal do desenvolvedor.' };
    }

    var calData = buildCalendarTitleAndDesc_(item);
    var opts = {
      location: calData.location,
      description: calData.description,
      sendInvites: false
    };
    if (resolved.targetGuest && !resolved.isOwner && !resolved.isDirectShared) {
      opts.guests = resolved.targetGuest;
    }

    var ev = null;
    try {
      ev = resolved.cal.createEvent(calData.title, dates.start, dates.end, opts);
    } catch (writeErr) {
      return { eventId: '', warning: 'Erro ao gravar na agenda da Scarlet: ' + (writeErr.message || String(writeErr)) };
    }

    if (ev) {
      if (!isBlockItem_(item)) {
        try {
          var pKey = item.pacienteId || item.pacienteDisplay || item.pacienteNome || '';
          ev.setColor(getPatientCalendarColorId_(pKey));
        } catch (colorErr) {}
        try { ev.addPopupReminder(30); } catch (remErr) {}
      }
      return { eventId: ev.getId(), warning: '' };
    }
    return { eventId: '', warning: 'Não foi possível gerar evento no Google Agenda.' };
  } catch (err) {
    return { eventId: '', warning: err.message || String(err) };
  }
}

function updateCalendarEventForSchedule_(item) {
  try {
    enrichScheduleItemWithPatient_(item);
    if (item.status === 'Cancelado') {
      var remocao = 'not_found';
      if (item.calendarEventId) {
        remocao = deleteCalendarEventForSchedule_(item.calendarEventId, item.calendarId);
      }
      // Apaga também duplicatas do mesmo evento (mesmo título ou paciente + horário):
      // foi assim que "cancelava e continuava na agenda" — sobrava uma cópia sem vínculo.
      var duplicatasRemovidas = 0;
      for (var dupTry = 0; dupTry < 4; dupTry++) {
        var achadoCancel = findCalendarEventIdByContent_(item);
        if (!achadoCancel) break;
        if (deleteCalendarEventForSchedule_(achadoCancel, item.calendarId) !== 'deleted') break;
        duplicatasRemovidas++;
      }
      if (remocao === 'not_found' && duplicatasRemovidas > 0) remocao = 'deleted';
      if (remocao === 'error') {
        return {
          eventId: item.calendarEventId || '',
          warning: 'O evento continua no Google Agenda: sem permissão para apagá-lo. Rode autorizarGoogleAgenda no editor do Apps Script e teste a conexão.'
        };
      }
      return { eventId: '', warning: '' };
    }
    if (!item.calendarEventId) {
      return createCalendarEventForSchedule_(item);
    }
    var dates = parseScheduleDates_(item.data, item.hora, item.duracaoMin);
    if (!dates) return { eventId: item.calendarEventId, warning: 'Data/hora inválida: o evento não foi atualizado no Google Agenda.' };
    var resolved = resolveUserCalendar_(item.calendarId);
    if (!resolved.cal || isForbiddenDevCalendar_(resolved.cal)) {
      return { eventId: item.calendarEventId, warning: 'Edição na conta USP bloqueada.' };
    }

    var ev = null;
    try { ev = resolved.cal.getEventById(item.calendarEventId); } catch (e) {}
    if (!ev) {
      return createCalendarEventForSchedule_(item);
    }

    var calData = buildCalendarTitleAndDesc_(item);

    ev.setTitle(calData.title);
    ev.setTime(dates.start, dates.end);
    if (item.endereco !== undefined) ev.setLocation(calData.location);
    ev.setDescription(calData.description);
    if (!isBlockItem_(item)) {
      try {
        var pKey = item.pacienteId || item.pacienteDisplay || item.pacienteNome || '';
        ev.setColor(getPatientCalendarColorId_(pKey));
      } catch (colErr) {}
    }
    if (resolved.targetGuest && !resolved.isOwner && !resolved.isDirectShared) {
      try { ev.addGuest(resolved.targetGuest); } catch (gErr) {}
    }
    return { eventId: ev.getId(), warning: '' };
  } catch (err) {
    return { eventId: item.calendarEventId || '', warning: err.message || String(err) };
  }
}

/** Normaliza os valores crus da planilha (que o Sheets pode ter convertido em data/hora). */
function normalizarItemAgenda_(row, extra) {
  var item = {};
  if (row) {
    item.data = formatCellValue_('Data', row.Data);
    item.hora = formatCellValue_('Hora', row.Hora);
    item.duracaoMin = parseInt(row.DuracaoMin, 10) || 50;
    item.pacienteId = row.PacienteID || '';
    item.pacienteNome = row.PacienteNome || '';
    item.observacao = row.Observacao || '';
    item.calendarId = row.CalendarId || DEFAULT_CALENDAR_ID || 'primary';
    item.calendarEventId = row.CalendarEventId || '';
    item.status = row.Status || '';
  }
  if (extra) {
    for (var k in extra) {
      if (extra.hasOwnProperty(k) && extra[k] !== undefined) item[k] = extra[k];
    }
  }
  return item;
}

/**
 * Procura no Google Agenda o evento correspondente a um agendamento quando o id se perdeu
 * (ex.: eventos criados antes de o CalendarApp ser autorizado).
 * Casa pelo título exato ou pelo nome do paciente + horário de início exato.
 */
function findCalendarEventIdByContent_(item) {
  try {
    if (!item || !item.data) return '';
    var dates = parseScheduleDates_(item.data, item.hora, item.duracaoMin);
    if (!dates) return '';
    var alvoTitulo = String(buildCalendarTitleAndDesc_(item).title || '').trim();
    var alvoNome = String(item.pacienteDisplay || item.pacienteNome || '').trim().toLowerCase();

    var alvos = [];
    try {
      var r = resolveUserCalendar_(item.calendarId);
      if (r && r.cal) alvos.push(r.cal);
    } catch (e0) {}
    try {
      var todas = CalendarApp.getAllCalendars() || [];
      for (var i = 0; i < todas.length; i++) {
        var c = todas[i];
        if (!c || isForbiddenDevCalendar_(c)) continue;
        var jaTem = false;
        for (var j = 0; j < alvos.length; j++) { if (alvos[j].getId() === c.getId()) { jaTem = true; break; } }
        if (!jaTem) alvos.push(c);
      }
    } catch (eAll) {}

    for (var a = 0; a < alvos.length; a++) {
      var eventos = [];
      try { eventos = alvos[a].getEventsForDay(dates.start) || []; } catch (eDay) { continue; }
      for (var k = 0; k < eventos.length; k++) {
        var ev = eventos[k];
        var titulo = String(ev.getTitle() || '').trim();
        var inicio = ev.getStartTime();
        var mesmaHora = Math.abs(inicio.getTime() - dates.start.getTime()) < 60000;
        if ((alvoTitulo && titulo === alvoTitulo) || (alvoNome && titulo.toLowerCase().indexOf(alvoNome) !== -1 && mesmaHora)) {
          return ev.getId();
        }
      }
    }
  } catch (errHash) {}
  return '';
}

/**
 * Apaga um evento pelo id, tentando a agenda resolvida, todas as agendas acessíveis e a padrão.
 * Devolve 'deleted' | 'not_found' | 'error'.
 */
function deleteCalendarEventForSchedule_(eventId, calendarId) {
  if (!eventId) return 'not_found';

  var alvos = [];
  try {
    var resolvida = resolveUserCalendar_(calendarId);
    if (resolvida && resolvida.cal) alvos.push(resolvida.cal);
  } catch (e0) {}
  try {
    var todas = CalendarApp.getAllCalendars() || [];
    for (var i = 0; i < todas.length; i++) {
      var c = todas[i];
      if (!c || isForbiddenDevCalendar_(c)) continue;
      var jaTem = false;
      for (var j = 0; j < alvos.length; j++) { if (alvos[j].getId() === c.getId()) { jaTem = true; break; } }
      if (!jaTem) alvos.push(c);
    }
  } catch (eAll) {}
  try {
    var padrao = CalendarApp.getDefaultCalendar();
    if (padrao) alvos.push(padrao);
  } catch (eDef) {}

  if (!alvos.length) return 'error'; // sem permissão nenhuma para o CalendarApp

  var houveErro = false;
  for (var a = 0; a < alvos.length; a++) {
    try {
      var ev = alvos[a].getEventById(eventId);
      if (ev) {
        ev.deleteEvent();
        return 'deleted';
      }
    } catch (eFind) {
      houveErro = true;
    }
  }
  return houveErro ? 'error' : 'not_found';
}

function parseBirthMonthDayServer_(rawVal) {
  if (!rawVal) return null;
  var m = 0;
  var d = 0;
  var y = 0;
  if (Object.prototype.toString.call(rawVal) === '[object Date]') {
    if (isNaN(rawVal.getTime())) return null;
    y = rawVal.getFullYear();
    m = rawVal.getMonth() + 1;
    d = rawVal.getDate();
  } else {
    var s = String(rawVal || '').trim();
    var isoM = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    var brM = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (isoM) {
      y = parseInt(isoM[1], 10);
      m = parseInt(isoM[2], 10);
      d = parseInt(isoM[3], 10);
    } else if (brM) {
      d = parseInt(brM[1], 10);
      m = parseInt(brM[2], 10);
      y = parseInt(brM[3], 10);
    }
  }
  if (!m || !d || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { month: m, day: d, birthYear: y > 1900 ? y : 0 };
}

function getBirthdayFirstDate2027_(rawVal) {
  var md = parseBirthMonthDayServer_(rawVal);
  if (!md) return null;
  var startYear = 2027;
  var dayUse = md.day;
  if (md.month === 2 && dayUse === 29) dayUse = 28;
  return new Date(startYear, md.month - 1, dayUse, 12, 0, 0);
}

function deleteBirthdayEventFromCalendar_(eventId, calendarId) {
  if (!eventId) return 'not_found';
  var alvos = [];
  try {
    var resolvida = resolveUserCalendar_(calendarId || DEFAULT_CALENDAR_ID);
    if (resolvida && resolvida.cal) alvos.push(resolvida.cal);
  } catch (e0) {}
  try {
    var todas = CalendarApp.getAllCalendars() || [];
    for (var i = 0; i < todas.length; i++) {
      var c = todas[i];
      if (!c || isForbiddenDevCalendar_(c)) continue;
      var jaTem = false;
      for (var j = 0; j < alvos.length; j++) { if (alvos[j].getId() === c.getId()) { jaTem = true; break; } }
      if (!jaTem) alvos.push(c);
    }
  } catch (eAll) {}
  try {
    var padrao = CalendarApp.getDefaultCalendar();
    if (padrao && !isForbiddenDevCalendar_(padrao)) alvos.push(padrao);
  } catch (eDef) {}

  for (var a = 0; a < alvos.length; a++) {
    try {
      if (typeof alvos[a].getEventSeriesById === 'function') {
        var ser = alvos[a].getEventSeriesById(eventId);
        if (ser && typeof ser.deleteEventSeries === 'function') {
          ser.deleteEventSeries();
          return 'deleted';
        }
      }
      var ev = alvos[a].getEventById(eventId);
      if (ev) {
        ev.deleteEvent();
        return 'deleted';
      }
    } catch (eDel) {}
  }
  return 'not_found';
}

function syncPatientBirthdayEvent_(pacObj, calendarId) {
  if (!pacObj) return { birthdayEventId: '' };
  var existingId = String(pacObj.BirthdayEventId || '').trim();
  var isArch = String(pacObj.Arquivado || '') === 'Sim';
  var start2027 = getBirthdayFirstDate2027_(pacObj.DataNascimento);

  if (isArch || isInvalidPatientName_(pacObj.Nome) || !start2027) {
    if (existingId) {
      deleteBirthdayEventFromCalendar_(existingId, calendarId);
    }
    return { birthdayEventId: '', removed: !!existingId };
  }

  var resolved = resolveUserCalendar_(calendarId || DEFAULT_CALENDAR_ID);
  if (!resolved || !resolved.cal) {
    return {
      birthdayEventId: existingId,
      warning: (resolved && resolved.warning) || 'Google Agenda não vinculado para registrar aniversário.'
    };
  }

  if (existingId) {
    deleteBirthdayEventFromCalendar_(existingId, calendarId || resolved.calendarId);
  }

  var dispName = String(pacObj.NomeFantasia || pacObj.Nome || 'Paciente').trim();
  var title = '🎂 Aniversário: ' + dispName;
  var desc = 'Aniversário do(a) paciente ' + String(pacObj.Nome || dispName) +
    '\nLembrete anual automático (2027 em diante)' +
    '\n[ANIVERSARIO_PAC_ID:' + String(pacObj.ID || '') + ']';

  var opts = { description: desc, sendInvites: false };
  if (resolved.targetGuest && !resolved.isOwner && !resolved.isDirectShared) {
    opts.guests = resolved.targetGuest;
  }

  var createdId = '';
  try {
    if (typeof CalendarApp !== 'undefined' && CalendarApp && typeof resolved.cal.createAllDayEventSeries === 'function' && typeof CalendarApp.newRecurrence === 'function') {
      var recurrence = CalendarApp.newRecurrence().addYearlyRule();
      var series = resolved.cal.createAllDayEventSeries(title, start2027, recurrence, opts);
      if (series && typeof series.getId === 'function') {
        createdId = series.getId();
      }
    } else if (typeof resolved.cal.createAllDayEvent === 'function') {
      var singleEv = resolved.cal.createAllDayEvent(title, start2027, opts);
      if (singleEv && typeof singleEv.getId === 'function') {
        createdId = singleEv.getId();
      }
    }
  } catch (eCalBday) {
    return { birthdayEventId: '', warning: eCalBday.message };
  }

  return { birthdayEventId: createdId };
}

var NON_PATIENT_NAMES_ = ['agachamento', 'flexao', 'prancha', 'exercicio', 'rotina', 'alongamento', '__bloqueio__', 'bloqueio', 'ausencia', 'ferias'];

function isInvalidPatientName_(name) {
  if (!name) return true;
  var n = String(name).trim().toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!n) return true;
  for (var i = 0; i < NON_PATIENT_NAMES_.length; i++) {
    if (n === NON_PATIENT_NAMES_[i] || n.indexOf(NON_PATIENT_NAMES_[i]) === 0) return true;
  }
  return false;
}

/** Nome Fantasia é opcional: vazio é aceito; só é rejeitado se preenchido com termo reservado. */
function isInvalidOptionalName_(name) {
  return !!String(name || '').trim() && isInvalidPatientName_(name);
}

/** Normaliza nome de paciente para comparar (sem acento, minúsculo, espaços simples). */
function normPatientName_(name) {
  return String(name || '').trim().toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/** Procura um lançamento já existente para a mesma paciente + data + horário.
 *  Devolve o ID encontrado ou '' — usado para impedir duplicidade de sessão. */
function findSessionEntryId_(sheet, pacienteNome, data, hora) {
  var target = normPatientName_(pacienteNome);
  if (!target || !data || !hora) return '';
  var rows = sheetToObjects_(sheet);
  var hhmm = String(hora).slice(0, 5);
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (!row || !row.ID) continue;
    if (normPatientName_(row.Paciente) !== target) continue;
    if (String(row.Data) !== String(data)) continue;
    if (String(row.Hora).slice(0, 5) !== hhmm) continue;
    return String(row.ID);
  }
  return '';
}

function buildAllDataPayload_(authCheck) {
  cleanupUnusedSheets_();
  var rawPac = sheetToObjects_(getPacSheet_());
  var cleanPac = rawPac.filter(function(p){
    return !isInvalidPatientName_(p.Nome) && !isInvalidOptionalName_(p.NomeFantasia);
  });
  return {
    success: true,
    tokenConfigured: !!(authCheck && authCheck.tokenConfigured),
    atendimentos: sheetToObjects_(getAtendSheet_()),
    pacientes: cleanPac,
    evolucoes: sheetToObjects_(getEvoSheet_()),
    exercicios: [],
    rotinas: [],
    agendamentos: sheetToObjects_(getAgendSheet_()),
    config: sheetToObjects_(getConfigSheet_()),
    cnpjTecnico: sheetToObjects_(getCnpjSheet_())
  };
}

function buildAuthDeniedPayload_(authCheck) {
  return {
    success: false,
    status: 'error',
    authRequired: true,
    rateLimited: !!(authCheck && authCheck.rateLimited),
    tokenConfigured: !!(authCheck && authCheck.tokenConfigured),
    error: !authCheck || !authCheck.tokenConfigured
      ? 'Servidor sem chave privada configurada. Execute ativarProtecaoPorToken() no editor do Apps Script e configure o token no app.'
      : (authCheck.rateLimited
          ? 'Muitas tentativas inválidas de token. Aguarde 15 minutos antes de tentar novamente.'
          : 'Acesso negado: chave de acesso privada (token) inválida ou ausente.')
  };
}

function doGet(e) {
  var reqToken = (e && e.parameter && e.parameter.token) || '';
  var authCheck = isAuthorizedRequest_(reqToken);
  var callback = e && e.parameter && e.parameter.callback;
  if (!authCheck.ok) {
    var deniedJson = JSON.stringify(buildAuthDeniedPayload_(authCheck));
    if (callback) {
      var cleanDeniedCb = String(callback).replace(/[^a-zA-Z0-9_$.]/g, "");
      if (cleanDeniedCb) {
        return ContentService.createTextOutput(cleanDeniedCb + '(' + deniedJson + ');')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }
    }
    return ContentService.createTextOutput(deniedJson)
      .setMimeType(ContentService.MimeType.JSON);
  }

  var result = buildAllDataPayload_(authCheck);
  var json = JSON.stringify(result);

  // JSONP: o Matrix (e qualquer app em outro domínio) não consegue ler a resposta por CORS.
  // Com ?callback=..., devolvemos o JSON embrulhado para o <script> do conector consumir.
  if (callback) {
    var cleanCb = String(callback).replace(/[^a-zA-Z0-9_$.]/g, "");
    if (cleanCb) {
      return ContentService.createTextOutput(cleanCb + '(' + json + ');')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
  }

  return ContentService.createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var result = { success: true, action: 'unknown', handled: true };
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (parseErr) {
    try { console.error('Payload JSON inválido: ' + (parseErr && parseErr.message ? parseErr.message : parseErr)); } catch (eLogParse) {}
    result.success = false;
    result.error = 'Payload JSON inválido.';
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body) || hasDangerousProtoKeys_(body) || hasDangerousProtoKeys_(body.item)) {
    result.success = false;
    result.error = 'Payload inválido.';
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  }

  var postAuth = isAuthorizedRequest_(body.token || '');
  if (!postAuth.ok) {
    return ContentService.createTextOutput(JSON.stringify(buildAuthDeniedPayload_(postAuth)))
      .setMimeType(ContentService.MimeType.JSON);
  }

  result.action = body.action || 'create';

  // Aceita também payloads no formato { action, item: {...} } sem sobrescrever action/token ou chaves __proto__/constructor/prototype
  mergeBodyItemSafely_(body);

  /* ---------- Ações de leitura / cálculo externo (executam sem lock de escrita na planilha) ---------- */
  if (body.action === 'get_data') {
    var dataPayload = buildAllDataPayload_(postAuth);
    dataPayload.action = 'get_data';
    dataPayload.handled = true;
    return ContentService.createTextOutput(JSON.stringify(dataPayload))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (body.action === 'calc_routes_batch') {
    if (Array.isArray(body.pairs) && body.pairs.length > 50) {
      result.success = false;
      result.error = 'Limite máximo de 50 trechos por requisição.';
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    var pairs = Array.isArray(body.pairs) ? body.pairs : [];
    var routesOut = {};
    for (var rIdx = 0; rIdx < pairs.length; rIdx++) {
      var pair = pairs[rIdx];
      if (!pair || !pair.key || !pair.origin || !pair.destination) continue;
      if (!validateStringLen_(pair.key, 150) || !validateStringLen_(pair.origin, 300) || !validateStringLen_(pair.destination, 300)) {
        routesOut[String(pair.key).slice(0, 150)] = { ok: false, error: 'Parâmetros de rota inválidos.' };
        continue;
      }
      try {
        var finder = Maps.newDirectionFinder()
          .setLanguage('pt-BR')
          .setOrigin(String(pair.origin))
          .setDestination(String(pair.destination))
          .setMode(Maps.DirectionFinder.Mode.DRIVING);
        var dirs = finder.getDirections();
        if (dirs && dirs.routes && dirs.routes.length > 0 && dirs.routes[0].legs && dirs.routes[0].legs.length > 0) {
          var leg = dirs.routes[0].legs[0];
          var distMeters = (leg.distance && typeof leg.distance.value === 'number') ? leg.distance.value : 0;
          var durSeconds = (leg.duration && typeof leg.duration.value === 'number') ? leg.duration.value : 0;
          routesOut[pair.key] = {
            ok: true,
            distanceKm: Math.round((distMeters / 1000) * 10) / 10,
            durationMin: Math.max(1, Math.round(durSeconds / 60)),
            distanceText: (leg.distance && leg.distance.text) || '',
            durationText: (leg.duration && leg.duration.text) || '',
            startAddress: leg.start_address || pair.origin,
            endAddress: leg.end_address || pair.destination
          };
        } else {
          routesOut[pair.key] = { ok: false, error: 'Rota não encontrada' };
        }
      } catch (mapErr) {
        try { console.error('Erro Maps calc_routes_batch: ' + (mapErr && mapErr.message ? mapErr.message : mapErr)); } catch (eLogMap) {}
        routesOut[pair.key] = { ok: false, error: 'Erro ao calcular rota.' };
      }
    }
    result.routes = routesOut;
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (body.action === 'test_calendar') {
    if (body.calendarId && String(body.calendarId).trim().toLowerCase() !== 'primary' && !isValidEmailServer_(body.calendarId)) {
      result.success = false;
      result.error = 'Identificador de agenda inválido.';
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    var resolvedTest = resolveUserCalendar_(body.calendarId);
    if (!resolvedTest.cal) {
      var conhecidas = [];
      try { conhecidas = CalendarApp.getAllCalendars() || []; } catch (eCals) {}
      var temADela = false;
      for (var cIdx2 = 0; cIdx2 < conhecidas.length; cIdx2++) {
        if (String(conhecidas[cIdx2].getId() || '').toLowerCase().indexOf(AGENDA_SCARLET_EMAIL) !== -1) { temADela = true; break; }
      }

      result.success = false;
      result.mode = resolvedTest.mode;
      result.agendaEsperada = AGENDA_SCARLET_EMAIL;
      if (!temADela) {
        result.error = 'A agenda configurada ainda não está compartilhada com a conta executora do script com permissão "Fazer alterações em eventos".';
      } else {
        result.error = 'A agenda aparece, mas o script não conseguiu permissão de escrita. Rode autorizarGoogleAgenda no editor do Apps Script e publique uma Nova versão.';
      }
    } else {
      result.calendarName = resolvedTest.cal.getName();
      result.mode = resolvedTest.mode;
      result.calendarId = resolvedTest.calendarId;
      result.agendaEsperada = AGENDA_SCARLET_EMAIL;
      result.contaOk = String(resolvedTest.calendarId || '').toLowerCase().indexOf(AGENDA_SCARLET_EMAIL) !== -1;
      result.sendInvites = false;

      if (resolvedTest.mode === 'direct_native') {
        result.message = 'Conectado nativamente à agenda principal (' + (resolvedTest.cal.getName() || resolvedTest.calendarId) + '). Os agendamentos são gravados diretamente, sem e-mails.';
      } else if (resolvedTest.mode === 'direct_shared') {
        result.message = 'Conectado à agenda compartilhada (' + (resolvedTest.cal.getName() || resolvedTest.calendarId) + '). Gravação direta na agenda, sem convites.';
      } else {
        result.message = 'Conectado a outra agenda (' + (resolvedTest.cal.getName() || 'Alternativa') + '). Publique o app logado na conta titular para gravar diretamente.';
      }
    }
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  }

  /* ---------- Ações com escrita na planilha (usam ScriptLock) ---------- */
  var lock = LockService.getScriptLock();
  var lockAcquired = false;

  try {
    lockAcquired = lock.tryLock(20000);
    if (!lockAcquired) {
      result.success = false;
      result.error = 'O servidor da planilha está ocupado. Tente novamente em instantes.';
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }

    /* ---------- Atendimentos ---------- */
    if (body.action === 'delete') {
      deleteRowById_(getAtendSheet_(), body.id);

    } else if (body.action === 'update_status') {
      if (body.status !== undefined && !VALID_ATEND_STATUS_[String(body.status)]) {
        result.success = false;
        result.error = 'Status de atendimento inválido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      updateRowObjectById_(getAtendSheet_(), body.id, {
        Status: body.status,
        DataPagamento: body.paymentDate || ''
      });

    } else if (body.action === 'update_status_batch') {
      if (body.status !== undefined && !VALID_ATEND_STATUS_[String(body.status)]) {
        result.success = false;
        result.error = 'Status de atendimento inválido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      var batchIds = Array.isArray(body.ids) ? body.ids : [];
      var updatedBatchIds = updateRowsObjectByIds_(getAtendSheet_(), batchIds, {
        Status: body.status,
        DataPagamento: body.paymentDate || ''
      });
      result.updatedIds = updatedBatchIds;
      result.updatedCount = updatedBatchIds.length;

    } else if (body.action === 'update') {
      if (body.valor !== undefined && !isValidNonNegativeValor_(body.valor, true)) {
        result.success = false;
        result.error = 'Valor inválido (deve ser numérico >= 0).';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (body.status !== undefined && !VALID_ATEND_STATUS_[String(body.status)]) {
        result.success = false;
        result.error = 'Status de atendimento inválido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (!validateStringLen_(body.nome, 200)) {
        result.success = false;
        result.error = 'Nome excede o tamanho máximo permitido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      var atendFields = {};
      if (body.nome !== undefined) atendFields['Paciente'] = body.nome;
      if (body.data !== undefined) atendFields['Data'] = body.data;
      if (body.hora !== undefined) atendFields['Hora'] = body.hora;
      if (body.valor !== undefined) atendFields['Valor'] = body.valor;
      if (body.status !== undefined) atendFields['Status'] = body.status;
      if (body.paymentDate !== undefined) atendFields['DataPagamento'] = body.paymentDate;
      updateRowObjectById_(getAtendSheet_(), body.id, atendFields);

    /* ---------- Pacientes ---------- */
    } else if (body.action === 'create_patient') {
      if (isInvalidPatientName_(body.nome) || isInvalidOptionalName_(body.nomeFantasia)) {
        result.success = false;
        result.error = 'Nome de paciente inválido: não é permitido cadastrar nomes de exercícios ou bloqueios como pacientes.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (!isValidNonNegativeValor_(body.valorPadrao, true) ||
          !isValidNonNegativeValor_(body.reajusteValor, true) ||
          !isValidNonNegativeValor_(body.valorAnterior, true)) {
        result.success = false;
        result.error = 'Valor inválido (deve ser numérico >= 0).';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (!validateStringLen_(body.nome, 200) || !validateStringLen_(body.nomeFantasia, 200) ||
          !validateStringLen_(body.endereco, 300) || !validateStringLen_(body.telefone, 60) ||
          !validateStringLen_(body.diagClinico, 8000) || !validateStringLen_(body.diagFuncional, 8000) ||
          !validateStringLen_(body.objetivos, 8000)) {
        result.success = false;
        result.error = 'Campo do paciente excede o limite de tamanho.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      var newBdayRes = { birthdayEventId: '' };
      if (body.dataNascimento && String(body.arquivado || 'Não') !== 'Sim') {
        newBdayRes = syncPatientBirthdayEvent_({
          ID: body.id,
          Nome: body.nome,
          NomeFantasia: body.nomeFantasia || '',
          DataNascimento: body.dataNascimento,
          Arquivado: body.arquivado || 'Não',
          BirthdayEventId: ''
        }, body.calendarId || DEFAULT_CALENDAR_ID);
      }
      getPacSheet_().appendRow(sanitizeRowCells_([
        body.id,
        body.nome,
        body.telefone || '',
        body.valorPadrao || '',
        body.formaPagamento || '',
        new Date().toISOString(),
        body.endereco || '',
        body.bairro || '',
        body.cidade || '',
        body.dataNascimento || '',
        body.contato02 || '',
        body.documento || '',
        body.tcle || '',
        body.contrato || '',
        body.frequenciaSemanal || '',
        body.diagClinico || '',
        body.diagFuncional || '',
        body.objetivos || '',
        body.arquivado || 'Não',
        body.foto || '',
        body.nomeFantasia || '',
        body.oldNome || '',
        body.reajusteData || '',
        body.reajusteValor || '',
        body.valorAnterior || '',
        body.valorAnteriorAte || '',
        body.responsavelPagamento || '',
        body.responsavelCpf || '',
        newBdayRes.birthdayEventId || '',
        body.cor || ''
      ]));
      result.birthdayEventId = newBdayRes.birthdayEventId || '';
      if (newBdayRes.warning) result.calendarWarning = newBdayRes.warning;

    } else if (body.action === 'update_patient') {
      if ((body.nome !== undefined && isInvalidPatientName_(body.nome)) ||
          (body.nomeFantasia !== undefined && isInvalidOptionalName_(body.nomeFantasia))) {
        result.success = false;
        result.error = 'Nome de paciente inválido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if ((body.valorPadrao !== undefined && !isValidNonNegativeValor_(body.valorPadrao, true)) ||
          (body.reajusteValor !== undefined && !isValidNonNegativeValor_(body.reajusteValor, true)) ||
          (body.valorAnterior !== undefined && !isValidNonNegativeValor_(body.valorAnterior, true))) {
        result.success = false;
        result.error = 'Valor inválido (deve ser numérico >= 0).';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (!validateStringLen_(body.nome, 200) || !validateStringLen_(body.nomeFantasia, 200) ||
          !validateStringLen_(body.endereco, 300) || !validateStringLen_(body.telefone, 60) ||
          !validateStringLen_(body.diagClinico, 8000) || !validateStringLen_(body.diagFuncional, 8000) ||
          !validateStringLen_(body.objetivos, 8000)) {
        result.success = false;
        result.error = 'Campo do paciente excede o limite de tamanho.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      var pacSheet = getPacSheet_();
      var existingPac = getRowObjectById_(pacSheet, body.id) || {};
      var oldNomeRef = body.oldNome || existingPac.Nome || '';

      var pacFields = {};
      var pacMap = {
        nome: 'Nome',
        nomeFantasia: 'NomeFantasia',
        oldNome: 'OldNome',
        telefone: 'Telefone',
        valorPadrao: 'ValorPadrao',
        formaPagamento: 'FormaPagamento',
        endereco: 'Endereco',
        bairro: 'Bairro',
        cidade: 'Cidade',
        dataNascimento: 'DataNascimento',
        contato02: 'Contato02',
        documento: 'Documento',
        tcle: 'TCLE',
        contrato: 'Contrato',
        frequenciaSemanal: 'FrequenciaSemanal',
        diagClinico: 'DiagClinico',
        diagFuncional: 'DiagFuncional',
        objetivos: 'Objetivos',
        arquivado: 'Arquivado',
        foto: 'Foto',
        reajusteData: 'ReajusteData',
        reajusteValor: 'ReajusteValor',
        valorAnterior: 'ValorAnterior',
        valorAnteriorAte: 'ValorAnteriorAte',
        responsavelPagamento: 'ResponsavelPagamento',
        responsavelCpf: 'ResponsavelCpf',
        cor: 'Cor'
      };
      for (var fKey in pacMap) {
        if (body[fKey] !== undefined) {
          pacFields[pacMap[fKey]] = body[fKey];
        }
      }

      var oldBirthStr = String(existingPac.DataNascimento || '').trim();
      var newBirthStr = pacFields.DataNascimento !== undefined ? String(pacFields.DataNascimento || '').trim() : oldBirthStr;
      var oldArchStr = String(existingPac.Arquivado || 'Não');
      var newArchStr = pacFields.Arquivado !== undefined ? String(pacFields.Arquivado || 'Não') : oldArchStr;
      var oldDispPac = String(existingPac.NomeFantasia || existingPac.Nome || '').trim();
      var newDispPac = String((pacFields.NomeFantasia !== undefined ? pacFields.NomeFantasia : existingPac.NomeFantasia) || (pacFields.Nome !== undefined ? pacFields.Nome : existingPac.Nome) || '').trim();
      var existingBdayEvId = String(existingPac.BirthdayEventId || '').trim();

      var needsBdaySync = (newBirthStr !== oldBirthStr) ||
        (newArchStr !== oldArchStr && (newBirthStr || existingBdayEvId)) ||
        (newDispPac !== oldDispPac && !!newBirthStr) ||
        (!!newBirthStr && newArchStr !== 'Sim' && !existingBdayEvId);

      if (needsBdaySync) {
        var bSyncRes = syncPatientBirthdayEvent_({
          ID: body.id,
          Nome: pacFields.Nome !== undefined ? pacFields.Nome : existingPac.Nome,
          NomeFantasia: pacFields.NomeFantasia !== undefined ? pacFields.NomeFantasia : existingPac.NomeFantasia,
          DataNascimento: newBirthStr,
          Arquivado: newArchStr,
          BirthdayEventId: existingBdayEvId
        }, body.calendarId || DEFAULT_CALENDAR_ID);
        pacFields['BirthdayEventId'] = bSyncRes.birthdayEventId || '';
        result.birthdayEventId = bSyncRes.birthdayEventId || '';
        if (bSyncRes.warning) result.calendarWarning = bSyncRes.warning;
      }

      updateRowObjectById_(pacSheet, body.id, pacFields);

      // Se o nome completo foi alterado, propaga para Evolucoes, Agendamentos e Atendimentos
      if (body.nome && oldNomeRef && body.nome !== oldNomeRef) {
        updateRowsByField_(getEvoSheet_(), 'PacienteID', body.id, 'PacienteNome', body.nome);
        updateRowsByField_(getAgendSheet_(), 'PacienteID', body.id, 'PacienteNome', body.nome);
        updateRowsByField_(getAtendSheet_(), 'Paciente', oldNomeRef, 'Paciente', body.nome);
      }

    } else if (body.action === 'sync_birthdays') {
      var pacSheetSync = getPacSheet_();
      var allPacsSync = sheetToObjects_(pacSheetSync);
      var bdayIdsMap = {};
      var syncedBdayCount = 0;
      var remainingBdayCount = 0;
      var bdayCalWarning = '';

      for (var bi = 0; bi < allPacsSync.length; bi++) {
        var pRowSync = allPacsSync[bi];
        if (!pRowSync || !pRowSync.ID) continue;
        if (String(pRowSync.Arquivado || '') === 'Sim') continue;
        if (String(pRowSync.BirthdayEventId || '').trim()) continue;
        if (!getBirthdayFirstDate2027_(pRowSync.DataNascimento)) continue;

        if (syncedBdayCount >= 25) {
          remainingBdayCount++;
          continue;
        }
        var resBday = syncPatientBirthdayEvent_(pRowSync, body.calendarId || DEFAULT_CALENDAR_ID);
        if (resBday.warning && !resBday.birthdayEventId) {
          bdayCalWarning = resBday.warning;
          break;
        }
        if (resBday.birthdayEventId) {
          updateRowObjectById_(pacSheetSync, pRowSync.ID, { BirthdayEventId: resBday.birthdayEventId });
          bdayIdsMap[pRowSync.ID] = resBday.birthdayEventId;
          syncedBdayCount++;
        }
      }
      result.syncedCount = syncedBdayCount;
      result.remainingCount = remainingBdayCount;
      result.birthdayEventIds = bdayIdsMap;
      if (bdayCalWarning) result.calendarWarning = bdayCalWarning;

    } else if (body.action === 'delete_patient') {
      // Remove o evento anual de aniversário e os agendamentos vinculados do Google Agenda
      try {
        var pacDelObj = getRowObjectById_(getPacSheet_(), body.id);
        if (pacDelObj && pacDelObj.BirthdayEventId) {
          deleteBirthdayEventFromCalendar_(pacDelObj.BirthdayEventId, body.calendarId || DEFAULT_CALENDAR_ID);
        }
      } catch (eDelBday) {}
      try {
        var allAgends = sheetToObjects_(getAgendSheet_());
        for (var aIdx = 0; aIdx < allAgends.length; aIdx++) {
          var agItem = allAgends[aIdx];
          if (String(agItem.PacienteID) === String(body.id) && agItem.CalendarEventId) {
            deleteCalendarEventForSchedule_(agItem.CalendarEventId, agItem.CalendarId || DEFAULT_CALENDAR_ID);
          }
        }
      } catch (calCleanErr) {}

      deleteRowById_(getPacSheet_(), body.id);
      // Remove em cascata evoluções e agendamentos vinculados ao paciente (coluna PacienteID = índice 1)
      deleteRowsByField_(getEvoSheet_(), 1, body.id);
      deleteRowsByField_(getAgendSheet_(), 1, body.id);

    /* ---------- Agendamentos & Google Agenda (CalendarApp) ---------- */
    } else if (body.action === 'create_schedule') {
      if (!body.id || !body.data) {
        result.success = false;
        result.error = 'Agendamento inválido: ID e data são obrigatórios.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (!isValidNonNegativeValor_(body.valor, true)) {
        result.success = false;
        result.error = 'Valor de agendamento inválido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (body.status !== undefined && body.status !== '' && !VALID_AGEND_STATUS_[String(body.status)]) {
        result.success = false;
        result.error = 'Status de agendamento inválido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (!validateStringLen_(body.pacienteNome, 200) || !validateStringLen_(body.observacao, 4000)) {
        result.success = false;
        result.error = 'Campo de agendamento excede o limite de tamanho.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      var calRes = createCalendarEventForSchedule_(body);
      var evId = calRes.eventId || '';
      getAgendSheet_().appendRow(sanitizeRowCells_([
        body.id,
        body.pacienteId || '',
        body.pacienteNome || '',
        body.data || '',
        body.hora || '',
        body.duracaoMin || 50,
        body.valor !== undefined ? body.valor : '',
        body.status || 'Agendado',
        body.observacao || '',
        evId,
        body.calendarId || DEFAULT_CALENDAR_ID || 'primary',
        body.atendimentoId || '',
        new Date().toISOString()
      ]));
      result.calendarEventId = evId;
      if (calRes.warning) result.calendarWarning = calRes.warning;

    } else if (body.action === 'create_schedules_batch') {
      var items = Array.isArray(body.items) ? body.items : [];
      for (var vIdx = 0; vIdx < items.length; vIdx++) {
        var vIt = items[vIdx];
        if (!vIt) continue;
        if (!isValidNonNegativeValor_(vIt.valor, true)) {
          result.success = false;
          result.error = 'Valor de agendamento inválido no lote.';
          return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
        }
        if (vIt.status !== undefined && vIt.status !== '' && !VALID_AGEND_STATUS_[String(vIt.status)]) {
          result.success = false;
          result.error = 'Status de agendamento inválido no lote.';
          return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
        }
      }
      var nowBatch = new Date().toISOString();
      var eventIds = {};
      var syncedCount = 0;
      var warnings = [];

      // Otimização: pré-carrega os dados do paciente apenas uma vez para o lote
      var cachedPatient = null;
      if (items.length > 0 && items[0].pacienteId) {
        try {
          cachedPatient = getRowObjectById_(getPacSheet_(), items[0].pacienteId);
        } catch (ePac) {}
      }

      var defaultCalendarTarget = body.calendarId || (items.length > 0 ? items[0].calendarId : '') || DEFAULT_CALENDAR_ID;
      var resolvedCal = resolveUserCalendar_(defaultCalendarTarget);
      var defCalFallback = null;

      var rowsToAdd = items.map(function(it) {
        if (!it.calendarId) it.calendarId = defaultCalendarTarget;

        if (cachedPatient) {
          if (!it.pacienteDisplay) it.pacienteDisplay = cachedPatient.NomeFantasia || cachedPatient.Nome || it.pacienteNome || 'Paciente';
          if (!it.telefone && cachedPatient.Telefone) it.telefone = String(cachedPatient.Telefone);
          if (!it.endereco) {
            var loc = [cachedPatient.Endereco, cachedPatient.Bairro, cachedPatient.Cidade].filter(Boolean).join(', ');
            it.endereco = loc;
          }
        }

        var cId = '';
        try {
          var dates = parseScheduleDates_(it.data, it.hora, it.duracaoMin);
          if (dates && resolvedCal && resolvedCal.cal) {
            var calData = buildCalendarTitleAndDesc_(it);
            var opts = {
              location: calData.location,
              description: calData.description,
              sendInvites: false
            };
            if (resolvedCal.targetGuest && !resolvedCal.isOwner && !resolvedCal.isDirectShared) {
              opts.guests = resolvedCal.targetGuest;
            }

            var ev = null;
            try {
              ev = resolvedCal.cal.createEvent(calData.title, dates.start, dates.end, opts);
            } catch (wErr) {
              if (!defCalFallback) {
                try { defCalFallback = CalendarApp.getDefaultCalendar(); } catch (eDef) {}
              }
              if (defCalFallback && defCalFallback.getId() !== resolvedCal.cal.getId()) {
                try {
                  ev = defCalFallback.createEvent(calData.title, dates.start, dates.end, opts);
                } catch (defErr) {}
              }
            }
            if (ev) {
              if (!isBlockItem_(it)) { try { ev.addPopupReminder(30); } catch (rErr) {} }
              cId = ev.getId();
              syncedCount++;
            }
          }
        } catch (itemErr) {
          if (warnings.indexOf(itemErr.message) === -1) warnings.push(itemErr.message);
        }

        eventIds[it.id] = cId;

        return sanitizeRowCells_([
          it.id,
          it.pacienteId || '',
          it.pacienteNome || '',
          it.data || '',
          it.hora || '',
          it.duracaoMin || 50,
          it.valor !== undefined ? it.valor : '',
          it.status || 'Agendado',
          it.observacao || '',
          cId,
          it.calendarId || DEFAULT_CALENDAR_ID || 'primary',
          it.atendimentoId || '',
          nowBatch
        ]);
      });

      if (rowsToAdd.length > 0) {
        var sAg = getAgendSheet_();
        sAg.getRange(sAg.getLastRow() + 1, 1, rowsToAdd.length, AGEND_HEADERS.length).setValues(rowsToAdd);
      }
      result.eventIds = eventIds;
      result.eventMap = eventIds;
      result.calendarSyncedCount = syncedCount;
      if (warnings.length > 0) result.calendarWarning = warnings.join('; ');

    } else if (body.action === 'update_schedule') {
      if (body.valor !== undefined && !isValidNonNegativeValor_(body.valor, true)) {
        result.success = false;
        result.error = 'Valor de agendamento inválido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (body.status !== undefined && body.status !== '' && !VALID_AGEND_STATUS_[String(body.status)]) {
        result.success = false;
        result.error = 'Status de agendamento inválido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      var sAgUpd = getAgendSheet_();
      var fieldsToUpdate = {};
      if (body.pacienteId !== undefined) fieldsToUpdate['PacienteID'] = body.pacienteId;
      if (body.pacienteNome !== undefined) fieldsToUpdate['PacienteNome'] = body.pacienteNome;
      if (body.data !== undefined) fieldsToUpdate['Data'] = body.data;
      if (body.hora !== undefined) fieldsToUpdate['Hora'] = body.hora;
      if (body.duracaoMin !== undefined) fieldsToUpdate['DuracaoMin'] = body.duracaoMin;
      if (body.valor !== undefined) fieldsToUpdate['Valor'] = body.valor;
      if (body.status !== undefined) fieldsToUpdate['Status'] = body.status;
      if (body.observacao !== undefined) fieldsToUpdate['Observacao'] = body.observacao;
      if (body.atendimentoId !== undefined) fieldsToUpdate['AtendimentoId'] = body.atendimentoId;
      if (body.calendarId !== undefined) fieldsToUpdate['CalendarId'] = body.calendarId;

      var updatedRow = updateRowObjectById_(sAgUpd, body.id, fieldsToUpdate);

      // A planilha pode devolver Data/Hora já convertidos em data: normaliza antes de ir ao CalendarApp.
      var mergedItem = normalizarItemAgenda_(updatedRow, {
        id: body.id,
        pacienteId: body.pacienteId,
        pacienteNome: body.pacienteNome,
        data: body.data,
        hora: body.hora,
        duracaoMin: body.duracaoMin,
        status: body.status,
        observacao: body.observacao,
        calendarId: body.calendarId
      });
      mergedItem.pacienteDisplay = body.pacienteDisplay || mergedItem.pacienteNome || '';
      mergedItem.calendarEventId = body.calendarEventId || mergedItem.calendarEventId || '';
      mergedItem.endereco = body.endereco || '';
      mergedItem.telefone = body.telefone || '';

      var updCal = updateCalendarEventForSchedule_(mergedItem);
      if (updCal.eventId !== undefined && (!updatedRow || updCal.eventId !== updatedRow.CalendarEventId)) {
        updateRowObjectById_(sAgUpd, body.id, { CalendarEventId: updCal.eventId || '' });
      }
      result.calendarEventId = updCal.eventId || '';
      if (updCal.warning) result.calendarWarning = updCal.warning;

    } else if (body.action === 'delete_schedule') {
      var sAgDel = getAgendSheet_();
      var deletedRow = deleteRowById_(sAgDel, body.id);
      var evIdToDel = body.calendarEventId || (deletedRow && deletedRow.CalendarEventId) || '';
      var calIdToDel = body.calendarId || (deletedRow && deletedRow.CalendarId) || DEFAULT_CALENDAR_ID || 'primary';

      var remocaoDel = 'not_found';
      if (evIdToDel) remocaoDel = deleteCalendarEventForSchedule_(evIdToDel, calIdToDel);

      // A linha já saiu da planilha: se o id do evento se perdeu, procura pelo conteúdo.
      if (remocaoDel === 'not_found' && deletedRow) {
        var itemDel = normalizarItemAgenda_(deletedRow, { calendarId: calIdToDel, calendarEventId: evIdToDel });
        var achadoDel = findCalendarEventIdByContent_(itemDel);
        if (achadoDel) remocaoDel = deleteCalendarEventForSchedule_(achadoDel, calIdToDel);
      }

      if (remocaoDel === 'error') {
        result.calendarWarning = 'O agendamento saiu da planilha, mas o evento pode ter ficado no Google Agenda (sem permissão no CalendarApp).';
      }

    } else if (body.action === 'calendar_purge_cancelled') {
      /* Faxina: apaga do Google Agenda os eventos de agendamentos já cancelados que ficaram para trás. */
      var sAgPurge = getAgendSheet_();
      var linhasPurge = sheetToObjects_(sAgPurge);
      var removidos = 0;
      var falhas = 0;
      var semEvento = 0;
      for (var pIdx = 0; pIdx < linhasPurge.length; pIdx++) {
        var linha = linhasPurge[pIdx];
        if (String(linha.Status) !== 'Cancelado') continue;
        var itemPurge = normalizarItemAgenda_(linha);
        var apagou = 0;
        for (var tentativa = 0; tentativa < 5; tentativa++) {
          var alvo = itemPurge.calendarEventId || findCalendarEventIdByContent_(itemPurge);
          if (!alvo) break;
          var st = deleteCalendarEventForSchedule_(alvo, itemPurge.calendarId);
          if (st === 'deleted') {
            apagou++;
            itemPurge.calendarEventId = ''; // busca o próximo evento igual, se houver
          } else if (st === 'error') {
            falhas++;
            break;
          } else {
            break;
          }
        }
        if (apagou > 0) {
          removidos += apagou;
          updateRowObjectById_(sAgPurge, linha.ID, { CalendarEventId: '' });
        } else if (falhas === 0) {
          semEvento++;
        }
      }
      result.purged = removidos;
      result.failed = falhas;
      result.alreadyClean = semEvento;
      if (falhas > 0) {
        result.calendarWarning = 'Não foi possível apagar ' + falhas + ' evento(s): autorize o CalendarApp (autorizarGoogleAgenda) e tente de novo.';
      }

    } else if (body.action === 'calendar_backfill_missing') {
      /* Recria no Google Agenda os eventos que faltam para agendamentos futuros sem vínculo. */
      var sAgBack = getAgendSheet_();
      var linhasBack = sheetToObjects_(sAgBack);
      var hojeIso = Utilities.formatDate(new Date(), getTimeZone_(), 'yyyy-MM-dd');
      var criadosBack = 0, vinculadosBack = 0, falhasBack = 0;
      for (var bIdx = 0; bIdx < linhasBack.length; bIdx++) {
        var rb = linhasBack[bIdx];
        var stBack = String(rb.Status || '');
        if (stBack !== 'Agendado' && stBack !== 'Realizado') continue;
        if (String(rb.CalendarEventId || '').trim()) continue;
        if (String(rb.Data || '') < hojeIso) continue;

        var itemBack = normalizarItemAgenda_(rb);
        var jaExiste = findCalendarEventIdByContent_(itemBack);
        if (jaExiste) {
          updateRowObjectById_(sAgBack, rb.ID, { CalendarEventId: jaExiste });
          vinculadosBack++;
          continue;
        }
        var novoEv = createCalendarEventForSchedule_(itemBack);
        if (novoEv.eventId) {
          updateRowObjectById_(sAgBack, rb.ID, { CalendarEventId: novoEv.eventId });
          criadosBack++;
        } else {
          falhasBack++;
        }
      }
      result.created = criadosBack;
      result.linked = vinculadosBack;
      result.failed = falhasBack;
      if (falhasBack > 0) {
        result.calendarWarning = falhasBack + ' evento(s) não puderam ser criados (verifique a autorização do CalendarApp).';
      }

    /* ---------- Evoluções Clínicas ---------- */
    } else if (body.action === 'create_evolution') {
      getEvoSheet_().appendRow(sanitizeRowCells_([
        body.id,
        body.pacienteId || '',
        body.pacienteNome || '',
        body.data || '',
        body.hora || '',
        body.pa || '',
        body.fc || '',
        body.estadoClinico || '',
        body.condutas || '',
        new Date().toISOString(),
        body.spo2 || '',
        body.observacoes || ''
      ]));

    } else if (body.action === 'update_evolution') {
      var sEvo = getEvoSheet_();
      var evoFields = {};
      if (body.data !== undefined) evoFields['Data'] = body.data;
      if (body.hora !== undefined) evoFields['Hora'] = body.hora;
      if (body.pa !== undefined) evoFields['PA'] = body.pa;
      if (body.fc !== undefined) evoFields['FC'] = body.fc;
      if (body.estadoClinico !== undefined) evoFields['EstadoClinico'] = body.estadoClinico;
      if (body.condutas !== undefined) evoFields['Condutas'] = body.condutas;
      if (body.spo2 !== undefined) evoFields['SPO2'] = body.spo2;
      if (body.observacoes !== undefined) evoFields['Observacoes'] = body.observacoes;
      updateRowObjectById_(sEvo, body.id, evoFields);

    } else if (body.action === 'delete_evolution') {
      deleteRowById_(getEvoSheet_(), body.id);

    /* ---------- Exercícios & Rotinas (Descontinuados - No-op para compatibilidade) ---------- */
    } else if (body.action === 'create_exercise' || body.action === 'update_exercise' || body.action === 'delete_exercise' ||
               body.action === 'create_routine_item' || body.action === 'update_routine_item' || body.action === 'delete_routine_item' ||
               body.action === 'rename_routine' || body.action === 'clear_routine') {
      result.handled = true;
      result.warning = 'Exercícios e Rotinas foram removidos desta versão.';

    } else if (!body.action || body.action === 'create') {
      if (!isValidNonNegativeValor_(body.valor, true)) {
        result.success = false;
        result.error = 'Valor inválido (deve ser numérico >= 0).';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (body.status !== undefined && body.status !== '' && !VALID_ATEND_STATUS_[String(body.status)]) {
        result.success = false;
        result.error = 'Status de atendimento inválido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      if (!validateStringLen_(body.nome, 200)) {
        result.success = false;
        result.error = 'Nome excede o tamanho máximo permitido.';
        return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
      }
      var sAtendCreate = getAtendSheet_();
      var existingById = body.id ? getRowObjectById_(sAtendCreate, body.id) : null;

      if (existingById) {
        // Reenvio do mesmo ID (retentativa/duplo toque): não grava de novo.
        result.success = true;
        result.duplicate = true;
        result.entryId = String(body.id);
      } else {
        // Mesma paciente + mesma data + mesmo horário = mesma sessão.
        // Se já existe (ex.: check-in feito em outro aparelho), devolve o ID existente
        // para o app apenas vincular o agendamento, sem criar cobrança repetida.
        var existingSessionId = findSessionEntryId_(sAtendCreate, body.nome, body.data, body.hora);
        if (existingSessionId) {
          result.success = true;
          result.duplicateOf = existingSessionId;
          result.entryId = existingSessionId;
        } else {
          sAtendCreate.appendRow(sanitizeRowCells_([
            body.id,
            body.nome,
            body.data,
            body.hora || '',
            body.valor,
            body.status || 'Pendente',
            body.paymentDate || '',
            body.lat || '',
            body.lng || '',
            new Date().toISOString()
          ]));
          result.entryId = body.id;
        }
      }

    } else if (body.action === 'save_config') {
      var cfgObj = (body.config && typeof body.config === 'object') ? body.config : body;
      var cfgSheet = getConfigSheet_();
      var cfgData = cfgSheet.getDataRange().getValues();
      var cfgExisting = {};
      for (var cgi = 1; cgi < cfgData.length; cgi++) {
        var cgk = String(cfgData[cgi][0] || '').trim();
        if (cgk) cfgExisting[cgk] = cgi + 1;
      }
      var cfgNow = new Date().toISOString();
      var savedKeys = [];
      for (var cKey in cfgObj) {
        if (!Object.prototype.hasOwnProperty.call(cfgObj, cKey) || !ALLOWED_CONFIG_KEYS_[cKey]) continue;
        var cVal = cfgObj[cKey] !== undefined && cfgObj[cKey] !== null ? String(cfgObj[cKey]) : '';
        if (cVal.length > 500000) continue;
        var safeCVal = sanitizeSpreadsheetCell_(cVal);
        if (cfgExisting[cKey]) {
          cfgSheet.getRange(cfgExisting[cKey], 2).setValue(safeCVal);
          cfgSheet.getRange(cfgExisting[cKey], 4).setValue(cfgNow);
        } else {
          cfgSheet.appendRow(sanitizeRowCells_([cKey, safeCVal, 'Configuração do app', cfgNow]));
          cfgExisting[cKey] = cfgSheet.getLastRow();
        }
        savedKeys.push(cKey);
      }
      result.savedKeys = savedKeys;

    } else if (body.action === 'save_cnpj_tecnico') {
      var chave = String(body.chave || '').trim();
      if (!chave || !validateStringLen_(chave, 120)) {
        result.success = false;
        result.error = 'Chave obrigatória/inválida para save_cnpj_tecnico.';
      } else {
        var cnpjSheet = getCnpjSheet_();
        var cData = cnpjSheet.getDataRange().getValues();
        var valStr = typeof body.valor === 'string' ? body.valor : JSON.stringify(body.valor || {});
        var tsStr = body.atualizadoEm || new Date().toISOString();
        var safeChave = sanitizeSpreadsheetCell_(chave);
        var safeValStr = sanitizeSpreadsheetCell_(valStr);
        var foundRow = -1;
        for (var ci = 1; ci < cData.length; ci++) {
          if (String(cData[ci][0]) === chave) {
            foundRow = ci + 1;
            break;
          }
        }
        if (foundRow > 0) {
          cnpjSheet.getRange(foundRow, 1, 1, 3).setValues([[safeChave, safeValStr, tsStr]]);
        } else {
          cnpjSheet.appendRow([safeChave, safeValStr, tsStr]);
        }
        result.chave = chave;
      }

    } else if (body.action === 'bulk_import') {
      var nowIso = new Date().toISOString();

      // 1. Pacientes
      if (Array.isArray(body.pacientes) && body.pacientes.length > 0) {
        var pRows = [];
        for (var piImp = 0; piImp < body.pacientes.length; piImp++) {
          var p = body.pacientes[piImp];
          if (!p || hasDangerousProtoKeys_(p)) continue;
          if (!isValidNonNegativeValor_(p.valorPadrao, true) || !isValidNonNegativeValor_(p.reajusteValor, true) || !isValidNonNegativeValor_(p.valorAnterior, true)) {
            result.success = false;
            result.error = 'Valor inválido em paciente importado.';
            return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
          }
          pRows.push(sanitizeRowCells_([
            p.id,
            p.nome,
            p.telefone || '',
            p.valorPadrao || '',
            p.formaPagamento || '',
            p.criadoEm || nowIso,
            p.endereco || '',
            p.bairro || '',
            p.cidade || '',
            p.dataNascimento || '',
            p.contato02 || '',
            p.documento || '',
            p.tcle || '',
            p.contrato || '',
            p.frequenciaSemanal || '',
            p.diagClinico || '',
            p.diagFuncional || '',
            p.objetivos || '',
            p.arquivado || 'Não',
            p.foto || '',
            p.nomeFantasia || '',
            p.oldNome || '',
            p.reajusteData || '',
            p.reajusteValor || '',
            p.valorAnterior || '',
            p.valorAnteriorAte || '',
            p.responsavelPagamento || '',
            p.responsavelCpf || '',
            p.birthdayEventId || '',
            p.cor || ''
          ]));
        }
        if (pRows.length > 0) {
          var sP = getPacSheet_();
          sP.getRange(sP.getLastRow() + 1, 1, pRows.length, PAC_HEADERS.length).setValues(pRows);
        }
      }

      // 2. Atendimentos
      if (Array.isArray(body.atendimentos) && body.atendimentos.length > 0) {
        var aRows = [];
        for (var aiImp = 0; aiImp < body.atendimentos.length; aiImp++) {
          var a = body.atendimentos[aiImp];
          if (!a || hasDangerousProtoKeys_(a)) continue;
          if (!isValidNonNegativeValor_(a.valor, true) || (a.status !== undefined && a.status !== '' && !VALID_ATEND_STATUS_[String(a.status)])) {
            result.success = false;
            result.error = 'Atendimento inválido no bulk_import.';
            return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
          }
          aRows.push(sanitizeRowCells_([a.id, a.nome, a.data, a.hora || '', a.valor, a.status || 'Pendente', a.paymentDate || '', a.lat || '', a.lng || '', a.criadoEm || nowIso]));
        }
        if (aRows.length > 0) {
          var sA = getAtendSheet_();
          sA.getRange(sA.getLastRow() + 1, 1, aRows.length, ATEND_HEADERS.length).setValues(aRows);
        }
      }

      // 3. Evoluções
      if (Array.isArray(body.evolucoes) && body.evolucoes.length > 0) {
        var evoRows = [];
        for (var eiImp = 0; eiImp < body.evolucoes.length; eiImp++) {
          var ev = body.evolucoes[eiImp];
          if (!ev || hasDangerousProtoKeys_(ev)) continue;
          evoRows.push(sanitizeRowCells_([
            ev.id,
            ev.pacienteId || '',
            ev.pacienteNome || '',
            ev.data || '',
            ev.hora || '',
            ev.pa || '',
            ev.fc || '',
            ev.estadoClinico || '',
            ev.condutas || '',
            ev.criadoEm || nowIso,
            ev.spo2 || '',
            ev.observacoes || ''
          ]));
        }
        if (evoRows.length > 0) {
          var sEvoSheet = getEvoSheet_();
          sEvoSheet.getRange(sEvoSheet.getLastRow() + 1, 1, evoRows.length, EVO_HEADERS.length).setValues(evoRows);
        }
      }

      // 4. Agendamentos
      if (Array.isArray(body.agendamentos) && body.agendamentos.length > 0) {
        var agRows = [];
        for (var agiImp = 0; agiImp < body.agendamentos.length; agiImp++) {
          var ag = body.agendamentos[agiImp];
          if (!ag || hasDangerousProtoKeys_(ag)) continue;
          if (!isValidNonNegativeValor_(ag.valor, true) || (ag.status !== undefined && ag.status !== '' && !VALID_AGEND_STATUS_[String(ag.status)])) {
            result.success = false;
            result.error = 'Agendamento inválido no bulk_import.';
            return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
          }
          agRows.push(sanitizeRowCells_([
            ag.id,
            ag.pacienteId || '',
            ag.pacienteNome || '',
            ag.data || '',
            ag.hora || '',
            ag.duracaoMin || 50,
            ag.valor !== undefined ? ag.valor : '',
            ag.status || 'Agendado',
            ag.observacao || '',
            ag.calendarEventId || '',
            ag.calendarId || DEFAULT_CALENDAR_ID || 'primary',
            ag.atendimentoId || '',
            ag.criadoEm || nowIso
          ]));
        }
        if (agRows.length > 0) {
          var sAgSheet = getAgendSheet_();
          sAgSheet.getRange(sAgSheet.getLastRow() + 1, 1, agRows.length, AGEND_HEADERS.length).setValues(agRows);
        }
      }

      result.importedCounts = {
        pacientes: (body.pacientes || []).length,
        atendimentos: (body.atendimentos || []).length,
        evolucoes: (body.evolucoes || []).length,
        agendamentos: (body.agendamentos || []).length,
        exercicios: 0,
        rotinas: 0
      };

    } else {
      result.success = false;
      result.handled = false;
      result.error = 'Ação não reconhecida pelo script: ' + body.action +
        '. Publique a versão mais recente do Code.gs (Nova versão) no Apps Script.';
    }

  } catch (err) {
    result.success = false;
    try { console.error('Erro interno: ' + (err && err.message ? err.message : err)); } catch (eLog) {}
    result.error = 'Não foi possível concluir a operação agora. Tente novamente.';
  } finally {
    if (lockAcquired) {
      lock.releaseLock();
    }
  }

  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}
