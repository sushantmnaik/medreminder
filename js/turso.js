/* ==========================================================================
   DoseCue — Turso (libSQL / SQLite) Free HTTP Pipeline Sync Client
   Syncs users, patients, guardians, schedules, dose logs & alerts via /v2/pipeline.
   ========================================================================== */
window.DoseCueTurso = (function () {
  function normalizeUrl(raw) {
    if (!raw) return "";
    let u = raw.trim().replace(/\/+$/, "");
    if (u.startsWith("libsql://")) u = "https://" + u.slice("libsql://".length);
    if (!u.startsWith("https://") && !u.startsWith("http://")) u = "https://" + u;
    return u;
  }

  function encodeArg(val) {
    if (val === null || val === undefined) return { type: "null" };
    if (typeof val === "boolean") return { type: "integer", value: val ? "1" : "0" };
    if (typeof val === "number") {
      return Number.isInteger(val)
        ? { type: "integer", value: String(val) }
        : { type: "float", value: val };
    }
    return { type: "text", value: String(val) };
  }

  function decodeCell(cell) {
    if (!cell || cell.type === "null") return null;
    if (cell.type === "integer") return Number(cell.value);
    if (cell.type === "float") return Number(cell.value);
    return cell.value;
  }

  function rowsToObjects(result) {
    if (!result || !result.cols || !result.rows) return [];
    const cols = result.cols.map(c => c.name);
    return result.rows.map(row => {
      const obj = {};
      for (let i = 0; i < cols.length; i++) obj[cols[i]] = decodeCell(row[i]);
      return obj;
    });
  }

  async function pipeline(tursoCfg, statements) {
    const base = normalizeUrl(tursoCfg && tursoCfg.url);
    const token = (tursoCfg && tursoCfg.token ? tursoCfg.token : "").trim();
    if (!base || !token) throw new Error("Enter both your Turso Database URL and Auth Token.");

    const requests = statements.map(stmt => ({
      type: "execute",
      stmt: { sql: stmt.sql, args: (stmt.args || []).map(encodeArg) }
    }));
    requests.push({ type: "close" });

    const resp = await fetch(`${base}/v2/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ requests })
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      throw new Error(`Turso HTTP ${resp.status}: ${text.slice(0, 140) || resp.statusText}`);
    }

    const data = await resp.json();
    const out = [];
    for (let i = 0; i < statements.length; i++) {
      const r = data.results && data.results[i];
      if (!r || r.type === "error") {
        const msg = r && r.error && r.error.message ? r.error.message : "Query execution failed";
        throw new Error(msg);
      }
      out.push(rowsToObjects(r.response && r.response.result));
    }
    return out;
  }

  function splitStatements(sqlText) {
    return sqlText.split(";").map(s => s.trim()).filter(Boolean).map(sql => ({ sql }));
  }

  async function testAndInit(tursoCfg) {
    await pipeline(tursoCfg, splitStatements(DoseCueConfig.SCHEMA_SQL));
    // Safe additive migrations for older v1 databases
    for (const sql of [
      "ALTER TABLE schedules ADD COLUMN patient_id TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE dose_logs ADD COLUMN patient_id TEXT NOT NULL DEFAULT ''"
    ]) {
      try { await pipeline(tursoCfg, [{ sql }]); } catch (_) { /* column already exists */ }
    }
    await pipeline(tursoCfg, [{ sql: "SELECT 1 AS ok" }]);
    return true;
  }

  async function deleteRemote(tursoCfg, table, id) {
    if (!isConfigured(tursoCfg) || !navigator.onLine) return;
    const allowed = ["users", "patients", "guardians", "schedules", "dose_logs", "alerts"];
    if (!allowed.includes(table)) return;
    const hid = (tursoCfg.householdId || "default").trim() || "default";
    const sql = table === "users"
      ? "DELETE FROM users WHERE id = ?"
      : `DELETE FROM ${table} WHERE household_id = ? AND id = ?`;
    const args = table === "users" ? [id] : [hid, id];
    try { await pipeline(tursoCfg, [{ sql, args }]); } catch (_) {}
  }

  function mergeByUpdatedAt(localArr, remoteArr) {
    const map = new Map();
    for (const item of localArr) map.set(item.id, item);
    for (const r of remoteArr) {
      const existing = map.get(r.id);
      if (!existing || String(r.updated_at || "") >= String(existing.updated_at || "")) {
        map.set(r.id, r);
      }
    }
    return Array.from(map.values());
  }

  function isConfigured(tursoCfg) {
    return Boolean(tursoCfg && tursoCfg.url && tursoCfg.url.trim() && tursoCfg.token && tursoCfg.token.trim());
  }

  async function sync(tursoCfg, state, localUsers = []) {
    const hid = (tursoCfg.householdId || "default").trim() || "default";
    await testAndInit(tursoCfg);

    const pushStmts = [];

    for (const u of localUsers) {
      pushStmts.push({
        sql: `INSERT INTO users (id, household_id, name, email, phone, role, password_salt, password_hash, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                household_id=excluded.household_id, name=excluded.name, email=excluded.email,
                phone=excluded.phone, role=excluded.role, password_salt=excluded.password_salt,
                password_hash=excluded.password_hash, updated_at=excluded.updated_at
              WHERE excluded.updated_at >= users.updated_at`,
        args: [
          u.id, u.householdId || hid, u.name, u.email, u.phone || "",
          u.role || "guardian", u.passwordSalt, u.passwordHash,
          u.createdAt || new Date().toISOString(), u.updatedAt || new Date().toISOString()
        ]
      });
    }

    for (const p of (state.patients || [])) {
      pushStmts.push({
        sql: `INSERT INTO patients (id, household_id, name, age, relation, phone, notes, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(household_id, id) DO UPDATE SET
                name=excluded.name, age=excluded.age, relation=excluded.relation,
                phone=excluded.phone, notes=excluded.notes, updated_at=excluded.updated_at
              WHERE excluded.updated_at >= patients.updated_at`,
        args: [
          p.id, hid, p.name, p.age ? Number(p.age) : null,
          p.relation || "Self", p.phone || "", p.notes || "",
          p.updatedAt || new Date().toISOString()
        ]
      });
    }

    for (const g of (state.guardians || [])) {
      pushStmts.push({
        sql: `INSERT INTO guardians (id, household_id, name, relation, phone, email, notify_missed, notify_refill, is_primary, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(household_id, id) DO UPDATE SET
                name=excluded.name, relation=excluded.relation, phone=excluded.phone,
                email=excluded.email, notify_missed=excluded.notify_missed,
                notify_refill=excluded.notify_refill, is_primary=excluded.is_primary,
                updated_at=excluded.updated_at
              WHERE excluded.updated_at >= guardians.updated_at`,
        args: [
          g.id, hid, g.name, g.relation || "Parent / Guardian", g.phone || "", g.email || "",
          g.notifyMissed ? 1 : 0, g.notifyRefill ? 1 : 0, g.isPrimary ? 1 : 0,
          g.updatedAt || new Date().toISOString()
        ]
      });
    }

    for (const s of state.schedules) {
      pushStmts.push({
        sql: `INSERT INTO schedules (id, household_id, patient_id, name, dosage, compartment, time, days_json, instructions, remaining_pills, refill_threshold, pills_per_dose, active, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(household_id, id) DO UPDATE SET
                patient_id=excluded.patient_id, name=excluded.name, dosage=excluded.dosage,
                compartment=excluded.compartment, time=excluded.time, days_json=excluded.days_json,
                instructions=excluded.instructions, remaining_pills=excluded.remaining_pills,
                refill_threshold=excluded.refill_threshold, pills_per_dose=excluded.pills_per_dose,
                active=excluded.active, updated_at=excluded.updated_at
              WHERE excluded.updated_at >= schedules.updated_at`,
        args: [
          s.id, hid, s.patientId || "", s.name, s.dosage || "", Number(s.compartment), s.time,
          JSON.stringify(s.days || [0, 1, 2, 3, 4, 5, 6]), s.instructions || "",
          Number(s.remainingPills ?? 30), Number(s.refillThreshold ?? 7),
          Number(s.pillsPerDose ?? 1), s.active ? 1 : 0, s.updatedAt || new Date().toISOString()
        ]
      });
    }

    for (const l of state.logs) {
      pushStmts.push({
        sql: `INSERT INTO dose_logs (id, household_id, patient_id, schedule_id, medication_name, dosage, compartment, scheduled_date, scheduled_time, status, action_time, snooze_count, source, note, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(household_id, id) DO UPDATE SET
                patient_id=excluded.patient_id, medication_name=excluded.medication_name,
                dosage=excluded.dosage, compartment=excluded.compartment,
                scheduled_date=excluded.scheduled_date, scheduled_time=excluded.scheduled_time,
                status=excluded.status, action_time=excluded.action_time,
                snooze_count=excluded.snooze_count, source=excluded.source,
                note=excluded.note, updated_at=excluded.updated_at
              WHERE excluded.updated_at >= dose_logs.updated_at`,
        args: [
          l.id, hid, l.patientId || "", l.scheduleId || "", l.medicationName, l.dosage || "",
          Number(l.compartment), l.scheduledDate, l.scheduledTime, l.status,
          l.actionTime || null, Number(l.snoozeCount || 0), l.source || "app",
          l.note || "", l.updatedAt || new Date().toISOString()
        ]
      });
    }

    for (const a of state.alerts) {
      pushStmts.push({
        sql: `INSERT INTO alerts (id, household_id, type, title, message, compartment, schedule_id, resolved, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(household_id, id) DO UPDATE SET
                title=excluded.title, message=excluded.message, resolved=excluded.resolved,
                updated_at=excluded.updated_at
              WHERE excluded.updated_at >= alerts.updated_at`,
        args: [
          a.id, hid, a.type, a.title, a.message,
          a.compartment ? Number(a.compartment) : null,
          a.scheduleId || null, a.resolved ? 1 : 0,
          a.createdAt || new Date().toISOString(), a.updatedAt || new Date().toISOString()
        ]
      });
    }

    for (let i = 0; i < pushStmts.length; i += 40) {
      await pipeline(tursoCfg, pushStmts.slice(i, i + 40));
    }

    const [rUsers, rPatients, rGuardians, rSchedules, rLogs, rAlerts] = await pipeline(tursoCfg, [
      { sql: "SELECT * FROM users WHERE household_id = ?", args: [hid] },
      { sql: "SELECT * FROM patients WHERE household_id = ?", args: [hid] },
      { sql: "SELECT * FROM guardians WHERE household_id = ?", args: [hid] },
      { sql: "SELECT * FROM schedules WHERE household_id = ?", args: [hid] },
      { sql: "SELECT * FROM dose_logs WHERE household_id = ? ORDER BY scheduled_date DESC, scheduled_time DESC LIMIT 500", args: [hid] },
      { sql: "SELECT * FROM alerts WHERE household_id = ? ORDER BY created_at DESC LIMIT 200", args: [hid] }
    ]);

    const normUsers = rUsers.map(r => ({
      id: r.id,
      householdId: r.household_id || hid,
      name: r.name,
      email: r.email,
      phone: r.phone || "",
      role: r.role || "guardian",
      passwordSalt: r.password_salt,
      passwordHash: r.password_hash,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));

    const normPatients = rPatients.map(r => ({
      id: r.id, name: r.name, age: r.age, relation: r.relation || "Self",
      phone: r.phone || "", notes: r.notes || "", updatedAt: r.updated_at, updated_at: r.updated_at
    }));

    const normGuardians = rGuardians.map(r => ({
      id: r.id, name: r.name, relation: r.relation || "Parent / Guardian",
      phone: r.phone || "", email: r.email || "",
      notifyMissed: Boolean(r.notify_missed), notifyRefill: Boolean(r.notify_refill),
      isPrimary: Boolean(r.is_primary), updatedAt: r.updated_at, updated_at: r.updated_at
    }));

    const normSchedules = rSchedules.map(r => {
      let days = [0, 1, 2, 3, 4, 5, 6];
      try { days = JSON.parse(r.days_json || "[0,1,2,3,4,5,6]"); } catch (_) {}
      return {
        id: r.id, patientId: r.patient_id || "", name: r.name, dosage: r.dosage || "",
        compartment: Number(r.compartment), time: r.time, days, instructions: r.instructions || "",
        remainingPills: Number(r.remaining_pills ?? 30), refillThreshold: Number(r.refill_threshold ?? 7),
        pillsPerDose: Number(r.pills_per_dose ?? 1), active: Boolean(r.active),
        updatedAt: r.updated_at, updated_at: r.updated_at
      };
    });

    const normLogs = rLogs.map(r => ({
      id: r.id, patientId: r.patient_id || "", scheduleId: r.schedule_id || "",
      medicationName: r.medication_name, dosage: r.dosage || "", compartment: Number(r.compartment),
      scheduledDate: r.scheduled_date, scheduledTime: r.scheduled_time, status: r.status,
      actionTime: r.action_time, snoozeCount: Number(r.snooze_count || 0),
      source: r.source || "cloud", note: r.note || "", updatedAt: r.updated_at, updated_at: r.updated_at
    }));

    const normAlerts = rAlerts.map(r => ({
      id: r.id, type: r.type, title: r.title, message: r.message,
      compartment: r.compartment ? Number(r.compartment) : null, scheduleId: r.schedule_id || null,
      resolved: Boolean(r.resolved), createdAt: r.created_at, updatedAt: r.updated_at, updated_at: r.updated_at
    }));

    const strip = arr => arr.map(({ updated_at, ...rest }) => rest);

    return {
      users: normUsers,
      patients: strip(mergeByUpdatedAt((state.patients || []).map(x => ({ ...x, updated_at: x.updatedAt || "" })), normPatients)),
      guardians: strip(mergeByUpdatedAt((state.guardians || []).map(x => ({ ...x, updated_at: x.updatedAt || "" })), normGuardians)),
      schedules: strip(mergeByUpdatedAt(state.schedules.map(x => ({ ...x, updated_at: x.updatedAt || "" })), normSchedules)),
      logs: strip(mergeByUpdatedAt(state.logs.map(x => ({ ...x, updated_at: x.updatedAt || "" })), normLogs)),
      alerts: strip(mergeByUpdatedAt(state.alerts.map(x => ({ ...x, updated_at: x.updatedAt || "" })), normAlerts)),
      syncedAt: new Date().toISOString()
    };
  }

  return {
    normalizeUrl,
    isConfigured,
    testAndInit,
    deleteRemote,
    sync
  };
})();
