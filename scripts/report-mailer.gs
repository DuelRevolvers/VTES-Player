/**
 * Emails problem reports to whoever deployed this script
 * (docs/report-mailer.md). It runs on Google Apps Script, not in the
 * platform: the site has no server, and this repo is public.
 *
 * NO ADDRESS IS WRITTEN HERE. The script asks Google who owns it when it
 * runs. Don't add an address to this file or return one in a reply.
 */

/** Google allows a personal account about 100 recipients a day. Stop well
 *  short, so a flood of reports can't use up the account's allowance. */
var MAX_PER_DAY = 50;
/** A full game's report is under 0.5 MB. */
var MAX_CHARS = 3000000;

function doPost(e) {
  try {
    var text = (e && e.postData && e.postData.contents) || "";
    if (text === "" || text.length > MAX_CHARS) return reply(false, "size");

    var report;
    try {
      report = JSON.parse(text);
    } catch (err) {
      return reply(false, "format");
    }
    if (!report || report.kind !== "vtes-report") return reply(false, "format");
    if (!underDailyLimit()) return reply(false, "limit");

    var category = line(report.category, 60) || "No category";
    var version = line(report.platformVersion, 20) || "unknown version";
    var log = Array.isArray(report.log) ? report.log.slice(-40) : [];
    var body = [
      "Category: " + category,
      "Version: " + version,
      "Sent by: " + (report.save ? "the host (full game attached)" : "a guest (only what they could see)"),
      "",
      "What happened:",
      String(report.description || "(nothing written)").slice(0, 10000),
      "",
      "Last log lines:",
    ].concat(log.map(function (l) { return "  " + line(l, 300); })).join("\n");

    var stamp = Utilities.formatDate(new Date(), "UTC", "yyyy-MM-dd-HHmmss");
    MailApp.sendEmail({
      to: Session.getEffectiveUser().getEmail(),
      subject: "VTES report: " + category + " (" + version + ")",
      body: body,
      attachments: [Utilities.newBlob(text, "application/json", "vtes-report-" + stamp + ".json")],
    });
    return reply(true);
  } catch (err) {
    // The details go to the script's own log. A reply is public.
    console.error(err);
    return reply(false, "failed");
  }
}

/** Opening the address in a browser shows that it's running. */
function doGet() {
  return reply(true);
}

/** Run this once from the editor to grant permission and get a test email. */
function sendTestReport() {
  // Google lets you leave a permission unticked. This asks again for any
  // that's missing; otherwise doPost would catch the error and hide it.
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  var result = doPost({
    postData: {
      contents: JSON.stringify({
        kind: "vtes-report",
        platformVersion: "test",
        category: "Test",
        description: "If you can read this, report emails work.",
        log: [],
      }),
    },
  });
  console.log(result.getContent());
}

/** Text from a stranger, made safe for a subject or a single line. */
function line(value, max) {
  return String(value === undefined || value === null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max);
}

/** Count today's reports. Two can arrive at once, so it takes a lock. */
function underDailyLimit() {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var props = PropertiesService.getScriptProperties();
    var today = Utilities.formatDate(new Date(), "UTC", "yyyy-MM-dd");
    var count = props.getProperty("day") === today ? Number(props.getProperty("count")) || 0 : 0;
    if (count >= MAX_PER_DAY) return false;
    props.setProperties({ day: today, count: String(count + 1) });
    return true;
  } finally {
    lock.releaseLock();
  }
}

function reply(ok, reason) {
  return ContentService.createTextOutput(JSON.stringify(ok ? { ok: true } : { ok: false, reason: reason }))
    .setMimeType(ContentService.MimeType.JSON);
}
