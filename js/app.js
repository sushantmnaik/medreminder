/* ==========================================================================
   DoseCue — Main Application Controller
   Auth gate, full CRUD for all entities, scheduler loop, Turso sync & PWA
   ========================================================================== */
(function () {
  let state = DoseCueStore.load();
  let currentUser = null;
  let currentView = "today";
  let reportRange = 7;
  let reportFilter = "all";

  // Live pillbox & reminder state
  let activeReminder = null;
  let wrongCompartmentId = null;
  let openedCompartmentId = null;
  let pillboxFeedback = null;
  let snoozeTimers = new Map();
  let triggeredTodayKeys = new Set();
  let deferredInstallPrompt = null;
  let isSyncing = false;
  let lastClockMinute = -1;
  let pendingConfirmAction = null;

  const $ = (id) => document.getElementById(id);

  function toast(message, kind = "") {
    const container = $("toast-container");
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  function showConfirm(title, message, onConfirm, buttonLabel = "Remove") {
    $("confirm-title").textContent = title;
    $("confirm-message").textContent = message;
    $("btn-confirm-ok").textContent = buttonLabel;
    pendingConfirmAction = onConfirm;
    $("confirm-modal").classList.remove("hidden");
  }

  function closeModal(id) {
    const el = $(id);
    if (el) el.classList.add("hidden");
    if (id === "confirm-modal") pendingConfirmAction = null;
  }

  function applyAccessibility() {
    const html = document.documentElement;
    html.setAttribute("data-contrast", state.settings.highContrast ? "high" : "normal");
    html.setAttribute("data-font-size", state.settings.fontSize || "normal");
    const vOn = $("icon-voice-on");
    const vOff = $("icon-voice-off");
    if (vOn && vOff) {
      vOn.classList.toggle("hidden", !state.settings.voiceEnabled);
      vOff.classList.toggle("hidden", Boolean(state.settings.voiceEnabled));
    }
  }

  function updateUserHeader() {
    if (!currentUser) return;
    $("sidebar-user-name").textContent = currentUser.name;
    $("sidebar-user-role").textContent = (DoseCueConfig.ROLES[currentUser.role] && DoseCueConfig.ROLES[currentUser.role].label) || currentUser.role;
    $("sidebar-user-avatar").textContent = (currentUser.name || "U").trim().charAt(0).toUpperCase();
  }

  function showAuthScreen(defaultTab = "signin") {
    $("auth-screen").classList.remove("hidden");
    $("app-shell").classList.add("hidden");
    $("bottom-nav").classList.add("hidden");
    $("auth-error").classList.add("hidden");
    switchAuthTab(defaultTab);
  }

  function enterApp(user) {
    currentUser = user;
    $("auth-screen").classList.add("hidden");
    $("app-shell").classList.remove("hidden");
    $("bottom-nav").classList.remove("hidden");
    updateUserHeader();

    const hashView = (location.hash || "").replace("#", "");
    const landing = ["today", "schedule", "family", "reports", "settings"].includes(hashView)
      ? hashView
      : (user.role === "elder" ? "today" : "today");
    setView(landing);

    if (DoseCueTurso.isConfigured(state.settings.turso) && navigator.onLine) {
      runTursoSync(true);
    }
  }

  function switchAuthTab(tab) {
    const isSignIn = tab === "signin";
    $("tab-signin").classList.toggle("active", isSignIn);
    $("tab-signin").setAttribute("aria-selected", String(isSignIn));
    $("tab-signup").classList.toggle("active", !isSignIn);
    $("tab-signup").setAttribute("aria-selected", String(!isSignIn));
    $("signin-form").classList.toggle("hidden", !isSignIn);
    $("signup-form").classList.toggle("hidden", isSignIn);
    $("auth-error").classList.add("hidden");
  }

  function showAuthError(msg) {
    const el = $("auth-error");
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function updateNetworkAndSyncUI() {
    const online = navigator.onLine;
    const nDot = $("network-dot"), nText = $("network-text");
    if (nDot) {
      nDot.classList.toggle("online", online);
      nDot.classList.toggle("offline", !online);
    }
    if (nText) nText.textContent = online ? "Online" : "Offline";

    const sDot = $("sidebar-sync-dot"), sText = $("sidebar-sync-text");
    const configured = DoseCueTurso.isConfigured(state.settings.turso);
    if (sDot && sText) {
      sDot.className = "status-dot";
      if (isSyncing) { sDot.classList.add("syncing"); sText.textContent = "Syncing..."; }
      else if (!configured) { sText.textContent = "Offline Ready"; }
      else if (!online) { sDot.classList.add("offline"); sText.textContent = "Queued Offline"; }
      else if (DoseCueStore.isDirty()) { sDot.classList.add("syncing"); sText.textContent = "Changes Queued"; }
      else { sDot.classList.add("online"); sText.textContent = "Turso Synced"; }
    }
    const syncBtn = $("btn-sync-header");
    if (syncBtn) syncBtn.classList.toggle("spin", isSyncing);
  }

  function updateNavBadges() {
    const todayDoses = DoseCueStore.computeTodayDoses(state);
    const dueCount = todayDoses.filter(d => d.status === "due" || d.status === "snoozed").length;
    const openAlerts = state.alerts.filter(a => !a.resolved).length;

    const bToday = $("badge-today"), bDotToday = $("bdot-today");
    if (bToday) { bToday.textContent = dueCount; bToday.classList.toggle("hidden", dueCount === 0); }
    if (bDotToday) bDotToday.classList.toggle("hidden", dueCount === 0);

    const bAlerts = $("badge-alerts"), bDotAlerts = $("bdot-alerts");
    if (bAlerts) { bAlerts.textContent = openAlerts; bAlerts.classList.toggle("hidden", openAlerts === 0); }
    if (bDotAlerts) bDotAlerts.classList.toggle("hidden", openAlerts === 0);
  }

  function persist(autoSync = true) {
    DoseCueStore.save(state, true);
    updateNetworkAndSyncUI();
    updateNavBadges();
    if (autoSync && state.settings.turso && state.settings.turso.autoSync && DoseCueTurso.isConfigured(state.settings.turso) && navigator.onLine) {
      runTursoSync(true);
    }
  }

  async function runTursoSync(silent = false) {
    if (isSyncing) return;
    if (!DoseCueTurso.isConfigured(state.settings.turso)) {
      if (!silent) toast("Connect a free Turso database in Settings first.", "warning");
      return;
    }
    if (!navigator.onLine) {
      if (!silent) toast("Offline — changes saved and queued for sync.", "warning");
      return;
    }
    isSyncing = true;
    updateNetworkAndSyncUI();
    try {
      const merged = await DoseCueTurso.sync(state.settings.turso, state, DoseCueAuth.loadUsers());
      state.patients = merged.patients;
      state.guardians = merged.guardians;
      state.schedules = merged.schedules;
      state.logs = merged.logs;
      state.alerts = merged.alerts;
      if (merged.users && merged.users.length) {
        DoseCueAuth.mergeRemoteUsers(merged.users);
      }
      state.settings.turso.lastSyncedAt = merged.syncedAt;
      DoseCueStore.save(state, false);
      DoseCueStore.clearDirty();
      if (!silent) toast("Synced all data with Turso cloud database.", "success");
      renderCurrentView();
    } catch (err) {
      if (!silent) toast(`Sync error: ${err.message}`, "danger");
    } finally {
      isSyncing = false;
      updateNetworkAndSyncUI();
    }
  }

  function setView(viewName) {
    if (!["today", "schedule", "family", "reports", "settings"].includes(viewName)) viewName = "today";
    currentView = viewName;
    if (location.hash !== `#${viewName}`) history.replaceState(null, "", `#${viewName}`);

    document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
    const target = $(`view-${viewName}`);
    if (target) target.classList.add("active");

    document.querySelectorAll("[data-view]").forEach(btn => {
      if (btn.classList.contains("nav-item") || btn.classList.contains("bnav-item")) {
        const active = btn.dataset.view === viewName;
        btn.classList.toggle("active", active);
        if (active) btn.setAttribute("aria-current", "page");
        else btn.removeAttribute("aria-current");
      }
    });

    const titles = {
      today: ["Today", "Smart pillbox guidance & today's confirmations"],
      schedule: ["Schedule", "Add, edit, or remove medications & compartments"],
      family: ["Family", "Patients, parents/guardians, alerts & adherence"],
      reports: ["Reports", "Edit dose logs, export CSV & print clinical PDF"],
      settings: ["Settings", "Accounts, install app, voice prompts & Turso sync"]
    };
    $("page-title").textContent = titles[viewName][0];
    $("page-subtitle").textContent = titles[viewName][1];
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function renderCurrentView() {
    if (!currentUser) return;
    applyAccessibility();
    updateUserHeader();
    updateNavBadges();
    updateNetworkAndSyncUI();
    const todayDoses = DoseCueStore.computeTodayDoses(state);
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

    if (currentView === "today") {
      $("view-today").innerHTML = DoseCueUI.renderToday({
        state, todayDoses, activeReminder, pillboxFeedback, wrongCompartmentId, openedCompartmentId
      });
    } else if (currentView === "schedule") {
      $("view-schedule").innerHTML = DoseCueUI.renderSchedule(state);
    } else if (currentView === "family") {
      $("view-family").innerHTML = DoseCueUI.renderFamily(state);
    } else if (currentView === "reports") {
      $("view-reports").innerHTML = DoseCueUI.renderReports(state, reportRange, reportFilter);
      $("print-meta").textContent = `Patient: ${state.settings.patientName || "Household Member"} · Period: Last ${reportRange} days`;
      $("print-date").textContent = `Generated ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
      const rSel = $("report-range"), fSel = $("report-filter");
      if (rSel) rSel.onchange = () => { reportRange = Number(rSel.value); renderCurrentView(); };
      if (fSel) fSel.onchange = () => { reportFilter = fSel.value; renderCurrentView(); };
    } else if (currentView === "settings") {
      $("view-settings").innerHTML = DoseCueUI.renderSettings(
        state, Boolean(deferredInstallPrompt), isStandalone, currentUser, DoseCueAuth.loadUsers()
      );
      bindSettingsInputs();
    }
  }

  function bindSettingsInputs() {
    const imp = $("import-json-input");
    if (imp) {
      imp.onchange = (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result));
            state = DoseCueStore.normalizeState(parsed);
            persist(true);
            renderCurrentView();
            toast("Backup restored successfully.", "success");
          } catch (err) {
            toast(`Import failed: ${err.message}`, "danger");
          }
        };
        reader.readAsText(file);
      };
    }

    const bindToggle = (id, key) => {
      const el = $(id);
      if (el) el.onchange = () => { state.settings[key] = el.checked; persist(false); applyAccessibility(); };
    };
    bindToggle("set-voice-enabled", "voiceEnabled");
    bindToggle("set-sound-enabled", "soundEnabled");
    bindToggle("set-high-contrast", "highContrast");
    bindToggle("set-vibration", "vibrationEnabled");

    const langEl = $("set-language");
    if (langEl) langEl.onchange = () => { state.settings.language = langEl.value; persist(false); };
    const fontEl = $("set-font-size");
    if (fontEl) fontEl.onchange = () => { state.settings.fontSize = fontEl.value; persist(false); applyAccessibility(); };
    const volEl = $("set-volume");
    if (volEl) volEl.oninput = () => { state.settings.volume = Number(volEl.value); DoseCueStore.save(state, false); };
  }

  /* --------------------------------------------------------------------------
     Reminder Modal, Voice, Chimes & Notifications
     -------------------------------------------------------------------------- */
  function speakReminder(schedule) {
    const comp = DoseCueStore.getCompartment(schedule.compartment);
    const tpl = DoseCueConfig.VOICE_TEMPLATES[state.settings.language] || DoseCueConfig.VOICE_TEMPLATES.en;
    DoseCueAudio.speak(tpl.reminder(schedule.name, schedule.dosage || "", comp.id, comp.colorName), state.settings);
  }

  function showNotification(title, body) {
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
          navigator.serviceWorker.ready.then(reg => {
            reg.showNotification(title, { body, icon: "./icons/icon-192.png", badge: "./icons/icon-192.png", tag: "dosecue-reminder" });
          }).catch(() => {});
        } else {
          new Notification(title, { body, icon: "./icons/icon-192.png" });
        }
      } catch (_) {}
    }
  }

  function triggerReminder(schedule, opts = {}) {
    const dateKey = opts.dateKey || DoseCueStore.toDateKey();
    const logId = `${dateKey}_${schedule.id}`;
    const existingLog = state.logs.find(l => l.id === logId);
    const snoozeCount = opts.snoozeCount ?? (existingLog ? existingLog.snoozeCount || 0 : 0);
    const missMs = Math.max(1, Number(state.settings.missedAfterMinutes || 15)) * 60 * 1000;
    const now = Date.now();
    activeReminder = { schedule, dateKey, logId, triggeredAt: now, deadlineAt: now + missMs, snoozeCount };
    wrongCompartmentId = null;
    openedCompartmentId = null;
    pillboxFeedback = { kind: "", text: `Compartment C${schedule.compartment} is glowing & unlocked. Open it, take your medicine, then tap Taken.` };
    DoseCueAudio.playReminderChime(state.settings);
    speakReminder(schedule);
    showNotification(`Time for ${schedule.name} (C${schedule.compartment})`, `${schedule.dosage || "Scheduled dose"} · Open glowing lid and tap Taken.`);
    openReminderModal();
    renderCurrentView();
  }

  function openReminderModal() {
    if (!activeReminder) return;
    const s = activeReminder.schedule;
    const comp = DoseCueStore.getCompartment(s.compartment);
    $("rem-led-strip").style.background = comp.color;
    $("rem-comp-chip").style.background = comp.color;
    $("rem-comp-chip").textContent = `${comp.code} · ${comp.colorName}`;
    $("rem-time").textContent = DoseCueStore.formatTime12(s.time);
    $("rem-title").textContent = s.name;
    $("rem-dosage").textContent = `${s.dosage || "Scheduled dose"}${s.instructions ? ` · ${s.instructions}` : ""}`;
    $("rem-snooze-label").textContent = `Snooze ${state.settings.snoozeMinutes}m`;
    const maxS = Number(state.settings.maxSnoozes || 2);
    const left = Math.max(0, maxS - activeReminder.snoozeCount);
    $("btn-rem-snooze").disabled = left <= 0;
    $("rem-snooze-meta").textContent = left > 0 ? `Snoozes remaining: ${left} of ${maxS}` : `Maximum snoozes reached — confirm Taken or alert will send.`;
    updateReminderCountdown();
    $("reminder-modal").classList.remove("hidden");
  }

  function updateReminderCountdown() {
    if (!activeReminder) return;
    const totalMs = Math.max(1000, activeReminder.deadlineAt - activeReminder.triggeredAt);
    const remainMs = Math.max(0, activeReminder.deadlineAt - Date.now());
    const sec = Math.ceil(remainMs / 1000);
    $("rem-countdown").textContent = `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
    const pct = Math.max(0, Math.min(100, (remainMs / totalMs) * 100));
    const pf = $("rem-progress-fill");
    pf.style.width = `${pct}%`;
    pf.className = `progress-fill ${pct < 25 ? "danger" : pct < 55 ? "warning" : ""}`;
    if (remainMs <= 0) escalateMissedDose(activeReminder.schedule, activeReminder.dateKey, "No confirmation within timeout");
  }

  function checkRefillAlert(schedule) {
    const daysLeft = DoseCueStore.getDaysRemaining(schedule);
    if (daysLeft <= Number(schedule.refillThreshold || 7)) {
      const existing = state.alerts.find(a => a.type === "refill" && a.scheduleId === schedule.id && !a.resolved);
      if (!existing) {
        const nowIso = new Date().toISOString();
        state.alerts.unshift({
          id: DoseCueStore.uid("alert"),
          type: "refill",
          title: `Refill reminder: ${schedule.name}`,
          message: `Only ${schedule.remainingPills} pills remaining (~${daysLeft} days left).`,
          compartment: schedule.compartment,
          scheduleId: schedule.id,
          resolved: false,
          createdAt: nowIso,
          updatedAt: nowIso
        });
      }
    }
  }

  function confirmDoseTaken(scheduleId, dateKey = DoseCueStore.toDateKey(), source = "app") {
    const schedule = state.schedules.find(s => s.id === scheduleId);
    if (!schedule) return;
    const logId = `${dateKey}_${schedule.id}`;
    const existing = state.logs.find(l => l.id === logId);

    if (existing && existing.status === "taken") {
      state.preventedDoubleDoses = Number(state.preventedDoubleDoses || 0) + 1;
      DoseCueAudio.playWrongWarning(state.settings);
      persist(false);
      toast(`Double-dose prevented: ${schedule.name} already taken at ${DoseCueStore.formatTimeFromISO(existing.actionTime)}.`, "warning");
      renderCurrentView();
      return;
    }

    const nowIso = new Date().toISOString();
    const snoozeCount = existing ? (existing.snoozeCount || 0) : (activeReminder && activeReminder.logId === logId ? activeReminder.snoozeCount : 0);
    if (existing) {
      Object.assign(existing, { status: "taken", actionTime: nowIso, snoozeCount, source, updatedAt: nowIso });
    } else {
      state.logs.unshift({
        id: logId, patientId: schedule.patientId || "", scheduleId: schedule.id,
        medicationName: schedule.name, dosage: schedule.dosage || "", compartment: schedule.compartment,
        scheduledDate: dateKey, scheduledTime: schedule.time, status: "taken",
        actionTime: nowIso, snoozeCount, source,
        note: snoozeCount > 0 ? `Confirmed after ${snoozeCount} snooze${snoozeCount > 1 ? "s" : ""}` : "",
        updatedAt: nowIso
      });
    }

    schedule.remainingPills = Math.max(0, Number(schedule.remainingPills ?? 0) - Number(schedule.pillsPerDose ?? 1));
    schedule.updatedAt = nowIso;
    checkRefillAlert(schedule);

    snoozeTimers.delete(logId);
    if (activeReminder && activeReminder.logId === logId) {
      activeReminder = null;
      openedCompartmentId = null;
      closeModal("reminder-modal");
    }
    pillboxFeedback = { kind: "ok", text: `✓ ${schedule.name} confirmed at ${DoseCueStore.formatTimeFromISO(nowIso)}.` };
    DoseCueAudio.playConfirmedChime(state.settings);
    const tpl = DoseCueConfig.VOICE_TEMPLATES[state.settings.language] || DoseCueConfig.VOICE_TEMPLATES.en;
    DoseCueAudio.speak(tpl.confirmed(schedule.name), state.settings);
    persist(true);
    toast(`${schedule.name} marked as taken.`, "success");
    renderCurrentView();
  }

  function snoozeActiveReminder() {
    if (!activeReminder) return;
    const { schedule, dateKey, logId } = activeReminder;
    const maxS = Number(state.settings.maxSnoozes || 2);
    const nextCount = activeReminder.snoozeCount + 1;
    const mins = Math.max(1, Number(state.settings.snoozeMinutes || 10));
    if (nextCount > maxS) {
      escalateMissedDose(schedule, dateKey, `Missed after ${maxS} snoozes`);
      return;
    }
    const nowIso = new Date().toISOString();
    const existing = state.logs.find(l => l.id === logId);
    if (existing) {
      Object.assign(existing, { status: "snoozed", snoozeCount: nextCount, note: `Snoozed (${nextCount}/${maxS})`, updatedAt: nowIso });
    } else {
      state.logs.unshift({
        id: logId, patientId: schedule.patientId || "", scheduleId: schedule.id,
        medicationName: schedule.name, dosage: schedule.dosage || "", compartment: schedule.compartment,
        scheduledDate: dateKey, scheduledTime: schedule.time, status: "snoozed",
        actionTime: null, snoozeCount: nextCount, source: "app",
        note: `Snoozed (${nextCount}/${maxS})`, updatedAt: nowIso
      });
    }
    snoozeTimers.set(logId, Date.now() + mins * 60 * 1000);
    activeReminder = null;
    openedCompartmentId = null;
    closeModal("reminder-modal");
    pillboxFeedback = { kind: "", text: `Reminder snoozed. Will ring again in ${mins} min (${nextCount}/${maxS}).` };
    const tpl = DoseCueConfig.VOICE_TEMPLATES[state.settings.language] || DoseCueConfig.VOICE_TEMPLATES.en;
    DoseCueAudio.speak(tpl.snoozed(mins), state.settings);
    persist(true);
    toast(`Snoozed ${schedule.name} for ${mins} minutes.`, "warning");
    renderCurrentView();
  }

  function escalateMissedDose(schedule, dateKey = DoseCueStore.toDateKey(), reason = "Unconfirmed dose") {
    const logId = `${dateKey}_${schedule.id}`;
    const nowIso = new Date().toISOString();
    const existing = state.logs.find(l => l.id === logId);
    if (existing) {
      Object.assign(existing, { status: "missed", note: reason, updatedAt: nowIso });
    } else {
      state.logs.unshift({
        id: logId, patientId: schedule.patientId || "", scheduleId: schedule.id,
        medicationName: schedule.name, dosage: schedule.dosage || "", compartment: schedule.compartment,
        scheduledDate: dateKey, scheduledTime: schedule.time, status: "missed",
        actionTime: null, snoozeCount: 0, source: "system", note: reason, updatedAt: nowIso
      });
    }
    state.alerts.unshift({
      id: DoseCueStore.uid("alert"), type: "missed",
      title: `Missed dose: ${schedule.name}`,
      message: `${schedule.name} (C${schedule.compartment}, ${DoseCueStore.formatTime12(schedule.time)}) — ${reason}.`,
      compartment: schedule.compartment, scheduleId: schedule.id, resolved: false, createdAt: nowIso, updatedAt: nowIso
    });
    snoozeTimers.delete(logId);
    if (activeReminder && activeReminder.logId === logId) {
      activeReminder = null;
      openedCompartmentId = null;
      closeModal("reminder-modal");
    }
    DoseCueAudio.playMissedAlertTone(state.settings);
    showNotification(`Missed dose alert: ${schedule.name}`, reason);
    persist(true);
    toast(`Family alert created: missed ${schedule.name}.`, "danger");
    renderCurrentView();
  }

  function handleCompartmentTap(compId) {
    const todayDoses = DoseCueStore.computeTodayDoses(state);
    const nextDue = todayDoses.find(d => d.status === "due" || d.status === "snoozed");
    const targetSched = activeReminder ? activeReminder.schedule : (nextDue ? nextDue.schedule : null);

    if (!targetSched || Number(targetSched.compartment) !== Number(compId)) {
      wrongCompartmentId = compId;
      state.wrongLidAttempts = Number(state.wrongLidAttempts || 0) + 1;
      DoseCueAudio.playWrongWarning(state.settings);
      if (targetSched) {
        const tpl = DoseCueConfig.VOICE_TEMPLATES[state.settings.language] || DoseCueConfig.VOICE_TEMPLATES.en;
        DoseCueAudio.speak(tpl.wrongLid(compId, targetSched.compartment), state.settings);
        pillboxFeedback = { kind: "warn", text: `Wrong compartment! C${compId} stayed locked. Open glowing C${targetSched.compartment}.` };
      } else {
        pillboxFeedback = { kind: "warn", text: `Lid C${compId} is locked. No dose is currently due.` };
      }
      persist(false);
      renderCurrentView();
      setTimeout(() => { wrongCompartmentId = null; if (currentView === "today") renderCurrentView(); }, 1800);
      return;
    }

    openedCompartmentId = compId;
    if (!activeReminder) triggerReminder(targetSched, { dateKey: DoseCueStore.toDateKey() });
    else { openReminderModal(); renderCurrentView(); }
  }

  /* --------------------------------------------------------------------------
     CRUD Modals (Schedules, Patients, Guardians, Dose Logs, Alerts, Users)
     -------------------------------------------------------------------------- */
  function populatePatientSelect(selectId, selectedId = "") {
    const sel = $(selectId);
    if (!sel) return;
    const opts = [`<option value="">Default / Household</option>`]
      .concat((state.patients || []).map(p => `<option value="${DoseCueUI.esc(p.id)}" ${p.id === selectedId ? "selected" : ""}>${DoseCueUI.esc(p.name)}</option>`));
    sel.innerHTML = opts.join("");
  }

  let modalCompId = 1;
  let modalDays = [0, 1, 2, 3, 4, 5, 6];

  function renderModalPickers() {
    $("sched-comp-picker").innerHTML = DoseCueConfig.COMPARTMENTS.map(c => `
      <button type="button" class="comp-opt ${modalCompId === c.id ? "selected" : ""}" style="--comp-color:${c.color}" data-pick-comp="${c.id}">
        <span class="dot"></span><span>${c.code}</span>
      </button>
    `).join("");
    $("sched-day-picker").innerHTML = DoseCueConfig.DAYS.map((d, idx) => `
      <button type="button" class="day-btn ${modalDays.includes(idx) ? "selected" : ""}" data-pick-day="${idx}">${d}</button>
    `).join("");
  }

  function openScheduleModal(schedId = null) {
    const ex = schedId ? state.schedules.find(s => s.id === schedId) : null;
    $("sched-modal-title").textContent = ex ? "Edit Medication" : "Add Medication";
    $("sched-id").value = ex ? ex.id : "";
    $("sched-name").value = ex ? ex.name : "";
    $("sched-dosage").value = ex ? (ex.dosage || "") : "";
    $("sched-time").value = ex ? ex.time : "08:00";
    $("sched-instructions").value = ex ? (ex.instructions || "") : "";
    $("sched-remaining").value = ex ? (ex.remainingPills ?? 30) : 30;
    $("sched-per-dose").value = ex ? (ex.pillsPerDose ?? 1) : 1;
    $("sched-refill-days").value = ex ? (ex.refillThreshold ?? 7) : 7;
    $("sched-active").checked = ex ? Boolean(ex.active) : true;
    populatePatientSelect("sched-patient", ex ? (ex.patientId || "") : ((state.patients[0] && state.patients[0].id) || ""));
    modalCompId = ex ? Number(ex.compartment) : ((state.schedules.length % 7) + 1);
    modalDays = ex && Array.isArray(ex.days) ? [...ex.days] : [0, 1, 2, 3, 4, 5, 6];
    renderModalPickers();
    $("schedule-modal").classList.remove("hidden");
  }

  function openPatientModal(patId = null) {
    const ex = patId ? state.patients.find(p => p.id === patId) : null;
    $("patient-modal-title").textContent = ex ? "Edit Patient / Elder" : "Add Patient / Elder";
    $("pat-id").value = ex ? ex.id : "";
    $("pat-name").value = ex ? ex.name : "";
    $("pat-age").value = ex && ex.age ? ex.age : "";
    $("pat-relation").value = ex ? (ex.relation || "") : "";
    $("pat-phone").value = ex ? (ex.phone || "") : "";
    $("pat-notes").value = ex ? (ex.notes || "") : "";
    $("patient-modal").classList.remove("hidden");
  }

  function openGuardianModal(grdId = null) {
    const ex = grdId ? state.guardians.find(g => g.id === grdId) : null;
    $("guardian-modal-title").textContent = ex ? "Edit Parent / Guardian" : "Add Parent / Guardian";
    $("grd-id").value = ex ? ex.id : "";
    $("grd-name").value = ex ? ex.name : "";
    $("grd-relation").value = ex ? (ex.relation || "") : "";
    $("grd-phone").value = ex ? (ex.phone || "") : "";
    $("grd-email").value = ex ? (ex.email || "") : "";
    $("grd-notify-missed").checked = ex ? Boolean(ex.notifyMissed) : true;
    $("grd-notify-refill").checked = ex ? Boolean(ex.notifyRefill) : true;
    $("grd-primary").checked = ex ? Boolean(ex.isPrimary) : (state.guardians.length === 0);
    $("guardian-modal").classList.remove("hidden");
  }

  function openDoseLogModal(logId = null) {
    const ex = logId ? state.logs.find(l => l.id === logId) : null;
    $("doselog-modal-title").textContent = ex ? "Edit Dose Entry" : "Add Dose Entry";
    $("log-id").value = ex ? ex.id : "";

    const medSel = $("log-med-select");
    medSel.innerHTML = `<option value="">— Custom / manual entry —</option>` +
      state.schedules.map(s => `<option value="${DoseCueUI.esc(s.id)}" ${ex && ex.scheduleId === s.id ? "selected" : ""}>${DoseCueUI.esc(s.name)} (C${s.compartment} · ${DoseCueStore.formatTime12(s.time)})</option>`).join("");
    medSel.onchange = () => {
      const picked = state.schedules.find(s => s.id === medSel.value);
      if (picked) {
        $("log-med-name").value = picked.name;
        $("log-dosage").value = picked.dosage || "";
        $("log-time").value = picked.time;
        $("log-compartment").value = String(picked.compartment);
        $("log-patient").value = picked.patientId || "";
      }
    };

    populatePatientSelect("log-patient", ex ? (ex.patientId || "") : "");
    $("log-med-name").value = ex ? ex.medicationName : "";
    $("log-dosage").value = ex ? (ex.dosage || "") : "";
    $("log-date").value = ex ? ex.scheduledDate : DoseCueStore.toDateKey();
    $("log-time").value = ex ? ex.scheduledTime : "08:00";
    $("log-compartment").value = ex ? String(ex.compartment) : "1";
    $("log-status").value = ex ? ex.status : "taken";
    $("log-snoozes").value = ex ? Number(ex.snoozeCount || 0) : 0;
    $("log-note").value = ex ? (ex.note || "") : "";
    $("doselog-modal").classList.remove("hidden");
  }

  function openAlertModal(alertId = null) {
    const ex = alertId ? state.alerts.find(a => a.id === alertId) : null;
    $("alert-modal-title").textContent = ex ? "Edit Alert" : "Add Care Alert";
    $("alrt-id").value = ex ? ex.id : "";
    $("alrt-type").value = ex ? ex.type : "note";
    $("alrt-resolved").checked = ex ? Boolean(ex.resolved) : false;
    $("alrt-title").value = ex ? ex.title : "";
    $("alrt-message").value = ex ? ex.message : "";
    $("alert-modal").classList.remove("hidden");
  }

  function openUserModal(userId = null) {
    const ex = userId ? DoseCueAuth.loadUsers().find(u => u.id === userId) : null;
    $("user-modal-title").textContent = ex ? "Edit User Account" : "Add User Account";
    $("usr-id").value = ex ? ex.id : "";
    $("usr-name").value = ex ? ex.name : "";
    $("usr-email").value = ex ? ex.email : "";
    $("usr-role").value = ex ? ex.role : "guardian";
    $("usr-phone").value = ex ? (ex.phone || "") : "";
    $("usr-household").value = ex ? (ex.householdId || "default") : ((currentUser && currentUser.householdId) || "default");
    $("usr-password").value = "";
    $("usr-password").required = !ex;
    $("usr-password").placeholder = ex ? "Leave blank to keep current" : "Minimum 6 characters";
    $("user-modal").classList.remove("hidden");
  }

  /* --------------------------------------------------------------------------
     PWA Install & Scheduler Loop
     -------------------------------------------------------------------------- */
  function triggerInstall() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.then(choice => {
        if (choice.outcome === "accepted") toast("DoseCue installed!", "success");
        deferredInstallPrompt = null;
        renderCurrentView();
      });
    } else {
      $("install-modal").classList.remove("hidden");
    }
  }

  function schedulerTick() {
    if (!currentUser) return;
    if (activeReminder) updateReminderCountdown();

    const now = new Date();
    const dateKey = DoseCueStore.toDateKey(now);
    for (const [logId, dueAt] of Array.from(snoozeTimers.entries())) {
      if (now.getTime() >= dueAt) {
        snoozeTimers.delete(logId);
        const existing = state.logs.find(l => l.id === logId);
        const sched = existing ? state.schedules.find(s => s.id === existing.scheduleId) : null;
        if (sched && (!existing || existing.status !== "taken")) {
          triggerReminder(sched, { dateKey, snoozeCount: existing ? existing.snoozeCount : 1 });
        }
      }
    }

    const curMin = now.getHours() * 60 + now.getMinutes();
    if (curMin !== lastClockMinute) {
      lastClockMinute = curMin;
      const dow = now.getDay();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      state.schedules.forEach(s => {
        if (!s.active || !(s.days || []).includes(dow)) return;
        if (s.time === hhmm) {
          const trigKey = `${dateKey}_${s.id}_${hhmm}`;
          const existing = state.logs.find(l => l.id === `${dateKey}_${s.id}`);
          if (!triggeredTodayKeys.has(trigKey) && (!existing || existing.status !== "taken")) {
            triggeredTodayKeys.add(trigKey);
            if (!activeReminder) triggerReminder(s, { dateKey });
          }
        }
      });
      if (currentView === "today") renderCurrentView();
    }
  }

  /* --------------------------------------------------------------------------
     Delegated Click Handler
     -------------------------------------------------------------------------- */
  function handleClick(e) {
    const closeBtn = e.target.closest("[data-close-modal]");
    if (closeBtn) { closeModal(closeBtn.dataset.closeModal); return; }

    const pickComp = e.target.closest("[data-pick-comp]");
    if (pickComp) { modalCompId = Number(pickComp.dataset.pickComp); renderModalPickers(); return; }

    const pickDay = e.target.closest("[data-pick-day]");
    if (pickDay) {
      const d = Number(pickDay.dataset.pickDay);
      modalDays = modalDays.includes(d) ? modalDays.filter(x => x !== d) : [...modalDays, d];
      renderModalPickers();
      return;
    }

    const navBtn = e.target.closest("[data-view]");
    if (navBtn) { setView(navBtn.dataset.view); return; }

    const actBtn = e.target.closest("[data-action]");
    if (!actBtn) return;
    const action = actBtn.dataset.action;

    switch (action) {
      case "sign-out":
        DoseCueAuth.clearSession();
        currentUser = null;
        activeReminder = null;
        closeModal("reminder-modal");
        showAuthScreen("signin");
        toast("Signed out.");
        break;

      case "tap-compartment": handleCompartmentTap(Number(actBtn.dataset.comp)); break;
      case "open-add-med": openScheduleModal(); break;
      case "edit-med": openScheduleModal(actBtn.dataset.schedId); break;
      case "delete-med": {
        const s = state.schedules.find(x => x.id === actBtn.dataset.schedId);
        if (s) showConfirm("Remove Medication", `Remove "${s.name}" from the medication schedule?`, () => {
          state.schedules = state.schedules.filter(x => x.id !== s.id);
          DoseCueTurso.deleteRemote(state.settings.turso, "schedules", s.id);
          persist(true);
          toast(`Removed ${s.name}.`);
          renderCurrentView();
        });
        break;
      }
      case "toggle-med": {
        const s = state.schedules.find(x => x.id === actBtn.dataset.schedId);
        if (s) { s.active = !s.active; s.updatedAt = new Date().toISOString(); persist(true); toast(`${s.name} ${s.active ? "resumed" : "paused"}.`); renderCurrentView(); }
        break;
      }
      case "refill-med": {
        const s = state.schedules.find(x => x.id === actBtn.dataset.schedId);
        if (s) {
          s.remainingPills = Number(s.remainingPills || 0) + 30;
          s.updatedAt = new Date().toISOString();
          state.alerts.forEach(a => { if (a.type === "refill" && a.scheduleId === s.id) { a.resolved = true; a.updatedAt = s.updatedAt; } });
          persist(true); toast(`Added 30 pills to ${s.name}. Stock: ${s.remainingPills}.`, "success"); renderCurrentView();
        }
        break;
      }

      case "open-add-patient": openPatientModal(); break;
      case "edit-patient": openPatientModal(actBtn.dataset.patientId); break;
      case "delete-patient": {
        const p = state.patients.find(x => x.id === actBtn.dataset.patientId);
        if (p) showConfirm("Remove Patient", `Remove "${p.name}"? Their medications will remain unassigned.`, () => {
          state.patients = state.patients.filter(x => x.id !== p.id);
          state.schedules.forEach(s => { if (s.patientId === p.id) { s.patientId = ""; s.updatedAt = new Date().toISOString(); } });
          DoseCueTurso.deleteRemote(state.settings.turso, "patients", p.id);
          persist(true); toast(`Removed ${p.name}.`); renderCurrentView();
        });
        break;
      }

      case "open-add-guardian": openGuardianModal(); break;
      case "edit-guardian": openGuardianModal(actBtn.dataset.guardianId); break;
      case "delete-guardian": {
        const g = state.guardians.find(x => x.id === actBtn.dataset.guardianId);
        if (g) showConfirm("Remove Parent / Guardian", `Remove "${g.name}" from emergency contacts?`, () => {
          state.guardians = state.guardians.filter(x => x.id !== g.id);
          DoseCueTurso.deleteRemote(state.settings.turso, "guardians", g.id);
          persist(true); toast(`Removed ${g.name}.`); renderCurrentView();
        });
        break;
      }

      case "open-add-log": openDoseLogModal(); break;
      case "edit-log": openDoseLogModal(actBtn.dataset.logId); break;
      case "delete-log": {
        const l = state.logs.find(x => x.id === actBtn.dataset.logId);
        if (l) showConfirm("Remove Dose Log", `Remove log for "${l.medicationName}" on ${l.scheduledDate}?`, () => {
          state.logs = state.logs.filter(x => x.id !== l.id);
          DoseCueTurso.deleteRemote(state.settings.turso, "dose_logs", l.id);
          persist(true); toast("Dose log removed."); renderCurrentView();
        });
        break;
      }

      case "open-add-alert": openAlertModal(); break;
      case "edit-alert": openAlertModal(actBtn.dataset.alertId); break;
      case "delete-alert": {
        const a = state.alerts.find(x => x.id === actBtn.dataset.alertId);
        if (a) showConfirm("Remove Alert", `Remove alert "${a.title}"?`, () => {
          state.alerts = state.alerts.filter(x => x.id !== a.id);
          DoseCueTurso.deleteRemote(state.settings.turso, "alerts", a.id);
          persist(true); toast("Alert removed."); renderCurrentView();
        });
        break;
      }
      case "resolve-alert": {
        const a = state.alerts.find(x => x.id === actBtn.dataset.alertId);
        if (a) { a.resolved = true; a.updatedAt = new Date().toISOString(); persist(true); renderCurrentView(); }
        break;
      }
      case "resolve-all-alerts": {
        const nowIso = new Date().toISOString();
        state.alerts.forEach(a => { a.resolved = true; a.updatedAt = nowIso; });
        persist(true); toast("All alerts resolved.", "success"); renderCurrentView();
        break;
      }
      case "clear-resolved-alerts": {
        showConfirm("Clear Resolved Alerts", "Permanently remove all resolved alerts?", () => {
          const toDel = state.alerts.filter(a => a.resolved);
          state.alerts = state.alerts.filter(a => !a.resolved);
          toDel.forEach(a => DoseCueTurso.deleteRemote(state.settings.turso, "alerts", a.id));
          persist(true); toast("Resolved alerts cleared."); renderCurrentView();
        }, "Clear All");
        break;
      }

      case "open-add-user": openUserModal(); break;
      case "edit-user": openUserModal(actBtn.dataset.userId); break;
      case "delete-user": {
        const u = DoseCueAuth.loadUsers().find(x => x.id === actBtn.dataset.userId);
        if (u) showConfirm("Remove User Account", `Remove user "${u.name}" (${u.email})?`, () => {
          try {
            const res = DoseCueAuth.removeUser(u.id);
            DoseCueTurso.deleteRemote(state.settings.turso, "users", u.id);
            if (res.signedOut) { currentUser = null; showAuthScreen("signin"); toast("Your account was removed."); }
            else { toast(`Removed ${u.name}.`); renderCurrentView(); }
          } catch (err) {
            toast(err.message, "warning");
          }
        });
        break;
      }

      case "mark-taken":
      case "double-dose-guard":
        confirmDoseTaken(actBtn.dataset.schedId, actBtn.dataset.date || DoseCueStore.toDateKey(), "app");
        break;
      case "confirm-active":
        if (activeReminder) confirmDoseTaken(activeReminder.schedule.id, activeReminder.dateKey, "pillbox");
        break;
      case "open-rem-modal": openReminderModal(); break;
      case "trigger-demo": {
        const s = state.schedules.find(x => x.id === actBtn.dataset.schedId);
        if (s) triggerReminder(s);
        break;
      }
      case "simulate-next-alarm": {
        const td = DoseCueStore.computeTodayDoses(state);
        const pick = td.find(d => d.status !== "taken") || td[0] || { schedule: state.schedules[0] };
        if (!pick || !pick.schedule) toast("Add a medication first to test the alarm.", "warning");
        else triggerReminder(pick.schedule);
        break;
      }
      case "simulate-missed-alert": {
        if (!state.schedules[0]) toast("Add a medication first.", "warning");
        else escalateMissedDose(state.schedules[0], DoseCueStore.toDateKey(), "Simulated escalation test");
        break;
      }
      case "test-voice": {
        DoseCueAudio.playReminderChime(state.settings);
        const tpl = DoseCueConfig.VOICE_TEMPLATES[state.settings.language] || DoseCueConfig.VOICE_TEMPLATES.en;
        DoseCueAudio.speak(tpl.test(), state.settings);
        toast("Playing chime & voice test.");
        break;
      }
      case "export-csv": {
        const metrics = DoseCueStore.computeMetrics(state, Number(reportRange || 7));
        DoseCueStore.exportCsv(metrics.rangeLogs, state.patients);
        toast("CSV report exported.", "success");
        break;
      }
      case "print-report": window.print(); break;
      case "export-json": DoseCueStore.exportJson(state); toast("JSON backup downloaded.", "success"); break;
      case "load-sample-data":
        showConfirm("Load Sample Data", "Replace current household data with sample patients, guardians, medicines, and 10 days of logs?", () => {
          const keepSettings = state.settings;
          state = DoseCueStore.buildSeedState();
          state.settings = keepSettings;
          persist(true); toast("Sample data loaded.", "success"); renderCurrentView();
        }, "Load Data");
        break;
      case "reset-all-data":
        showConfirm("Remove All Household Data", "Delete all patients, guardians, medications, dose logs, and alerts?", () => {
          const keepSettings = state.settings;
          state = DoseCueStore.resetAll();
          state.settings = keepSettings;
          DoseCueStore.save(state, false);
          activeReminder = null;
          snoozeTimers.clear();
          toast("All household data removed."); renderCurrentView();
        }, "Delete All");
        break;
      case "install-app": triggerInstall(); break;
      case "enable-notifications":
        if ("Notification" in window) {
          Notification.requestPermission().then(perm => {
            state.settings.notificationsEnabled = perm === "granted";
            persist(false);
            toast(perm === "granted" ? "Notifications enabled!" : "Notifications blocked by browser.", perm === "granted" ? "success" : "warning");
            renderCurrentView();
          });
        }
        break;
      case "save-general-settings":
        state.settings.patientName = $("set-patient").value.trim() || "Household Member";
        state.settings.caregiverName = $("set-caregiver").value.trim() || "Primary Caregiver";
        state.settings.caregiverPhone = $("set-phone").value.trim();
        state.settings.snoozeMinutes = Math.max(1, Math.min(30, Number($("set-snooze").value || 10)));
        state.settings.maxSnoozes = Math.max(1, Math.min(5, Number($("set-max-snoozes").value || 2)));
        state.settings.missedAfterMinutes = Math.max(1, Math.min(60, Number($("set-missed").value || 15)));
        persist(false); toast("Reminder rules saved.", "success");
        break;
      case "turso-save-init": {
        const url = $("turso-url").value.trim();
        const token = $("turso-token").value.trim();
        const householdId = $("turso-household").value.trim() || "default";
        const autoSync = $("turso-autosync").checked;
        if (!url || !token) { toast("Enter both Turso URL and Auth Token.", "warning"); return; }
        state.settings.turso = { ...state.settings.turso, url, token, householdId, autoSync };
        DoseCueStore.save(state, true);
        actBtn.disabled = true; actBtn.textContent = "Testing...";
        DoseCueTurso.testAndInit(state.settings.turso)
          .then(() => { toast("Connected to Turso & tables initialized!", "success"); return runTursoSync(false); })
          .catch(err => { toast(`Turso error: ${err.message}`, "danger"); renderCurrentView(); })
          .finally(() => { actBtn.disabled = false; actBtn.textContent = "Save & Test Connection"; });
        break;
      }
      case "turso-sync-now": runTursoSync(false); break;
      case "turso-disconnect":
        showConfirm("Disconnect Turso Sync", "Disconnect cloud sync? Your local data stays safe on this device.", () => {
          state.settings.turso = { url: "", token: "", householdId: "default", autoSync: true, lastSyncedAt: null };
          DoseCueStore.save(state, false); toast("Disconnected from Turso."); renderCurrentView();
        }, "Disconnect");
        break;
      case "turso-copy-sql":
        if (navigator.clipboard) {
          navigator.clipboard.writeText(DoseCueConfig.SCHEMA_SQL)
            .then(() => toast("SQL schema copied to clipboard.", "success"))
            .catch(() => toast("See schema.sql in the app folder.", "warning"));
        }
        break;
    }
  }

  /* --------------------------------------------------------------------------
     Initialization
     -------------------------------------------------------------------------- */
  function init() {
    DoseCueAuth.ensureDemoUser().catch(() => {});
    document.addEventListener("click", handleClick);

    // Auth screen listeners
    $("tab-signin").onclick = () => switchAuthTab("signin");
    $("tab-signup").onclick = () => switchAuthTab("signup");
    $("signin-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const user = await DoseCueAuth.signIn($("signin-email").value, $("signin-password").value, $("signin-remember").checked);
        enterApp(user);
        toast(`Welcome back, ${user.name}!`, "success");
      } catch (err) { showAuthError(err.message); }
    };
    $("signup-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const user = await DoseCueAuth.signUp({
          name: $("signup-name").value,
          email: $("signup-email").value,
          role: $("signup-role").value,
          phone: $("signup-phone").value,
          password: $("signup-password").value,
          householdId: $("signup-household").value,
          remember: true
        });
        enterApp(user);
        toast(`Account created! Welcome, ${user.name}.`, "success");
      } catch (err) { showAuthError(err.message); }
    };
    $("btn-demo-signin").onclick = async () => {
      try {
        const user = await DoseCueAuth.signInDemo();
        enterApp(user);
        toast("Signed into Demo Account.", "success");
      } catch (err) { showAuthError(err.message); }
    };

    // Sign out buttons
    const doSignOut = () => {
      DoseCueAuth.clearSession();
      currentUser = null;
      activeReminder = null;
      closeModal("reminder-modal");
      showAuthScreen("signin");
      toast("Signed out.");
    };
    $("btn-signout-sidebar").onclick = doSignOut;
    $("btn-signout-header").onclick = doSignOut;

    // CRUD Form Submits
    $("schedule-form").onsubmit = (e) => {
      e.preventDefault();
      const id = $("sched-id").value || DoseCueStore.uid("sched");
      const name = $("sched-name").value.trim();
      if (!name || modalDays.length === 0) { toast("Provide medicine name and at least one day.", "warning"); return; }
      const nowIso = new Date().toISOString();
      const rec = {
        id, patientId: $("sched-patient").value || "", name,
        dosage: $("sched-dosage").value.trim(), compartment: modalCompId,
        time: $("sched-time").value || "08:00", days: modalDays.slice().sort((a, b) => a - b),
        instructions: $("sched-instructions").value.trim(),
        remainingPills: Math.max(0, Number($("sched-remaining").value || 0)),
        pillsPerDose: Math.max(1, Number($("sched-per-dose").value || 1)),
        refillThreshold: Math.max(1, Number($("sched-refill-days").value || 7)),
        active: $("sched-active").checked, updatedAt: nowIso
      };
      const idx = state.schedules.findIndex(s => s.id === id);
      if (idx >= 0) state.schedules[idx] = rec; else state.schedules.push(rec);
      checkRefillAlert(rec);
      closeModal("schedule-modal");
      persist(true); toast(idx >= 0 ? `Updated ${rec.name}.` : `Added ${rec.name}.`, "success"); renderCurrentView();
    };

    $("patient-form").onsubmit = (e) => {
      e.preventDefault();
      const id = $("pat-id").value || DoseCueStore.uid("pat");
      const name = $("pat-name").value.trim();
      if (!name) return;
      const nowIso = new Date().toISOString();
      const rec = {
        id, name, age: $("pat-age").value ? Number($("pat-age").value) : null,
        relation: $("pat-relation").value.trim() || "Member",
        phone: $("pat-phone").value.trim(), notes: $("pat-notes").value.trim(), updatedAt: nowIso
      };
      const idx = state.patients.findIndex(p => p.id === id);
      if (idx >= 0) state.patients[idx] = rec; else state.patients.push(rec);
      closeModal("patient-modal");
      persist(true); toast(idx >= 0 ? `Updated ${rec.name}.` : `Added patient ${rec.name}.`, "success"); renderCurrentView();
    };

    $("guardian-form").onsubmit = (e) => {
      e.preventDefault();
      const id = $("grd-id").value || DoseCueStore.uid("grd");
      const name = $("grd-name").value.trim();
      if (!name) return;
      const nowIso = new Date().toISOString();
      const isPrimary = $("grd-primary").checked;
      if (isPrimary) state.guardians.forEach(g => { g.isPrimary = false; });
      const rec = {
        id, name, relation: $("grd-relation").value.trim() || "Parent / Guardian",
        phone: $("grd-phone").value.trim(), email: $("grd-email").value.trim(),
        notifyMissed: $("grd-notify-missed").checked, notifyRefill: $("grd-notify-refill").checked,
        isPrimary, updatedAt: nowIso
      };
      const idx = state.guardians.findIndex(g => g.id === id);
      if (idx >= 0) state.guardians[idx] = rec; else state.guardians.push(rec);
      closeModal("guardian-modal");
      persist(true); toast(idx >= 0 ? `Updated ${rec.name}.` : `Added guardian ${rec.name}.`, "success"); renderCurrentView();
    };

    $("doselog-form").onsubmit = (e) => {
      e.preventDefault();
      const id = $("log-id").value || DoseCueStore.uid("log");
      const nowIso = new Date().toISOString();
      const status = $("log-status").value;
      const rec = {
        id, patientId: $("log-patient").value || "", scheduleId: $("log-med-select").value || "",
        medicationName: $("log-med-name").value.trim(), dosage: $("log-dosage").value.trim(),
        compartment: Number($("log-compartment").value || 1),
        scheduledDate: $("log-date").value || DoseCueStore.toDateKey(),
        scheduledTime: $("log-time").value || "08:00",
        status,
        actionTime: status === "taken" ? nowIso : null,
        snoozeCount: Math.max(0, Number($("log-snoozes").value || 0)),
        source: "manual",
        note: $("log-note").value.trim(),
        updatedAt: nowIso
      };
      const idx = state.logs.findIndex(l => l.id === id);
      if (idx >= 0) state.logs[idx] = rec; else state.logs.unshift(rec);
      closeModal("doselog-modal");
      persist(true); toast(idx >= 0 ? "Dose entry updated." : "Dose entry added.", "success"); renderCurrentView();
    };

    $("alert-form").onsubmit = (e) => {
      e.preventDefault();
      const id = $("alrt-id").value || DoseCueStore.uid("alert");
      const nowIso = new Date().toISOString();
      const existing = state.alerts.find(a => a.id === id);
      const rec = {
        id, type: $("alrt-type").value,
        title: $("alrt-title").value.trim(),
        message: $("alrt-message").value.trim(),
        compartment: existing ? existing.compartment : null,
        scheduleId: existing ? existing.scheduleId : null,
        resolved: $("alrt-resolved").checked,
        createdAt: existing ? existing.createdAt : nowIso,
        updatedAt: nowIso
      };
      const idx = state.alerts.findIndex(a => a.id === id);
      if (idx >= 0) state.alerts[idx] = rec; else state.alerts.unshift(rec);
      closeModal("alert-modal");
      persist(true); toast(idx >= 0 ? "Alert updated." : "Alert added.", "success"); renderCurrentView();
    };

    $("user-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const saved = await DoseCueAuth.upsertUserByAdmin({
          id: $("usr-id").value || "",
          name: $("usr-name").value,
          email: $("usr-email").value,
          role: $("usr-role").value,
          phone: $("usr-phone").value,
          householdId: $("usr-household").value,
          password: $("usr-password").value
        });
        if (currentUser && saved.id === currentUser.id) currentUser = saved;
        closeModal("user-modal");
        if (DoseCueTurso.isConfigured(state.settings.turso) && navigator.onLine) runTursoSync(true);
        toast("User account saved.", "success");
        renderCurrentView();
      } catch (err) {
        toast(err.message, "danger");
      }
    };

    $("btn-confirm-ok").onclick = () => {
      const fn = pendingConfirmAction;
      closeModal("confirm-modal");
      if (typeof fn === "function") fn();
    };

    $("btn-add-med-top").onclick = () => openScheduleModal();
    $("btn-rem-taken").onclick = () => { if (activeReminder) confirmDoseTaken(activeReminder.schedule.id, activeReminder.dateKey, "pillbox"); };
    $("btn-rem-snooze").onclick = snoozeActiveReminder;
    $("btn-rem-close").onclick = () => closeModal("reminder-modal");
    $("rem-replay-voice").onclick = () => { if (activeReminder) speakReminder(activeReminder.schedule); };
    $("btn-install-sidebar").onclick = triggerInstall;
    $("btn-sync-header").onclick = () => { if (DoseCueTurso.isConfigured(state.settings.turso)) runTursoSync(false); else setView("settings"); };
    $("btn-voice-toggle-header").onclick = () => {
      state.settings.voiceEnabled = !state.settings.voiceEnabled;
      persist(false); applyAccessibility();
      toast(`Voice prompts ${state.settings.voiceEnabled ? "enabled" : "muted"}.`);
    };

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        ["schedule-modal", "patient-modal", "guardian-modal", "doselog-modal", "alert-modal", "user-modal", "confirm-modal", "install-modal"].forEach(closeModal);
      }
    });
    ["schedule-modal", "patient-modal", "guardian-modal", "doselog-modal", "alert-modal", "user-modal", "confirm-modal", "install-modal"].forEach(id => {
      $(id).addEventListener("click", (e) => { if (e.target.id === id) closeModal(id); });
    });

    window.addEventListener("online", () => {
      updateNetworkAndSyncUI();
      if (currentUser && DoseCueTurso.isConfigured(state.settings.turso) && DoseCueStore.isDirty()) runTursoSync(true);
    });
    window.addEventListener("offline", updateNetworkAndSyncUI);

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (currentView === "settings") renderCurrentView();
    });
    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      $("btn-install-sidebar").classList.add("hidden");
      toast("DoseCue is now installed!", "success");
    });

    if (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) {
      $("btn-install-sidebar").classList.add("hidden");
    }

    if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
    if ("speechSynthesis" in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
    }

    // Boot session check
    const existingSession = DoseCueAuth.getSession();
    if (existingSession) enterApp(existingSession);
    else showAuthScreen("signin");

    setInterval(schedulerTick, 1000);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
