# Report emails

**Send Report** posts the report to a Google Apps Script, which emails it to the Google account that owns the script. The site is static and has no server, so something outside it has to send the email. The code is `scripts/report-mailer.gs`.

The owner's address is never in this repo, the built site, or the script's replies. The script's web address is in the site, so anyone can find it and post to it. That's why the script accepts only reports, caps their size, and stops at 50 a day.

## Set up the script

Only the owner can do this, because it runs under their Google account.

1. Sign in to the Google account that should receive the reports, and open <https://script.google.com>.
2. Click **New project**, and name it `VTES reports`.
3. Delete the code in the editor, paste in all of `scripts/report-mailer.gs`, and click the **Save** icon.
4. In the function list next to **Debug**, choose `sendTestReport`, and click **Run**.
5. Google asks for permission to send email as you and see your address. It may warn that it hasn't verified the app, because you just wrote it. Click **Advanced**, and go to the project. Tick the box beside every permission, and then continue. If you miss one, the log says "You do not have permission to call MailApp.sendEmail". Run `sendTestReport` again, and Google asks for it.
6. Check your inbox for an email with the subject **VTES report: Test (test)**.
7. Click **Deploy** > **New deployment**. Click the gear icon, and choose **Web app**.
8. Set **Execute as** to **Me** and **Who has access** to **Anyone**, and click **Deploy**.
9. Copy the **Web app URL**, which ends in `/exec`, and put it in `REPORT_URL` in `src/ui/report.ts`. It isn't a secret.

## Change the script

Edit the code, and then click **Deploy** > **Manage deployments**, edit the deployment, and choose **New version**. This keeps the same web address. A new deployment gets a different one.

To stop all report emails, archive the deployment in the same place. Players then see that the report wasn't sent, and can still download it.
