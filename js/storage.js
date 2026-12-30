/* ==========================================================================
   DoseCue — Offline-First Local Storage, Seed Data & Utilities
   Stores patients, parents/guardians, schedules, dose logs, alerts & settings.
   ========================================================================== */
window.DoseCueStore = (function () {
  function uid(prefix = "id") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function toDateKey(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatTime12(hhmm) {
    if (!hhmm || !hhmm.includes(":")) return hhmm || "--:--";
    const [hStr, mStr] = hhmm.split(":");
    let h = Number(hStr);
    const ampm = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return `${String(h).padStart(2, "0")}:${mStr} ${ampm}`;
  }

  function formatTimeFromISO(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function formatShortDate(dateKey) {
    const [y, m, d] = String(dateKey || "").split("-").map(Number);
    if (!y || !m || !d) return dateKey || "";
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  }

  function buildEmptyState(overrides = {}) {
    return {
      version: DoseCueConfig.APP_VERSION,
      patients: [],
      guardians: [],
      schedules: [],
      logs: [],
      alerts: [],
      settings: {
        ...JSON.parse(JSON.stringify(DoseCueConfig.DEFAULT_SETTINGS)),
        ...(overrides.settings || {}),
        turso: {
          ...DoseCueConfig.DEFAULT_SETTINGS.turso,
          ...((overrides.settings && overrides.settings.turso) || {})
        }
      },
      preventedDoubleDoses: 0,
      wrongLidAttempts: 0
    };
  }

  function buildSeedState() {
    const nowIso = new Date().toISOString();

    const patients = [
      {
        id: "pat_primary",
        name: "Primary Member",
        age: 68,
        relation: "Parent",
        phone: "",
        notes: "Daily BP and blood sugar schedule. Prefers warm water.",
        updatedAt: nowIso
      }
    ];

    const guardians = [
      {
        id: "grd_primary",
        name: "Primary Guardian",
        relation: "Family Caregiver",
        phone: "",
        email: "demo@dosecue.app",
        notifyMissed: true,
        notifyRefill: true,
        isPrimary: true,
        updatedAt: nowIso
      },
      {
        id: "grd_secondary",
        name: "Secondary Guardian",
        relation: "Relative / Backup",
        phone: "",
        email: "",
        notifyMissed: true,
        notifyRefill: false,
        isPrimary: false,
        updatedAt: nowIso
      }
    ];

    const schedules = [
      {
        id: "sched_morning_bp",
        patientId: "pat_primary",
        name: "Amlodipine",
        dosage: "5 mg · 1 tablet",
        compartment: 1,
        time: "08:00",
        days: [0, 1, 2, 3, 4, 5, 6],
        instructions: "After breakfast with water",
        remainingPills: 22,
        refillThreshold: 7,
        pillsPerDose: 1,
        active: true,
        updatedAt: nowIso
      },
      {
        id: "sched_morning_sugar",
        patientId: "pat_primary",
        name: "Metformin",
        dosage: "500 mg · 1 tablet",
        compartment: 2,
        time: "08:30",
        days: [0, 1, 2, 3, 4, 5, 6],
        instructions: "With morning meal",
        remainingPills: 6,
        refillThreshold: 7,
        pillsPerDose: 1,
        active: true,
        updatedAt: nowIso
      },
      {
        id: "sched_afternoon_vitd",
        patientId: "pat_primary",
        name: "Vitamin D3",
        dosage: "1000 IU · 1 capsule",
        compartment: 3,
        time: "13:30",
        days: [0, 1, 2, 3, 4, 5, 6],
        instructions: "After lunch",
        remainingPills: 28,
        refillThreshold: 7,
        pillsPerDose: 1,
        active: true,
        updatedAt: nowIso
      },
      {
        id: "sched_evening_statin",
        patientId: "pat_primary",
        name: "Atorvastatin",
        dosage: "10 mg · 1 tablet",
        compartment: 4,
        time: "20:00",
        days: [0, 1, 2, 3, 4, 5, 6],
        instructions: "After dinner with water",
        remainingPills: 18,
        refillThreshold: 7,
        pillsPerDose: 1,
        active: true,
        updatedAt: nowIso
      },
      {
        id: "sched_night_cal",
        patientId: "pat_primary",
        name: "Calcium + Zinc",
        dosage: "500 mg · 1 tablet",
        compartment: 5,
        time: "21:30",
        days: [0, 1, 2, 3, 4, 5, 6],
        instructions: "Before bedtime",
        remainingPills: 24,
        refillThreshold: 7,
        pillsPerDose: 1,
        active: true,
        updatedAt: nowIso
      }
    ];

    const logs = [];
    const today = new Date();
    const todayKey = toDateKey(today);

    for (let offset = 9; offset >= 1; offset--) {
      const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
      const dKey = toDateKey(dt);
      schedules.forEach((s, idx) => {
        let status = "taken";
        let snoozeCount = 0;
        let note = "";
        if (offset === 4 && s.id === "sched_night_cal") {
          status = "missed";
          note = "No confirmation within 15 min";
        } else if (offset === 2 && s.id === "sched_evening_statin") {
          status = "taken";
          snoozeCount = 1;
          note = "Confirmed after 1 snooze";
        }
        const [hh, mm] = s.time.split(":").map(Number);
        const actionDt = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), hh, mm + (offset === 2 && idx === 3 ? 12 : (idx + 2)));
        logs.push({
          id: `${dKey}_${s.id}`,
          patientId: s.patientId,
          scheduleId: s.id,
          medicationName: s.name,
          dosage: s.dosage,
          compartment: s.compartment,
          scheduledDate: dKey,
          scheduledTime: s.time,
          status,
          actionTime: status === "taken" ? actionDt.toISOString() : null,
          snoozeCount,
          source: "pillbox",
          note,
          updatedAt: actionDt.toISOString()
        });
      });
    }

    const nowMins = today.getHours() * 60 + today.getMinutes();
    if (nowMins > 8 * 60 + 25) {
      const t1 = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 8, 3);
      logs.push({
        id: `${todayKey}_sched_morning_bp`,
        patientId: "pat_primary",
        scheduleId: "sched_morning_bp",
        medicationName: "Amlodipine",
        dosage: "5 mg · 1 tablet",
        compartment: 1,
        scheduledDate: todayKey,
        scheduledTime: "08:00",
        status: "taken",
        actionTime: t1.toISOString(),
        snoozeCount: 0,
        source: "pillbox",
        note: "",
        updatedAt: t1.toISOString()
      });
    }

    const alerts = [
      {
        id: "alert_refill_metformin",
        type: "refill",
        title: "Refill reminder: Metformin",
        message: "Only 6 pills remaining (below 7-day threshold). Schedule a refill soon.",
        compartment: 2,
        scheduleId: "sched_morning_sugar",
        resolved: false,
        createdAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        updatedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString()
      }
    ];

    return {
      version: DoseCueConfig.APP_VERSION,
      patients,
      guardians,
      schedules,
      logs,
      alerts,
      settings: JSON.parse(JSON.stringify(DoseCueConfig.DEFAULT_SETTINGS)),
      preventedDoubleDoses: 0,
      wrongLidAttempts: 0
    };
  }

  function normalizeState(parsed) {
    const base = buildEmptyState();
    return {
      version: DoseCueConfig.APP_VERSION,
      patients: Array.isArray(parsed.patients) ? parsed.patients : base.patients,
      guardians: Array.isArray(parsed.guardians) ? parsed.guardians : base.guardians,
      schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      settings: {
        ...base.settings,
        ...(parsed.settings || {}),
        turso: {
          ...base.settings.turso,
          ...((parsed.settings && parsed.settings.turso) || {})
        }
      },
      preventedDoubleDoses: Number(parsed.preventedDoubleDoses || 0),
      wrongLidAttempts: Number(parsed.wrongLidAttempts || 0)
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(DoseCueConfig.STORAGE_KEY) || localStorage.getItem(DoseCueConfig.LEGACY_STORAGE_KEY);
      if (!raw) {
        const seeded = buildSeedState();
        save(seeded, false);
        return seeded;
      }
      return normalizeState(JSON.parse(raw));
    } catch (_) {
      return buildSeedState();
    }
  }

  function save(state, markDirty = true) {
    try {
      localStorage.setItem(DoseCueConfig.STORAGE_KEY, JSON.stringify(state));
      if (markDirty) {
        localStorage.setItem(DoseCueConfig.SYNC_QUEUE_KEY, "1");
      }
    } catch (_) {}
  }

  function isDirty() {
    return localStorage.getItem(DoseCueConfig.SYNC_QUEUE_KEY) === "1";
  }

  function clearDirty() {
    localStorage.removeItem(DoseCueConfig.SYNC_QUEUE_KEY);
  }

  function resetAll() {
    const empty = buildEmptyState();
    save(empty, false);
    return empty;
  }

  function exportJson(state) {
    const payload = {
      ...state,
      exportedAt: new Date().toISOString()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    downloadBlob(blob, `dosecue-backup-${toDateKey()}.json`);
  }

  function exportCsv(logs, patients = []) {
    const patMap = new Map(patients.map(p => [p.id, p.name]));
    const headers = ["Date", "Scheduled Time", "Patient", "Medication", "Dosage", "Compartment", "Status", "Confirmed At", "Snoozes", "Source", "Note"];
    const escapeCsv = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = logs.map(l => [
      l.scheduledDate,
      formatTime12(l.scheduledTime),
      patMap.get(l.patientId) || "",
      l.medicationName,
      l.dosage || "",
      `C${l.compartment}`,
      l.status,
      l.actionTime ? formatTimeFromISO(l.actionTime) : "",
      l.snoozeCount || 0,
      l.source || "app",
      l.note || ""
    ].map(escapeCsv).join(","));
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    downloadBlob(blob, `dosecue-adherence-report-${toDateKey()}.csv`);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
  }

  function getPatientName(state, patientId) {
    if (!patientId) return state.settings.patientName || "Unassigned";
    const p = (state.patients || []).find(x => x.id === patientId);
    return p ? p.name : (state.settings.patientName || "Unassigned");
  }

  function getDaysRemaining(schedule) {
    const perDay = Math.max(1, Number(schedule.pillsPerDose || 1));
    const rem = Math.max(0, Number(schedule.remainingPills ?? 0));
    const daysPerWeek = Math.max(1, (schedule.days || []).length);
    const dailyRate = (perDay * daysPerWeek) / 7;
    return Math.floor(rem / dailyRate);
  }

  function getCompartment(id) {
    return DoseCueConfig.COMPARTMENTS.find(c => c.id === Number(id)) || DoseCueConfig.COMPARTMENTS[0];
  }

  function computeTodayDoses(state, dateObj = new Date()) {
    const dateKey = toDateKey(dateObj);
    const dow = dateObj.getDay();
    const nowMins = dateObj.getHours() * 60 + dateObj.getMinutes();

    return state.schedules
      .filter(s => s.active && Array.isArray(s.days) && s.days.includes(dow))
      .sort((a, b) => a.time.localeCompare(b.time))
      .map(s => {
        const logId = `${dateKey}_${s.id}`;
        const log = state.logs.find(l => l.id === logId);
        const [hh, mm] = s.time.split(":").map(Number);
        const schedMins = hh * 60 + mm;

        let status = "upcoming";
        if (log) {
          status = log.status;
        } else if (nowMins >= schedMins && nowMins < schedMins + Number(state.settings.missedAfterMinutes || 15)) {
          status = "due";
        } else if (nowMins >= schedMins + Number(state.settings.missedAfterMinutes || 15)) {
          status = "missed";
        }

        return {
          schedule: s,
          log,
          logId,
          dateKey,
          status,
          schedMins
        };
      });
  }

  function computeMetrics(state, daysBack = 7) {
    const today = new Date();
    const cutoff = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (daysBack - 1));
    const cutoffKey = toDateKey(cutoff);

    const rangeLogs = state.logs
      .filter(l => l.scheduledDate >= cutoffKey && l.scheduledDate <= toDateKey(today))
      .sort((a, b) => `${b.scheduledDate} ${b.scheduledTime}`.localeCompare(`${a.scheduledDate} ${a.scheduledTime}`));

    const taken = rangeLogs.filter(l => l.status === "taken").length;
    const missed = rangeLogs.filter(l => l.status === "missed").length;
    const snoozed = rangeLogs.filter(l => (l.snoozeCount || 0) > 0).length;
    const totalCompletedOrMissed = taken + missed;
    const adherencePct = totalCompletedOrMissed > 0 ? Math.round((taken / totalCompletedOrMissed) * 100) : 100;

    const daily = [];
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const key = toDateKey(dt);
      const dayLogs = state.logs.filter(l => l.scheduledDate === key && (l.status === "taken" || l.status === "missed"));
      const dtaken = dayLogs.filter(l => l.status === "taken").length;
      const pct = dayLogs.length > 0 ? Math.round((dtaken / dayLogs.length) * 100) : null;
      daily.push({
        dateKey: key,
        label: DoseCueConfig.DAYS[dt.getDay()],
        taken: dtaken,
        total: dayLogs.length,
        pct
      });
    }

    let streak = 0;
    for (let i = 1; i <= 30; i++) {
      const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const key = toDateKey(dt);
      const dayLogs = state.logs.filter(l => l.scheduledDate === key && (l.status === "taken" || l.status === "missed"));
      if (dayLogs.length === 0) break;
      if (dayLogs.every(l => l.status === "taken")) streak++;
      else break;
    }

    const morningMiss = rangeLogs.filter(l => l.status === "missed" && Number((l.scheduledTime || "0").split(":")[0]) < 12).length;
    const afternoonMiss = rangeLogs.filter(l => l.status === "missed" && Number((l.scheduledTime || "0").split(":")[0]) >= 12 && Number((l.scheduledTime || "0").split(":")[0]) < 18).length;
    const eveningMiss = rangeLogs.filter(l => l.status === "missed" && Number((l.scheduledTime || "0").split(":")[0]) >= 18).length;

    let insight = "Consistent routine — adherence is strong across all time windows.";
    if (eveningMiss > morningMiss && eveningMiss > afternoonMiss && eveningMiss > 0) {
      insight = `Evening doses account for ${eveningMiss} missed event${eveningMiss > 1 ? "s" : ""} in this period. Consider shifting bedtime reminders slightly earlier.`;
    } else if (morningMiss > eveningMiss && morningMiss > 0) {
      insight = `Morning doses show ${morningMiss} missed event${morningMiss > 1 ? "s" : ""}. Pairing the reminder with breakfast may improve consistency.`;
    } else if (afternoonMiss > 0) {
      insight = `Afternoon doses account for ${afternoonMiss} missed event${afternoonMiss > 1 ? "s" : ""}. Enabling mobile notifications can help away from home.`;
    }

    return {
      rangeLogs,
      taken,
      missed,
      snoozed,
      total: rangeLogs.length,
      adherencePct,
      daily,
      streak,
      insight
    };
  }

  return {
    uid,
    toDateKey,
    formatTime12,
    formatTimeFromISO,
    formatShortDate,
    load,
    save,
    isDirty,
    clearDirty,
    buildEmptyState,
    buildSeedState,
    normalizeState,
    resetAll,
    exportJson,
    exportCsv,
    getPatientName,
    getDaysRemaining,
    getCompartment,
    computeTodayDoses,
    computeMetrics
  };
})();
