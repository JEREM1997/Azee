// Google Apps Script (script.google.com) run on a Gmail account that receives the Manor SLSRPT emails.
// Sends each new Body.csv to the KKOPS import function, then labels the email so it is never sent twice.
// Setup: Project settings > Script properties > MANOR_IMPORT_SECRET (same value as the Supabase secret),
// then Triggers > importManorSales, time-driven, every hour.
const FUNCTION_URL = 'https://ephauclulllemylxomwl.supabase.co/functions/v1/import-manor-sales';
const LABEL = 'KKOPS importé';
const ALERT_TO = 'jeremie@krispykreme.ch';
const ALERT_CC = 'nicolas@krispykreme.ch';

function importManorSales(days) {
  days = typeof days === 'number' ? days : 7; // time triggers pass an event object, not a number
  const secret = PropertiesService.getScriptProperties().getProperty('MANOR_IMPORT_SECRET');
  if (!secret) throw new Error('MANOR_IMPORT_SECRET manquant dans les propriétés du script');
  const label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  const threads = GmailApp.search(`filename:Body.csv newer_than:${days}d -label:"${LABEL}"`);
  console.log(`${threads.length} mail(s) Manor trouvé(s)`);
  const alerts = [];

  for (const thread of threads) {
    for (const message of thread.getMessages()) {
      // Gmail search cannot match "SLSRPT" inside "SLSRPT_20010017", so the subject is checked here.
      if (!/^SLSRPT/i.test(message.getSubject())) continue;
      for (const file of message.getAttachments()) {
        if (!/\.csv$/i.test(file.getName())) continue;
        const res = UrlFetchApp.fetch(FUNCTION_URL, {
          method: 'post',
          contentType: 'text/csv',
          payload: file.getDataAsString(),
          headers: { 'x-import-secret': secret },
          muteHttpExceptions: true,
        });
        // Leave the email unlabelled on failure so the next hourly run retries it.
        if (res.getResponseCode() !== 200) throw new Error(`Import Manor échoué : ${res.getContentText()}`);
        console.log(res.getContentText());
        alerts.push(...(JSON.parse(res.getContentText()).alerts || []));
      }
    }
    thread.addLabel(label);
  }
  if (alerts.length) {
    GmailApp.sendEmail(ALERT_TO, `Alerte prix Manor : ${alerts.length} vente(s) à prix anormal`,
      'Ventes de boîtes Manor encaissées plus de 15 % sous le prix public :\n\n- ' + alerts.join('\n- ') +
      '\n\nMessage automatique KKOPS.', { cc: ALERT_CC });
  }
}

// Run once by hand to import the past 60 days (Manor emails already in the mailbox).
function backfillManorSales() {
  importManorSales(60);
}

// Reminder 48h after a delivery whose reception / waste is still missing in KKOPS.
// Setup: Triggers > sendEntryReminders, time-driven, day timer (e.g. 9am to 10am).
const REMINDERS_URL = 'https://ephauclulllemylxomwl.supabase.co/functions/v1/entry-reminders';

function sendEntryReminders() {
  const secret = PropertiesService.getScriptProperties().getProperty('MANOR_IMPORT_SECRET');
  const res = UrlFetchApp.fetch(REMINDERS_URL, { method: 'post', headers: { 'x-import-secret': secret }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error(`Rappels KKOPS échoués : ${res.getContentText()}`);
  const { date, reminders, noEmail } = JSON.parse(res.getContentText());
  const day = `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`;
  for (const r of reminders) {
    GmailApp.sendEmail(r.email, `Rappel KKOPS : réception et déchets du ${day} à compléter`,
      `Bonjour,\n\nLa réception et les déchets de la livraison du ${day} pour ${r.store} ne sont pas encore complétés dans KKOPS.\n\n` +
      `Merci de les saisir dès que possible sur https://kkops.netlify.app : sans ces chiffres, nous ne pouvons pas ajuster vos quantités.\n\n` +
      `Merci et belle journée,\n\nKrispy Kreme Switzerland`, { cc: ALERT_CC });
  }
  // Shops still incomplete but with no reminder email set in KKOPS: tell Jérémie so nobody is forgotten.
  if (noEmail.length) {
    GmailApp.sendEmail(ALERT_TO, `KKOPS : ${noEmail.length} magasin(s) sans email de rappel`,
      `Livraison du ${day} incomplète, mais aucun email de rappel n'est renseigné pour :\n\n- ${noEmail.join('\n- ')}\n\n` +
      `À ajouter dans KKOPS > Contrôle des saisies.`);
  }
  console.log(res.getContentText());
}
