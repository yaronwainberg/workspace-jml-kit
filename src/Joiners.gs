/**
 * Joiner flow: creates the account, places it by role, assigns license and groups,
 * and hands credentials to the manager.
 */
function processJoiners() {
  const flow = 'Joiner';
  startRun_(flow);
  const { sheet, headers, rows } = readRows_(CONFIG.SHEETS.JOINERS);
  const ready = readyRows_(rows, 'Start Date');
  const itNotes = [];

  ready.forEach((r) => {
    const name = `${r['First Name']} ${r['Last Name']}`.trim();
    try {
      ['First Name', 'Last Name', 'Role', 'Manager Email'].forEach((f) => {
        if (!String(r[f] || '').trim()) throw new Error(`Missing "${f}"`);
      });
      const role = getRole_(r['Role']);
      const email = String(r['Primary Email'] || '').trim() || buildPrimaryEmail_(r['First Name'], r['Last Name']);
      if (CONFIG.DRY_RUN === false && userExists_(email)) {
        throw new Error(`${email} already exists — clear "Primary Email" or fix the row`);
      }
      const tempPassword = generateTempPassword_();
      const manager = String(r['Manager Email']).trim();

      step_(flow, email, `Create user ${name} in ${role.ou}`, () => {
        AdminDirectory.Users.insert({
          primaryEmail: email,
          name: { givenName: String(r['First Name']).trim(), familyName: String(r['Last Name']).trim() },
          password: tempPassword,
          changePasswordAtNextLogin: true,
          orgUnitPath: role.ou,
          organizations: [{ title: role.title, department: role.department, primary: true }],
          relations: [{ type: 'manager', value: manager }],
          recoveryEmail: String(r['Personal Email'] || '').trim() || undefined,
        });
        return 'created';
      });

      step_(flow, email, `Assign license ${CONFIG.DEFAULT_LICENSE.skuId}`, () => {
        AdminLicenseManager.LicenseAssignments.insert(
          { userId: email }, CONFIG.DEFAULT_LICENSE.productId, CONFIG.DEFAULT_LICENSE.skuId);
        return 'assigned';
      });

      [...CONFIG.BASELINE_GROUPS, ...role.groups].forEach((g) => {
        step_(flow, email, `Add to group ${g}`, () => addToGroup_(g, email));
      });

      if (CONFIG.SEND_CREDENTIALS_TO_MANAGER) {
        step_(flow, email, `Send welcome pack to manager ${manager}`, () => {
          MailApp.sendEmail({
            to: manager,
            subject: `Account ready for ${name} — starts ${formatDate_(r['Start Date'])}`,
            body: [
              `Hi,`,
              ``,
              `${name}'s Google Workspace account is ready.`,
              ``,
              `Email: ${email}`,
              `Temporary password: ${tempPassword}`,
              ``,
              `Please hand this over in person or by phone on day one — do not forward this email.`,
              `They will be asked to set a new password and enroll in 2-Step Verification at first sign-in.`,
              ``,
              `IT`,
            ].join('\n'),
          });
          return 'sent';
        });
      } else {
        itNotes.push(`${email} temporary password: ${CONFIG.DRY_RUN ? '(not generated in dry run)' : tempPassword}`);
      }

      if (!CONFIG.DRY_RUN) {
        writeFields_(sheet, headers, r._row, {
          'Status': 'Done', 'Primary Email': email, 'Processed At': nowStamp_(), 'Notes': '',
        });
      } else {
        writeFields_(sheet, headers, r._row, { 'Notes': `Dry run OK → would create ${email}` });
      }
    } catch (e) {
      writeFields_(sheet, headers, r._row, { 'Status': 'Error', 'Notes': e.message });
      logFailure_(flow, String(r['Primary Email'] || name), e.message);
    }
  });

  sendRunSummary_(flow, itNotes);
  return ready.length;
}

function formatDate_(d) {
  if (!d) return 'TBD';
  return Utilities.formatDate(new Date(d), Session.getScriptTimeZone(), 'EEE d MMM yyyy');
}
