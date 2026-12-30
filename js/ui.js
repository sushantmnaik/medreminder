/* ==========================================================================
   DoseCue — UI Rendering Layer (Safe Escaping & Full CRUD Interfaces)
   ========================================================================== */
window.DoseCueUI = (function () {
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function statusBadge(status) {
    switch (status) {
      case "taken": return `<span class="badge badge-taken">✓ Taken</span>`;
      case "due": return `<span class="badge badge-due">● Due Now</span>`;
      case "snoozed": return `<span class="badge badge-snoozed">⏰ Snoozed</span>`;
      case "missed": return `<span class="badge badge-missed">! Missed</span>`;
      default: return `<span class="badge badge-upcoming">Upcoming</span>`;
    }
  }

  function renderAdherenceSvg(daily) {
    const w = 640, h = 190, padL = 38, padR = 16, padT = 18, padB = 34;
    const innerW = w - padL - padR, innerH = h - padT - padB;
    const slotW = innerW / daily.length;
    const barW = Math.min(48, slotW * 0.56);

    const gridLines = [0, 50, 100].map(pct => {
      const y = padT + innerH - (pct / 100) * innerH;
      return `
        <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="${pct === 0 ? "" : "4 4"}"/>
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#64748B" font-family="inherit">${pct}%</text>
      `;
    }).join("");

    const bars = daily.map((d, i) => {
      const cx = padL + i * slotW + slotW / 2;
      const x = cx - barW / 2;
      const pct = d.pct === null ? 0 : d.pct;
      const bh = Math.max(d.pct === null ? 4 : 6, (pct / 100) * innerH);
      const y = padT + innerH - bh;
      let fill = "#CBD5E1";
      if (d.pct !== null) fill = d.pct >= 90 ? "#0D9488" : d.pct >= 70 ? "#D97706" : "#DC2626";
      const valText = d.pct === null ? "–" : `${d.pct}%`;
      return `
        <g>
          <title>${esc(d.dateKey)}: ${d.taken}/${d.total} taken (${valText})</title>
          <rect x="${x}" y="${padT}" width="${barW}" height="${innerH}" rx="8" fill="#F1F5F9"/>
          <rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="8" fill="${fill}"/>
          <text x="${cx}" y="${Math.max(12, y - 5)}" text-anchor="middle" font-size="11" font-weight="700" fill="#0F172A" font-family="inherit">${valText}</text>
          <text x="${cx}" y="${h - 10}" text-anchor="middle" font-size="12" font-weight="600" fill="#475569" font-family="inherit">${esc(d.label)}</text>
        </g>
      `;
    }).join("");

    return `<svg class="adherence-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="7-day medication adherence chart">${gridLines}${bars}</svg>`;
  }

  function renderToday(ctx) {
    const { state, todayDoses, activeReminder, pillboxFeedback, wrongCompartmentId, openedCompartmentId } = ctx;
    const metrics = DoseCueStore.computeMetrics(state, 7);
    const takenToday = todayDoses.filter(d => d.status === "taken").length;
    const nextDue = todayDoses.find(d => d.status === "due" || d.status === "snoozed");
    const nextUpcoming = todayDoses.find(d => d.status === "upcoming");
    const activeCompId = activeReminder ? Number(activeReminder.schedule.compartment) : (nextDue ? Number(nextDue.schedule.compartment) : null);

    let segClass = "", segMain = "ALL CLEAR";
    let segSub = todayDoses.length === 0 ? "NO DOSES SCHEDULED" : `${takenToday}/${todayDoses.length} TAKEN TODAY`;
    if (wrongCompartmentId) {
      segClass = "is-warn";
      segMain = `LOCKED: C${wrongCompartmentId}`;
      segSub = activeCompId ? `OPEN GLOWING C${activeCompId}` : "NO COMPARTMENT ACTIVE";
    } else if (activeReminder) {
      segClass = "is-due";
      segMain = `MED: C${activeReminder.schedule.compartment} ${DoseCueStore.formatTime12(activeReminder.schedule.time)}`;
      segSub = `${activeReminder.schedule.name.toUpperCase()} · OPEN LID`;
    } else if (nextDue) {
      segClass = "is-due";
      segMain = `DUE: C${nextDue.schedule.compartment} ${DoseCueStore.formatTime12(nextDue.schedule.time)}`;
      segSub = nextDue.schedule.name.toUpperCase();
    } else if (nextUpcoming) {
      segMain = `NEXT: C${nextUpcoming.schedule.compartment} ${DoseCueStore.formatTime12(nextUpcoming.schedule.time)}`;
      segSub = nextUpcoming.schedule.name.toUpperCase();
    } else if (todayDoses.length > 0 && takenToday === todayDoses.length) {
      segClass = "is-done";
      segMain = "DONE TODAY";
      segSub = `${takenToday}/${todayDoses.length} CONFIRMED`;
    }

    const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const todayDow = new Date().getDay();
    const todayLabel = DoseCueConfig.DAYS[todayDow];

    const compSlots = DoseCueConfig.COMPARTMENTS.map(comp => {
      const meds = state.schedules.filter(s => s.active && Number(s.compartment) === comp.id);
      const isActive = activeCompId === comp.id;
      const isWrong = wrongCompartmentId === comp.id;
      const isOpen = openedCompartmentId === comp.id;
      const isToday = comp.label === todayLabel;
      const countText = meds.length === 0 ? "Empty" : meds.length === 1 ? meds[0].name : `${meds.length} meds`;
      return `
        <button type="button"
          class="comp-slot ${isActive ? "is-active" : ""} ${isWrong ? "is-wrong" : ""} ${isOpen ? "is-open" : ""} ${isToday ? "is-today" : ""} ${meds.length ? "has-meds" : ""}"
          style="--comp-color: ${comp.color}"
          data-action="tap-compartment"
          data-comp="${comp.id}"
          aria-label="Compartment ${comp.id} (${comp.colorName}), ${isActive ? "unlocked and glowing" : "locked"}, ${countText}">
          <span class="comp-led" aria-hidden="true"></span>
          <div>
            <div class="comp-num">${comp.code}</div>
            <div class="comp-day">${comp.colorName}</div>
          </div>
          <span class="comp-count" title="${esc(meds.map(m => m.name).join(", "))}">${esc(countText)}</span>
          ${isActive
            ? `<svg class="comp-lock-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>`
            : `<svg class="comp-lock-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`}
        </button>
      `;
    }).join("");

    const activeBanner = activeReminder ? `
      <div class="active-dose-banner" role="alert">
        <div class="adb-info">
          <span class="comp-chip" style="background:${DoseCueStore.getCompartment(activeReminder.schedule.compartment).color}">
            C${activeReminder.schedule.compartment} · ${DoseCueStore.getCompartment(activeReminder.schedule.compartment).colorName}
          </span>
          <h3>${esc(activeReminder.schedule.name)} — ${esc(activeReminder.schedule.dosage || "Scheduled dose")}</h3>
          <p>${esc(activeReminder.schedule.instructions || "Open the glowing lid and take with water.")} · Due ${DoseCueStore.formatTime12(activeReminder.schedule.time)}</p>
        </div>
        <div class="adb-actions">
          <button class="btn btn-taken" data-action="confirm-active">✓ Mark Taken</button>
          <button class="btn btn-snooze" data-action="open-rem-modal">Open Reminder</button>
        </div>
      </div>
    ` : "";

    const lowStock = state.schedules.filter(s => s.active && DoseCueStore.getDaysRemaining(s) <= Number(s.refillThreshold || 7));

    const timelineHtml = todayDoses.length === 0
      ? `<div class="empty-state">
          <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M9 10v9"/></svg>
          <h3>No medications scheduled for today</h3>
          <p>Add your daily medicines to start guided reminders and adherence tracking.</p>
          <button class="btn btn-primary" data-action="open-add-med">+ Add Medication</button>
        </div>`
      : `<div class="dose-list">${todayDoses.map(item => {
          const s = item.schedule;
          const comp = DoseCueStore.getCompartment(s.compartment);
          const patName = state.patients.length ? ` · ${DoseCueStore.getPatientName(state, s.patientId)}` : "";
          const confirmedText = item.log && item.log.actionTime ? ` · ${DoseCueStore.formatTimeFromISO(item.log.actionTime)}` : "";
          const snoozeText = item.log && item.log.snoozeCount ? ` · Snoozed ${item.log.snoozeCount}×` : "";
          const isTaken = item.status === "taken";
          return `
            <div class="dose-row status-${item.status}" style="--comp-color: ${comp.color}">
              <div class="dose-time-col">${DoseCueStore.formatTime12(s.time)}</div>
              <div class="dose-bar" aria-hidden="true"></div>
              <div class="dose-main">
                <div class="dose-title-row">
                  <span class="dose-name">${esc(s.name)}</span>
                  <span class="comp-chip" style="background:${comp.color}">${comp.code}</span>
                  ${statusBadge(item.status)}
                </div>
                <div class="dose-meta">${esc(s.dosage || "")}${esc(patName)}${s.instructions ? ` · ${esc(s.instructions)}` : ""}${confirmedText}${snoozeText}</div>
              </div>
              <div class="dose-actions">
                ${isTaken
                  ? `<button class="btn btn-secondary btn-sm" data-action="double-dose-guard" data-sched-id="${esc(s.id)}">Locked</button>
                     ${item.log ? `<button class="btn btn-ghost btn-sm" data-action="edit-log" data-log-id="${esc(item.log.id)}">Edit</button>` : ""}`
                  : `<button class="btn btn-taken btn-sm" data-action="mark-taken" data-sched-id="${esc(s.id)}" data-date="${item.dateKey}">✓ Taken</button>
                     <button class="btn btn-ghost btn-sm" data-action="trigger-demo" data-sched-id="${esc(s.id)}">Ring</button>`
                }
                <button class="btn btn-ghost btn-sm" data-action="edit-med" data-sched-id="${esc(s.id)}" title="Edit medication">Edit</button>
              </div>
            </div>
          `;
        }).join("")}</div>`;

    return `
      <div class="stack">
        ${activeBanner}
        <section class="pillbox-card" aria-label="Smart Pillbox compartments">
          <div class="pillbox-top">
            <div class="seg-display ${segClass}">
              <div>
                <div class="seg-main">${esc(segMain)}</div>
                <div class="seg-sub">${esc(segSub)}</div>
              </div>
              <div class="seg-clock">
                <div>${esc(nowTime)}</div>
                <div class="seg-battery">● OFFLINE READY</div>
              </div>
            </div>
            <div class="pillbox-controls">
              <button class="btn btn-secondary btn-sm" data-action="simulate-next-alarm">Test Alarm</button>
              <button class="btn btn-ghost btn-sm" data-action="test-voice">Voice Check</button>
            </div>
          </div>
          <div class="comp-grid">${compSlots}</div>
          <div class="pillbox-feedback ${pillboxFeedback ? pillboxFeedback.kind : ""}">
            <span>${pillboxFeedback ? esc(pillboxFeedback.text) : (activeCompId ? `Only glowing compartment C${activeCompId} is unlocked. Tap a locked lid to test the wrong-compartment warning.` : "All lids are securely locked to prevent accidental double-dosing. Use Test Alarm to preview a guided reminder.")}</span>
          </div>
        </section>

        <div class="kpi-grid">
          <div class="kpi-card">
            <span class="kpi-label">Today's Progress</span>
            <span class="kpi-value primary">${takenToday} / ${todayDoses.length}</span>
            <span class="kpi-meta">${todayDoses.length - takenToday} remaining today</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">7-Day Adherence</span>
            <span class="kpi-value ${metrics.adherencePct >= 90 ? "success" : metrics.adherencePct >= 75 ? "warning" : "danger"}">${metrics.adherencePct}%</span>
            <span class="kpi-meta">${metrics.taken} taken · ${metrics.missed} missed</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Current Streak</span>
            <span class="kpi-value">${metrics.streak}d</span>
            <span class="kpi-meta">Consecutive complete days</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Refill Watch</span>
            <span class="kpi-value ${lowStock.length ? "warning" : "success"}">${lowStock.length ? `${lowStock.length} Low` : "Good"}</span>
            <span class="kpi-meta">${lowStock.length ? esc(lowStock[0].name) : "All ≥ 7 days stocked"}</span>
          </div>
        </div>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Today's Doses</h2>
              <p class="card-desc">${DoseCueConfig.DAYS_FULL[todayDow]}, ${new Date().toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn btn-secondary btn-sm" data-action="open-add-log">+ Log Dose</button>
              <button class="btn btn-primary btn-sm" data-action="open-add-med">+ Add Dose</button>
            </div>
          </div>
          ${timelineHtml}
        </section>

        <div class="privacy-strip">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          <span>Private by design — no camera or microphone recording. Passwords are hashed locally with salted SHA-256.</span>
        </div>
      </div>
    `;
  }

  function renderSchedule(state) {
    const cards = state.schedules
      .slice()
      .sort((a, b) => a.time.localeCompare(b.time))
      .map(s => {
        const comp = DoseCueStore.getCompartment(s.compartment);
        const daysLeft = DoseCueStore.getDaysRemaining(s);
        const isLow = daysLeft <= Number(s.refillThreshold || 7);
        const patName = DoseCueStore.getPatientName(state, s.patientId);
        const dayPills = DoseCueConfig.DAYS.map((d, idx) =>
          `<span class="day-pill ${(s.days || []).includes(idx) ? "on" : ""}">${d}</span>`
        ).join("");
        return `
          <article class="sched-card ${s.active ? "" : "paused"}" style="--comp-color: ${comp.color}">
            <div class="sched-top">
              <div>
                <h3 class="sched-name">${esc(s.name)}</h3>
                <p class="sched-dosage">${esc(s.dosage || "No dosage note")} · ${esc(patName)}</p>
              </div>
              <span class="comp-chip" style="background:${comp.color}">${comp.code}</span>
            </div>
            <div class="sched-time-row">
              <span class="sched-time">${DoseCueStore.formatTime12(s.time)}</span>
              ${s.active ? `<span class="badge badge-primary">Active</span>` : `<span class="badge badge-upcoming">Paused</span>`}
              ${s.instructions ? `<span class="muted" style="font-size:0.8rem">${esc(s.instructions)}</span>` : ""}
            </div>
            <div class="day-pills">${dayPills}</div>
            <div class="sched-stock ${isLow ? "low" : ""}">
              <span>Stock: <strong>${s.remainingPills ?? 0}</strong> pills (~${daysLeft} days left)</span>
              ${isLow ? `<span class="badge badge-missed">Refill soon</span>` : ""}
            </div>
            <div class="sched-actions">
              <button class="btn btn-secondary btn-sm" data-action="edit-med" data-sched-id="${esc(s.id)}">Edit</button>
              <button class="btn btn-secondary btn-sm" data-action="refill-med" data-sched-id="${esc(s.id)}">+30 Refill</button>
              <button class="btn btn-ghost btn-sm" data-action="toggle-med" data-sched-id="${esc(s.id)}">${s.active ? "Pause" : "Resume"}</button>
              <button class="btn btn-ghost btn-sm" style="color:var(--danger);margin-left:auto" data-action="delete-med" data-sched-id="${esc(s.id)}">Remove</button>
            </div>
          </article>
        `;
      }).join("");

    return `
      <div class="stack">
        <div class="card">
          <div class="toolbar">
            <div>
              <h2 class="card-title">Medication Schedule</h2>
              <p class="card-desc">Add, edit, pause, refill, or remove medicines and assign each to a patient and compartment (C1–C7).</p>
            </div>
            <button class="btn btn-primary" data-action="open-add-med">+ Add Medication</button>
          </div>
        </div>
        ${state.schedules.length === 0
          ? `<div class="card empty-state">
              <h3>No medications added yet</h3>
              <p>Create your first medication schedule or load sample data from Settings.</p>
              <button class="btn btn-primary" data-action="open-add-med">+ Add Medication</button>
            </div>`
          : `<div class="sched-grid">${cards}</div>`
        }
      </div>
    `;
  }

  function renderFamily(state) {
    const metrics = DoseCueStore.computeMetrics(state, 7);
    const todayDoses = DoseCueStore.computeTodayDoses(state);
    const takenToday = todayDoses.filter(d => d.status === "taken").length;
    const missedToday = todayDoses.filter(d => d.status === "missed").length;
    const unresolvedAlerts = state.alerts.filter(a => !a.resolved).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const recentAlerts = state.alerts.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const primaryGuardian = (state.guardians || []).find(g => g.isPrimary && g.phone) || (state.guardians || []).find(g => g.phone);
    const callPhone = primaryGuardian ? primaryGuardian.phone : (state.settings.caregiverPhone || "").trim();

    // Patients directory
    const patientsHtml = (state.patients || []).length === 0
      ? `<div class="empty-state" style="padding:18px"><p style="margin:0">No patients / elders added yet.</p></div>`
      : `<div class="directory-grid">${state.patients.map(p => {
          const medCount = state.schedules.filter(s => s.patientId === p.id).length;
          return `
            <div class="entity-card">
              <div class="entity-top">
                <div>
                  <h3 class="entity-name">${esc(p.name)}</h3>
                  <p class="entity-sub">${esc(p.relation || "Member")}${p.age ? ` · Age ${esc(p.age)}` : ""}</p>
                </div>
                <span class="badge badge-primary">${medCount} med${medCount === 1 ? "" : "s"}</span>
              </div>
              ${p.phone ? `<div class="entity-meta">Phone: ${esc(p.phone)}</div>` : ""}
              ${p.notes ? `<div class="entity-meta">${esc(p.notes)}</div>` : ""}
              <div class="entity-actions">
                ${p.phone ? `<a class="btn btn-secondary btn-sm" href="tel:${esc(p.phone)}">Call</a>` : ""}
                <button class="btn btn-secondary btn-sm" data-action="edit-patient" data-patient-id="${esc(p.id)}">Edit</button>
                <button class="btn btn-ghost btn-sm" style="color:var(--danger);margin-left:auto" data-action="delete-patient" data-patient-id="${esc(p.id)}">Remove</button>
              </div>
            </div>
          `;
        }).join("")}</div>`;

    // Parents / Guardians directory
    const guardiansHtml = (state.guardians || []).length === 0
      ? `<div class="empty-state" style="padding:18px"><p style="margin:0">No parents or guardians added yet.</p></div>`
      : `<div class="directory-grid">${state.guardians.map(g => `
          <div class="entity-card">
            <div class="entity-top">
              <div>
                <h3 class="entity-name">${esc(g.name)}</h3>
                <p class="entity-sub">${esc(g.relation || "Parent / Guardian")}</p>
              </div>
              ${g.isPrimary ? `<span class="badge badge-primary">Primary</span>` : ""}
            </div>
            ${g.phone ? `<div class="entity-meta">Phone: ${esc(g.phone)}</div>` : ""}
            ${g.email ? `<div class="entity-meta">Email: ${esc(g.email)}</div>` : ""}
            <div class="entity-flags">
              ${g.notifyMissed ? `<span class="badge badge-missed">Missed alerts</span>` : ""}
              ${g.notifyRefill ? `<span class="badge badge-due">Refill alerts</span>` : ""}
            </div>
            <div class="entity-actions">
              ${g.phone ? `<a class="btn btn-secondary btn-sm" href="tel:${esc(g.phone)}">Call</a>` : ""}
              ${g.email ? `<a class="btn btn-secondary btn-sm" href="mailto:${esc(g.email)}">Email</a>` : ""}
              <button class="btn btn-secondary btn-sm" data-action="edit-guardian" data-guardian-id="${esc(g.id)}">Edit</button>
              <button class="btn btn-ghost btn-sm" style="color:var(--danger);margin-left:auto" data-action="delete-guardian" data-guardian-id="${esc(g.id)}">Remove</button>
            </div>
          </div>
        `).join("")}</div>`;

    const alertsHtml = recentAlerts.length === 0
      ? `<div class="empty-state" style="padding:18px"><p style="margin:0">No alerts right now.</p></div>`
      : `<div class="alert-list">${recentAlerts.map(a => `
          <div class="alert-item type-${esc(a.type)} ${a.resolved ? "resolved" : ""}">
            <div>
              <div class="alert-title">${esc(a.title)}</div>
              <div class="alert-msg">${esc(a.message)}</div>
              <div class="alert-time">${new Date(a.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
              ${a.resolved
                ? `<span class="badge badge-taken">Resolved</span>`
                : `<button class="btn btn-secondary btn-sm" data-action="resolve-alert" data-alert-id="${esc(a.id)}">Resolve</button>`
              }
              <button class="btn btn-ghost btn-sm" data-action="edit-alert" data-alert-id="${esc(a.id)}">Edit</button>
              <button class="btn btn-ghost btn-sm" style="color:var(--danger)" data-action="delete-alert" data-alert-id="${esc(a.id)}">Remove</button>
            </div>
          </div>
        `).join("")}</div>`;

    const proofRows = todayDoses.map(item => `
      <tr>
        <td><strong>${esc(item.schedule.name)}</strong><div class="muted" style="font-size:0.78rem">${esc(DoseCueStore.getPatientName(state, item.schedule.patientId))}</div></td>
        <td><span class="comp-chip" style="background:${DoseCueStore.getCompartment(item.schedule.compartment).color}">C${item.schedule.compartment}</span></td>
        <td>${DoseCueStore.formatTime12(item.schedule.time)}</td>
        <td>${statusBadge(item.status)}</td>
        <td>${item.log && item.log.actionTime ? DoseCueStore.formatTimeFromISO(item.log.actionTime) : "—"}</td>
        <td>
          ${item.log
            ? `<button class="btn btn-ghost btn-sm" data-action="edit-log" data-log-id="${esc(item.log.id)}">Edit</button>
               <button class="btn btn-ghost btn-sm" style="color:var(--danger)" data-action="delete-log" data-log-id="${esc(item.log.id)}">Remove</button>`
            : `<button class="btn btn-taken btn-sm" data-action="mark-taken" data-sched-id="${esc(item.schedule.id)}" data-date="${item.dateKey}">Mark Taken</button>`
          }
        </td>
      </tr>
    `).join("");

    return `
      <div class="stack">
        <div class="kpi-grid">
          <div class="kpi-card">
            <span class="kpi-label">Patients / Elders</span>
            <span class="kpi-value primary">${(state.patients || []).length}</span>
            <span class="kpi-meta">${missedToday > 0 ? `${missedToday} missed today` : "All on track"}</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Parents / Guardians</span>
            <span class="kpi-value">${(state.guardians || []).length}</span>
            <span class="kpi-meta">${callPhone ? "Primary phone set" : "Add contact below"}</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Open Alerts</span>
            <span class="kpi-value ${unresolvedAlerts.length ? "danger" : "success"}">${unresolvedAlerts.length}</span>
            <span class="kpi-meta">Escalates at ${state.settings.missedAfterMinutes}m</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Today Confirmed</span>
            <span class="kpi-value success">${takenToday} / ${todayDoses.length}</span>
            <span class="kpi-meta">${state.preventedDoubleDoses || 0} double-doses blocked</span>
          </div>
        </div>

        <!-- Patients / Elders Directory -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Patients &amp; Elders</h2>
              <p class="card-desc">Add, edit, or remove people whose medications you track.</p>
            </div>
            <button class="btn btn-primary btn-sm" data-action="open-add-patient">+ Add Patient</button>
          </div>
          ${patientsHtml}
        </section>

        <!-- Parents & Guardians Directory -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Parents &amp; Guardians</h2>
              <p class="card-desc">Add, edit, or remove family contacts notified for missed doses or refills.</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${callPhone ? `<a class="btn btn-secondary btn-sm" href="tel:${esc(callPhone)}">Call Primary</a>` : ""}
              <button class="btn btn-primary btn-sm" data-action="open-add-guardian">+ Add Guardian</button>
            </div>
          </div>
          ${guardiansHtml}
        </section>

        <div class="grid-2">
          <section class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Weekly Adherence Overview</h2>
                <p class="card-desc">7-day confirmed rate (${metrics.adherencePct}% avg)</p>
              </div>
              <span class="badge badge-primary">${metrics.streak}-day streak</span>
            </div>
            <div class="chart-wrap">${renderAdherenceSvg(metrics.daily)}</div>
            <div class="insight-box" style="margin-top:12px"><span>${esc(metrics.insight)}</span></div>
          </section>

          <section class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Family Alerts &amp; Care Notes</h2>
                <p class="card-desc">Add, edit, resolve, or remove alerts.</p>
              </div>
              <button class="btn btn-primary btn-sm" data-action="open-add-alert">+ Add Alert</button>
            </div>
            ${alertsHtml}
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--border)">
              <button class="btn btn-secondary btn-sm" data-action="simulate-missed-alert">Simulate Missed Alert</button>
              ${unresolvedAlerts.length ? `<button class="btn btn-ghost btn-sm" data-action="resolve-all-alerts">Resolve All</button>` : ""}
              ${state.alerts.some(a => a.resolved) ? `<button class="btn btn-ghost btn-sm" style="color:var(--danger)" data-action="clear-resolved-alerts">Clear Resolved</button>` : ""}
            </div>
          </section>
        </div>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Today's Proof of Intake</h2>
              <p class="card-desc">Edit or remove any logged confirmation directly.</p>
            </div>
            <button class="btn btn-secondary btn-sm" data-action="go-view" data-view="reports">Full Report</button>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Medication</th><th>Comp.</th><th>Scheduled</th><th>Status</th><th>Confirmed</th><th>Actions</th></tr>
              </thead>
              <tbody>
                ${proofRows || `<tr><td colspan="6" class="muted" style="text-align:center;padding:20px">No doses scheduled today.</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;
  }

  function renderReports(state, reportRange, reportFilter) {
    const metrics = DoseCueStore.computeMetrics(state, Number(reportRange || 7));
    const filteredLogs = metrics.rangeLogs.filter(l => reportFilter === "all" || l.status === reportFilter);

    const medBreakdown = state.schedules.map(s => {
      const mLogs = metrics.rangeLogs.filter(l => l.scheduleId === s.id);
      const t = mLogs.filter(l => l.status === "taken").length;
      const m = mLogs.filter(l => l.status === "missed").length;
      const pct = t + m > 0 ? Math.round((t / (t + m)) * 100) : 100;
      return { s, taken: t, missed: m, pct };
    });

    const medRows = medBreakdown.map(r => `
      <tr>
        <td><strong>${esc(r.s.name)}</strong><div class="muted" style="font-size:0.78rem">${esc(DoseCueStore.getPatientName(state, r.s.patientId))}</div></td>
        <td><span class="comp-chip" style="background:${DoseCueStore.getCompartment(r.s.compartment).color}">C${r.s.compartment}</span></td>
        <td>${DoseCueStore.formatTime12(r.s.time)}</td>
        <td>${r.taken}</td>
        <td>${r.missed}</td>
        <td style="min-width:150px">
          <div style="display:flex;align-items:center;gap:8px">
            <div class="progress-track"><div class="progress-fill ${r.pct >= 90 ? "success" : r.pct >= 75 ? "warning" : "danger"}" style="width:${r.pct}%"></div></div>
            <strong style="font-variant-numeric:tabular-nums;font-size:0.84rem">${r.pct}%</strong>
          </div>
        </td>
      </tr>
    `).join("");

    const logRows = filteredLogs.slice(0, 150).map(l => `
      <tr>
        <td>${esc(DoseCueStore.formatShortDate(l.scheduledDate))}</td>
        <td>${DoseCueStore.formatTime12(l.scheduledTime)}</td>
        <td><strong>${esc(l.medicationName)}</strong><div class="muted" style="font-size:0.76rem">${esc(DoseCueStore.getPatientName(state, l.patientId))}</div></td>
        <td>C${l.compartment}</td>
        <td>${statusBadge(l.status)}</td>
        <td>${l.actionTime ? DoseCueStore.formatTimeFromISO(l.actionTime) : "—"}</td>
        <td>${l.snoozeCount || 0}</td>
        <td class="muted">${esc(l.note || l.source || "")}</td>
        <td class="no-print" style="white-space:nowrap">
          <button class="btn btn-ghost btn-sm" data-action="edit-log" data-log-id="${esc(l.id)}">Edit</button>
          <button class="btn btn-ghost btn-sm" style="color:var(--danger)" data-action="delete-log" data-log-id="${esc(l.id)}">Remove</button>
        </td>
      </tr>
    `).join("");

    return `
      <div class="stack">
        <div class="card no-print">
          <div class="toolbar">
            <div class="toolbar-group">
              <select id="report-range" class="control">
                <option value="7" ${String(reportRange) === "7" ? "selected" : ""}>Last 7 Days</option>
                <option value="14" ${String(reportRange) === "14" ? "selected" : ""}>Last 14 Days</option>
                <option value="30" ${String(reportRange) === "30" ? "selected" : ""}>Last 30 Days</option>
              </select>
              <select id="report-filter" class="control">
                <option value="all" ${reportFilter === "all" ? "selected" : ""}>All Statuses</option>
                <option value="taken" ${reportFilter === "taken" ? "selected" : ""}>Taken Only</option>
                <option value="missed" ${reportFilter === "missed" ? "selected" : ""}>Missed Only</option>
                <option value="snoozed" ${reportFilter === "snoozed" ? "selected" : ""}>Snoozed Only</option>
              </select>
            </div>
            <div class="toolbar-group">
              <button class="btn btn-secondary btn-sm" data-action="open-add-log">+ Add Dose Log</button>
              <button class="btn btn-secondary btn-sm" data-action="export-csv">Export CSV</button>
              <button class="btn btn-primary btn-sm" data-action="print-report">Print / Save PDF</button>
            </div>
          </div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-card">
            <span class="kpi-label">Adherence Rate</span>
            <span class="kpi-value ${metrics.adherencePct >= 90 ? "success" : metrics.adherencePct >= 75 ? "warning" : "danger"}">${metrics.adherencePct}%</span>
            <span class="kpi-meta">Last ${reportRange} days</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Doses Taken</span>
            <span class="kpi-value success">${metrics.taken}</span>
            <span class="kpi-meta">Confirmed entries</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Doses Missed</span>
            <span class="kpi-value ${metrics.missed > 0 ? "danger" : "success"}">${metrics.missed}</span>
            <span class="kpi-meta">Family alerted at ${state.settings.missedAfterMinutes}m</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Snoozed Doses</span>
            <span class="kpi-value warning">${metrics.snoozed}</span>
            <span class="kpi-meta">Delayed confirmations</span>
          </div>
        </div>

        <section class="card">
          <div class="card-header"><h2 class="card-title">7-Day Adherence Chart</h2></div>
          <div class="chart-wrap">${renderAdherenceSvg(metrics.daily)}</div>
          <div class="insight-box" style="margin-top:12px"><span><strong>Pattern Summary:</strong> ${esc(metrics.insight)}</span></div>
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">Adherence by Medication</h2></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Medication</th><th>Comp.</th><th>Time</th><th>Taken</th><th>Missed</th><th>Rate</th></tr></thead>
              <tbody>${medRows || `<tr><td colspan="6" class="muted" style="text-align:center;padding:20px">No medications configured.</td></tr>`}</tbody>
            </table>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2 class="card-title">Timestamped Dose Log</h2>
            <span class="muted" style="font-size:0.82rem">${filteredLogs.length} record${filteredLogs.length === 1 ? "" : "s"}</span>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Date</th><th>Time</th><th>Medication</th><th>Comp.</th><th>Status</th><th>Confirmed</th><th>Snoozes</th><th>Notes</th><th class="no-print">Actions</th></tr>
              </thead>
              <tbody>
                ${logRows || `<tr><td colspan="9" class="muted" style="text-align:center;padding:20px">No logs match this filter.</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;
  }

  function renderSettings(state, installAvailable, isStandalone, currentUser, allUsers) {
    const s = state.settings;
    const t = s.turso || {};
    const configured = DoseCueTurso.isConfigured(t);
    const notifState = ("Notification" in window) ? Notification.permission : "unsupported";

    const langOpts = Object.entries(DoseCueConfig.LANGUAGES)
      .map(([code, cfg]) => `<option value="${code}" ${s.language === code ? "selected" : ""}>${esc(cfg.label)}</option>`)
      .join("");

    const userRows = (allUsers || []).map(u => `
      <tr>
        <td>
          <strong>${esc(u.name)}</strong>
          ${currentUser && u.id === currentUser.id ? ` <span class="badge badge-primary">You</span>` : ""}
          <div class="muted" style="font-size:0.78rem">${esc(u.email)}</div>
        </td>
        <td>${esc((DoseCueConfig.ROLES[u.role] && DoseCueConfig.ROLES[u.role].label) || u.role)}</td>
        <td>${esc(u.householdId || "default")}</td>
        <td style="white-space:nowrap">
          <button class="btn btn-secondary btn-sm" data-action="edit-user" data-user-id="${esc(u.id)}">Edit</button>
          <button class="btn btn-ghost btn-sm" style="color:var(--danger)" data-action="delete-user" data-user-id="${esc(u.id)}">Remove</button>
        </td>
      </tr>
    `).join("");

    return `
      <div class="stack">
        <!-- Account & Multi-User Management -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">User Accounts &amp; Sign-In</h2>
              <p class="card-desc">Add, edit, or remove elder, parent, guardian, and admin accounts.</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn btn-primary btn-sm" data-action="open-add-user">+ Add User</button>
              <button class="btn btn-secondary btn-sm" data-action="sign-out">Sign Out</button>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>User</th><th>Role</th><th>Household ID</th><th>Actions</th></tr></thead>
              <tbody>${userRows || `<tr><td colspan="4" class="muted" style="text-align:center;padding:16px">No users found.</td></tr>`}</tbody>
            </table>
          </div>
        </section>

        <!-- Install App -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Install as App</h2>
              <p class="card-desc">Add DoseCue to your home screen or desktop for offline, full-screen access.</p>
            </div>
            ${isStandalone
              ? `<span class="badge badge-taken">✓ Installed</span>`
              : `<button class="btn btn-primary btn-sm" data-action="install-app">${installAvailable ? "Install DoseCue Now" : "How to Install"}</button>`
            }
          </div>
          <p class="muted" style="margin:0;font-size:0.85rem">Works offline with local storage and service-worker caching. Zero app store fees required.</p>
        </section>

        <!-- Turso Cloud Sync -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Turso Cloud Sync (Free Tier)</h2>
              <p class="card-desc">Sync users, patients, guardians, schedules, logs &amp; alerts across devices.</p>
            </div>
            <span class="badge ${configured ? "badge-taken" : "badge-upcoming"}">${configured ? "Connected" : "Local Only"}</span>
          </div>
          <div class="form-grid">
            <div class="field field-full">
              <label for="turso-url">Turso Database URL</label>
              <input type="url" id="turso-url" placeholder="libsql://your-db-your-org.turso.io" value="${esc(t.url || "")}" autocomplete="off">
            </div>
            <div class="field field-full">
              <label for="turso-token">Turso Auth Token</label>
              <input type="password" id="turso-token" placeholder="Paste your database auth token" value="${esc(t.token || "")}" autocomplete="off">
              <p class="field-hint">Stored only in this browser. Use a dedicated database token scoped strictly to DoseCue.</p>
            </div>
            <div class="field">
              <label for="turso-household">Household / Sync ID</label>
              <input type="text" id="turso-household" placeholder="default" value="${esc(t.householdId || "default")}">
            </div>
            <div class="field field-checkbox">
              <label class="toggle-row">
                <input type="checkbox" id="turso-autosync" ${t.autoSync ? "checked" : ""}>
                <span>Auto-sync on changes</span>
              </label>
            </div>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px">
            <button class="btn btn-primary btn-sm" data-action="turso-save-init">Save &amp; Test Connection</button>
            <button class="btn btn-secondary btn-sm" data-action="turso-sync-now" ${configured ? "" : "disabled"}>Sync Now</button>
            <button class="btn btn-secondary btn-sm" data-action="turso-copy-sql">Copy SQL Schema</button>
            ${configured ? `<button class="btn btn-ghost btn-sm" style="color:var(--danger)" data-action="turso-disconnect">Disconnect</button>` : ""}
          </div>
          <p class="muted" style="font-size:0.79rem;margin:10px 0 0">
            Last synced: <strong>${t.lastSyncedAt ? new Date(t.lastSyncedAt).toLocaleString() : "Never"}</strong>
            ${DoseCueStore.isDirty() && configured ? " · Unsynced local changes queued" : ""}
          </p>
        </section>

        <!-- Reminder Rules -->
        <section class="card">
          <div class="card-header"><h2 class="card-title">Household &amp; Reminder Rules</h2></div>
          <div class="form-grid">
            <div class="field">
              <label for="set-patient">Default patient display name</label>
              <input type="text" id="set-patient" value="${esc(s.patientName || "")}">
            </div>
            <div class="field">
              <label for="set-caregiver">Default caregiver name</label>
              <input type="text" id="set-caregiver" value="${esc(s.caregiverName || "")}">
            </div>
            <div class="field">
              <label for="set-phone">Fallback caregiver phone</label>
              <input type="tel" id="set-phone" placeholder="+91 98765 43210" value="${esc(s.caregiverPhone || "")}">
            </div>
            <div class="field">
              <label for="set-snooze">Snooze duration (minutes)</label>
              <input type="number" id="set-snooze" min="1" max="30" value="${s.snoozeMinutes}">
            </div>
            <div class="field">
              <label for="set-max-snoozes">Max snoozes before alert</label>
              <input type="number" id="set-max-snoozes" min="1" max="5" value="${s.maxSnoozes}">
            </div>
            <div class="field">
              <label for="set-missed">Missed-dose alert delay (minutes)</label>
              <input type="number" id="set-missed" min="1" max="60" value="${s.missedAfterMinutes}">
            </div>
          </div>
          <div style="margin-top:14px">
            <button class="btn btn-primary btn-sm" data-action="save-general-settings">Save Rules</button>
          </div>
        </section>

        <!-- Audio, Voice & Accessibility -->
        <section class="card">
          <div class="card-header"><h2 class="card-title">Voice, Sound &amp; Accessibility</h2></div>
          <div class="setting-row">
            <div><strong>Voice Prompts</strong><span>Spoken reminder guidance via browser speech synthesis</span></div>
            <label class="toggle-row"><input type="checkbox" id="set-voice-enabled" ${s.voiceEnabled ? "checked" : ""}><span>Enabled</span></label>
          </div>
          <div class="setting-row">
            <div><strong>Voice Language</strong><span>English, Hindi, or Kannada</span></div>
            <select id="set-language" class="control">${langOpts}</select>
          </div>
          <div class="setting-row">
            <div><strong>Gentle Chime &amp; Warning Buzzer</strong><span>Web Audio tones for reminders and wrong-lid alerts</span></div>
            <label class="toggle-row"><input type="checkbox" id="set-sound-enabled" ${s.soundEnabled ? "checked" : ""}><span>Enabled</span></label>
          </div>
          <div class="setting-row">
            <div><strong>Adjustable Volume</strong><span>${Math.round(Number(s.volume ?? 0.75) * 100)}%</span></div>
            <div style="display:flex;align-items:center;gap:10px">
              <input type="range" id="set-volume" min="0" max="1" step="0.05" value="${Number(s.volume ?? 0.75)}">
              <button class="btn btn-secondary btn-sm" data-action="test-voice">Test</button>
            </div>
          </div>
          <div class="setting-row">
            <div><strong>High-Contrast Mode</strong><span>Stronger borders and darker ink for low vision</span></div>
            <label class="toggle-row"><input type="checkbox" id="set-high-contrast" ${s.highContrast ? "checked" : ""}><span>Enabled</span></label>
          </div>
          <div class="setting-row">
            <div><strong>Text Size</strong><span>Increase text size across the entire app</span></div>
            <select id="set-font-size" class="control">
              <option value="normal" ${s.fontSize === "normal" ? "selected" : ""}>Standard</option>
              <option value="large" ${s.fontSize === "large" ? "selected" : ""}>Large</option>
              <option value="xlarge" ${s.fontSize === "xlarge" ? "selected" : ""}>Extra Large</option>
            </select>
          </div>
          <div class="setting-row">
            <div><strong>Vibration Feedback</strong><span>Haptic buzz on supported mobile devices</span></div>
            <label class="toggle-row"><input type="checkbox" id="set-vibration" ${s.vibrationEnabled ? "checked" : ""}><span>Enabled</span></label>
          </div>
          <div class="setting-row">
            <div><strong>Browser Notifications</strong><span>Status: ${esc(notifState)}</span></div>
            <button class="btn btn-secondary btn-sm" data-action="enable-notifications" ${notifState === "granted" || notifState === "unsupported" ? "disabled" : ""}>
              ${notifState === "granted" ? "Allowed" : notifState === "unsupported" ? "Unsupported" : "Enable Alerts"}
            </button>
          </div>
        </section>

        <!-- Data Backup -->
        <section class="card">
          <div class="card-header"><h2 class="card-title">Backup &amp; Data</h2></div>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <button class="btn btn-secondary btn-sm" data-action="export-json">Export JSON Backup</button>
            <label class="btn btn-secondary btn-sm" style="cursor:pointer">
              Import Backup
              <input type="file" id="import-json-input" accept="application/json" class="hidden">
            </label>
            <button class="btn btn-secondary btn-sm" data-action="load-sample-data">Load Sample Data</button>
            <button class="btn btn-danger-outline btn-sm" data-action="reset-all-data">Remove All Household Data</button>
          </div>
        </section>
      </div>
    `;
  }

  return { esc, renderToday, renderSchedule, renderFamily, renderReports, renderSettings };
})();
