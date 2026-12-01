/**
 * Leaver flow, in the order that closes access fastest:
 *   1. Reset password and sign out of every session
 *   2. Revoke OAuth tokens, app passwords and backup codes
 *   3. Suspend the account and move it to the Offboarded OU
 *   4. Remove from all groups (list saved in the audit log for rollback)
 *   5. Transfer Drive and Calendar data to the manager or named owner
 *   6. Release the license (optional)
 *
 * The account is suspended, never deleted — deletion stays a deliberate,
 * manual decision after the retention period.
 */
function processLeavers() {
  const flow = 'Leaver';
  startRun_(flow);
  const { sheet, headers, rows } = readRows_(CONFIG.SHEETS.LEAVERS);
  const ready = readyRows_(rows, 'Last Day');

  ready.forEach((r) => {
    const email = String(r['Primary Email'] || '').trim();
    try {
      if (!email) throw new Error('Missing "Primary Email"');
      const user = AdminDirectory.Users.get(email);
      const managerRel = (user.relations || []).find((x) => x.type === 'manager');
      const transferTo = String(r['Transfer Data To'] || '').trim() || (managerRel && managerRel.value);
      if (!transferTo) throw new Error('No "Transfer Data To" and no manager on the account');
      if (transferTo.toLowerCase() === email.toLowerCase()) throw new Error('Cannot transfer data to the leaver');

      // 1. Kill access.
      step_(flow, email, 'Reset password to random value', () => {
        AdminDirectory.Users.update({ password: generateTempPassword_() + generateTempPassword_() }, email);
        return 'reset';
      });
      step_(flow, email, 'Sign out of all sessions', () => {
        AdminDirectory.Users.signOut(email);
        return 'signed out';
      });

      // 2. Revoke everything that survives a password change.
      step_(flow, email, 'Revoke OAuth tokens', () => {
        const tokens = (AdminDirectory.Tokens.list(email).items || []);
        tokens.forEach((t) => AdminDirectory.Tokens.remove(email, t.clientId));
        return `${tokens.length} revoked: ${tokens.map((t) => t.displayText).join(', ')}`;
      });
      step_(flow, email, 'Delete app passwords', () => {
        const asps = (AdminDirectory.Asps.list(email).items || []);
        asps.forEach((a) => AdminDirectory.Asps.remove(email, a.codeId));
        return `${asps.length} removed`;
      });
      step_(flow, email, 'Invalidate 2SV backup codes', () => {
        AdminDirectory.VerificationCodes.invalidate(email);
        return 'invalidated';
      });

      // 3. Suspend and park.
      step_(flow, email, `Suspend and move to ${CONFIG.LEAVERS_OU}`, () => {
        AdminDirectory.Users.update({ suspended: true, orgUnitPath: CONFIG.LEAVERS_OU }, email);
        return 'suspended';
      });

      // 4. Groups — record them first so access can be restored if needed.
      const groups = listUserGroups_(email);
      step_(flow, email, `Group memberships before removal: ${groups.join(', ') || 'none'}`, null);
      groups.forEach((g) => step_(flow, email, `Remove from group ${g}`, () => removeFromGroup_(g, email)));

      // 5. Data transfer (Drive + Calendar).
      step_(flow, email, `Transfer Drive & Calendar to ${transferTo}`, () => transferData_(email, transferTo));

      // 6. License.
      if (CONFIG.RELEASE_LICENSE_ON_LEAVE) {
        step_(flow, email, 'Release license', () => releaseLicenses_(email));
      }

      writeFields_(sheet, headers, r._row, CONFIG.DRY_RUN
        ? { 'Notes': `Dry run OK → ${groups.length} groups, data to ${transferTo}` }
        : { 'Status': 'Done', 'Processed At': nowStamp_(), 'Notes': `Data → ${transferTo}` });
    } catch (e) {
      writeFields_(sheet, headers, r._row, { 'Status': 'Error', 'Notes': e.message });
      logFailure_(flow, email || `row ${r._row}`, e.message);
    }
  });

  sendRunSummary_(flow);
  return ready.length;
}

/** Starts a Data Transfer job for Drive and Calendar. Returns the transfer ID. */
function transferData_(fromEmail, toEmail) {
  const from = AdminDirectory.Users.get(fromEmail, { fields: 'id' }).id;
  const to = AdminDirectory.Users.get(toEmail, { fields: 'id' }).id;
  const apps = (AdminDataTransfer.Applications.list().applications || []);
  const byName = (n) => apps.find((a) => a.name === n);
  const drive = byName('Drive and Docs');
  const calendar = byName('Calendar');
  const appData = [];
  if (drive) {
    appData.push({
      applicationId: drive.id,
      applicationTransferParams: [{ key: 'PRIVACY_LEVEL', value: ['PRIVATE', 'SHARED'] }],
    });
  }
  if (calendar) {
    appData.push({
      applicationId: calendar.id,
      applicationTransferParams: [{ key: 'RELEASE_RESOURCES', value: ['TRUE'] }],
    });
  }
  if (!appData.length) throw new Error('Drive/Calendar transfer applications not found');
  const res = AdminDataTransfer.Transfers.insert({
    oldOwnerUserId: from,
    newOwnerUserId: to,
    applicationDataTransfers: appData,
  });
  return `transfer ${res.id} started`;
}

/** Removes every license the user holds for the configured product. */
function releaseLicenses_(email) {
  const { productId, skuId } = CONFIG.DEFAULT_LICENSE;
  try {
    AdminLicenseManager.LicenseAssignments.remove(productId, skuId, email);
    return `released ${skuId}`;
  } catch (e) {
    if (String(e.message).match(/not found|404|does not have/i)) return 'no license to release';
    throw e;
  }
}
