/**
 * Sheet menu, first-time setup and scheduling.
 */
function onOpen() {
  const mode = CONFIG.DRY_RUN ? 'DRY RUN' : 'LIVE';
  SpreadsheetApp.getUi()
    .createMenu(`JML (${mode})`)
    .addItem('Process joiners', 'menuJoiners')
    .addItem('Process movers', 'menuMovers')
    .addItem('Process leavers', 'menuLeavers')
    .addSeparator()
    .addItem('Run all', 'runAll')
    .addSeparator()
    .addItem('Set up sheets', 'setupSheets')
    .addItem('Install daily 07:00 run', 'installDailyTrigger')
    .addItem('Remove daily run', 'removeTriggers')
    .addToUi();
}

function menuJoiners() { confirmAndRun_('joiners', processJoiners); }
function menuMovers() { confirmAndRun_('movers', processMovers); }
function menuLeavers() { confirmAndRun_('leavers', processLeavers); }

function confirmAndRun_(label, fn) {
  const ui = SpreadsheetApp.getUi();
  if (!CONFIG.DRY_RUN) {
    const ok = ui.alert(`Process ${label} LIVE?`,
      'This will change real accounts. Check the Ready rows first.', ui.ButtonSet.OK_CANCEL);
    if (ok !== ui.Button.OK) return;
  }
  const count = fn();
  ui.alert(`${count} ${label} processed${CONFIG.DRY_RUN ? ' (dry run — nothing changed)' : ''}. See the Audit Log tab.`);
}

/** Entry point for the scheduled trigger. Leavers first: removing access is the priority. */
function runAll() {
  processLeavers();
  processMovers();
  processJoiners();
}

/** Creates any missing tabs with headers, validation and a sample role. */
function setupSheets() {
  const ss = SpreadsheetApp.getActive();
  const tabs = [
    [CONFIG.SHEETS.JOINERS, COLUMNS.JOINERS],
    [CONFIG.SHEETS.MOVERS, COLUMNS.MOVERS],
    [CONFIG.SHEETS.LEAVERS, COLUMNS.LEAVERS],
    [CONFIG.SHEETS.ROLES, COLUMNS.ROLES],
    [CONFIG.SHEETS.AUDIT, COLUMNS.AUDIT],
  ];
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['Draft', 'Ready', 'Done', 'Error'], true).build();

  tabs.forEach(([name, cols]) => {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
    const statusCol = cols.indexOf('Status');
    if (statusCol !== -1) sheet.getRange(2, statusCol + 1, 999, 1).setDataValidation(statusRule);
  });

  const roles = ss.getSheetByName(CONFIG.SHEETS.ROLES);
  if (roles.getLastRow() === 1) {
    roles.appendRow(['Support Engineer', '/Employees/Support',
      `support@${CONFIG.DOMAIN}, helpdesk@${CONFIG.DOMAIN}`, 'Support Engineer', 'Customer Success']);
  }
  ss.getSheetByName(CONFIG.SHEETS.AUDIT).protect().setWarningOnly(true);
  SpreadsheetApp.getUi().alert('Sheets are ready. Fill in the Roles tab, then add people with Status = Ready.');
}

function installDailyTrigger() {
  removeTriggers();
  ScriptApp.newTrigger('runAll').timeBased().everyDays(1).atHour(7).create();
  SpreadsheetApp.getUi().alert('Daily run scheduled for about 07:00 (script time zone).');
}

function removeTriggers() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'runAll')
    .forEach((t) => ScriptApp.deleteTrigger(t));
}
