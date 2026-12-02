/**
 * Contact form handler (Google Apps Script web app).
 *
 * The website posts the form here. The script emails the message to YOUR address, which is stored only in
 * Script Properties (key TO_EMAIL), so the address never appears in the website or in this repository.
 *
 * Setup: see README, "Contact form". Deploy as Web app: Execute as "Me", Who has access "Anyone".
 */
var MAX_PER_HOUR = 30;      // all senders together
var MAX_PER_SENDER = 3;     // per email address per hour

function doPost(e) {
  try {
    var p = (e && e.parameter) || {};
    if (p.website) return reply_('ok');                          // honeypot filled in: bot, pretend success
    if (p.kind === 'tip') return saveTip_(p);
    var name = clean_(p.name, 80), email = clean_(p.email, 120), topic = clean_(p.topic, 80);
    var page = clean_(p.page, 300), message = clean_(p.message, 3000);
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || message.length < 10) return reply_('invalid');
    if (limited_(email)) return reply_('limited');
    var to = PropertiesService.getScriptProperties().getProperty('TO_EMAIL');
    if (!to) return reply_('not configured');
    var body = 'From: ' + name + ' <' + email + '>\n' +
               'Topic: ' + (topic || '-') + '\n' +
               'Page: ' + (page || '-') + '\n\n' + message + '\n';
    MailApp.sendEmail({ to: to, replyTo: email, subject: '[Restroze] ' + (topic || 'Message') + ' from ' + name,
                        body: body, name: 'Restroze contact form' });
    return reply_('ok');
  } catch (err) {
    return reply_('error');
  }
}

/* ---- diner tips: saved as Pending in a sheet; only rows you set to Approved are ever published ---- */
function tipsSheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('TIPS_SHEET_ID'), ss;
  if (id) { ss = SpreadsheetApp.openById(id); }
  else {
    ss = SpreadsheetApp.create('Restroze diner tips');
    props.setProperty('TIPS_SHEET_ID', ss.getId());
    var first = ss.getSheets()[0];
    first.setName('Tips');
    first.getRange(1, 1, 1, 7).setValues([['time', 'place_id', 'page', 'name', 'email (private)', 'tip', 'status']]).setFontWeight('bold');
    first.setFrozenRows(1);
    first.getRange('G2:G2000').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Pending', 'Approved', 'Rejected'], true).build());
  }
  return ss.getSheetByName('Tips') || ss.getSheets()[0];
}

function saveTip_(p) {
  var name = clean_(p.name, 30), email = clean_(p.email, 120), tip = clean_(p.message, 400);
  var pid = clean_(p.place_id, 120), page = clean_(p.page, 300);
  if (!name || !pid || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || tip.length < 20) return reply_('invalid');
  if (/https?:\/\/|www\.|@/i.test(tip)) return reply_('invalid');          // no links or addresses in tips
  if (limited_(email)) return reply_('limited');
  var sh = tipsSheet_();
  sh.appendRow([new Date(), pid, page, name, email, tip, 'Pending']);
  var to = PropertiesService.getScriptProperties().getProperty('TO_EMAIL');
  if (to) {
    MailApp.sendEmail({ to: to, subject: '[Restroze] New diner tip to approve',
                        body: 'A tip is waiting for approval.\n\nPage: ' + page + '\n\n' + tip + '\n\nOpen the sheet and set status to Approved or Rejected:\n' +
                              tipsSheetUrl_() + '\n', name: 'Restroze tips' });
  }
  return reply_('ok');
}

function tipsSheetUrl_() {
  var id = PropertiesService.getScriptProperties().getProperty('TIPS_SHEET_ID');
  return id ? 'https://docs.google.com/spreadsheets/d/' + id : '';
}

/** Approved tips only, with no email addresses. The website build reads this at ?action=tips. */
function approvedTips_() {
  var id = PropertiesService.getScriptProperties().getProperty('TIPS_SHEET_ID');
  if (!id) return { tips: [] };
  var rows = tipsSheet_().getDataRange().getValues(), out = [];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][6]).trim() !== 'Approved') continue;
    var d = rows[i][0] instanceof Date ? Utilities.formatDate(rows[i][0], 'UTC', 'yyyy-MM-dd') : '';
    out.push({ place_id: String(rows[i][1]), name: String(rows[i][3]), text: String(rows[i][5]), date: d });
  }
  return { tips: out };
}

function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'tips') {
    return ContentService.createTextOutput(JSON.stringify(approvedTips_())).setMimeType(ContentService.MimeType.JSON);
  }
  return reply_('contact form is running');
}

function clean_(v, max) {
  return String(v || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

function limited_(email) {
  var cache = CacheService.getScriptCache();
  var keys = ['all', 'e:' + email.toLowerCase()], caps = [MAX_PER_HOUR, MAX_PER_SENDER], hit = false;
  for (var i = 0; i < keys.length; i++) {
    var n = Number(cache.get(keys[i]) || 0);
    if (n >= caps[i]) hit = true;
    cache.put(keys[i], String(n + 1), 3600);
  }
  return hit;
}

function reply_(text) {
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.TEXT);
}
