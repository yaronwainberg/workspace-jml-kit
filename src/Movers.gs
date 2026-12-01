/**
 * Mover flow: moves a user to a new role. Removes the old role's groups,
 * adds the new role's groups, updates OU, title, department and manager.
 * Baseline groups are never touched.
 */
function processMovers() {
  const flow = 'Mover';
  startRun_(flow);
  const { sheet, headers, rows } = readRows_(CONFIG.SHEETS.MOVERS);
  const ready = readyRows_(rows, 'Effective Date');

  ready.forEach((r) => {
    const email = String(r['Primary Email'] || '').trim();
    try {
      if (!email) throw new Error('Missing "Primary Email"');
      if (!String(r['New Role'] || '').trim()) throw new Error('Missing "New Role"');
      const user = AdminDirectory.Users.get(email);
      const newRole = getRole_(r['New Role']);
      const baseline = CONFIG.BASELINE_GROUPS.map((g) => g.toLowerCase());
      const newGroups = newRole.groups.map((g) => g.toLowerCase());

      // Only remove groups that belong to a defined role, so manually granted
      // access (projects, committees) is left for a human to review.
      const roleManagedGroups = allRoleGroups_();
      const current = listUserGroups_(email).map((g) => g.toLowerCase());
      const toRemove = current.filter((g) =>
        roleManagedGroups.has(g) && !newGroups.includes(g) && !baseline.includes(g));
      const toAdd = newGroups.filter((g) => !current.includes(g));
      const unmanaged = current.filter((g) => !roleManagedGroups.has(g) && !baseline.includes(g));

      if (user.orgUnitPath !== newRole.ou) {
        step_(flow, email, `Move OU ${user.orgUnitPath} → ${newRole.ou}`, () => {
          AdminDirectory.Users.update({ orgUnitPath: newRole.ou }, email);
          return 'moved';
        });
      }

      const newManager = String(r['New Manager Email'] || '').trim();
      step_(flow, email, `Update title "${newRole.title}"${newManager ? `, manager ${newManager}` : ''}`, () => {
        const patch = { organizations: [{ title: newRole.title, department: newRole.department, primary: true }] };
        if (newManager) patch.relations = [{ type: 'manager', value: newManager }];
        AdminDirectory.Users.update(patch, email);
        return 'updated';
      });

      toRemove.forEach((g) => step_(flow, email, `Remove from group ${g}`, () => removeFromGroup_(g, email)));
      toAdd.forEach((g) => step_(flow, email, `Add to group ${g}`, () => addToGroup_(g, email)));

      const note = unmanaged.length ? `Review manually: ${unmanaged.join(', ')}` : '';
      if (note) step_(flow, email, note, null);

      writeFields_(sheet, headers, r._row, CONFIG.DRY_RUN
        ? { 'Notes': `Dry run OK → -${toRemove.length} / +${toAdd.length} groups. ${note}`.trim() }
        : { 'Status': 'Done', 'Processed At': nowStamp_(), 'Notes': note });
    } catch (e) {
      writeFields_(sheet, headers, r._row, { 'Status': 'Error', 'Notes': e.message });
      logFailure_(flow, email || `row ${r._row}`, e.message);
    }
  });

  sendRunSummary_(flow);
  return ready.length;
}

/** Every group referenced by any role (lower-cased). */
function allRoleGroups_() {
  const { rows } = readRows_(CONFIG.SHEETS.ROLES);
  const set = new Set();
  rows.forEach((r) => String(r['Groups'] || '').split(/[,;\n]/)
    .map((g) => g.trim().toLowerCase()).filter(Boolean).forEach((g) => set.add(g)));
  return set;
}
