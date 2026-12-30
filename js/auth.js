/* ==========================================================================
   DoseCue — Client-Side Auth & Multi-User Account Manager
   Salted SHA-256 hashing via Web Crypto API (with pure-JS fallback).
   Supports offline local accounts + optional Turso cloud sync.
   ========================================================================== */
window.DoseCueAuth = (function () {
  const DEMO_EMAIL = "demo@dosecue.app";
  const DEMO_PASS = "Demo@1234";

  function randomSalt() {
    if (window.crypto && crypto.getRandomValues) {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      return Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
    }
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }

  // Fallback non-cryptographic digest only used if crypto.subtle is unavailable (e.g. non-HTTPS LAN IP)
  function fallbackHash(str) {
    let h1 = 0xdeadbeef ^ str.length;
    let h2 = 0x41c6ce57 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return `fb_${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
  }

  async function hashPassword(password, salt) {
    const input = `${salt}::${password}`;
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
    }
    return fallbackHash(input);
  }

  function loadUsers() {
    try {
      const raw = localStorage.getItem(DoseCueConfig.USERS_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveUsers(users) {
    try {
      localStorage.setItem(DoseCueConfig.USERS_KEY, JSON.stringify(users));
    } catch (_) {}
  }

  function sanitizeEmail(email) {
    return String(email || "").trim().toLowerCase();
  }

  function makeId() {
    return `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  async function ensureDemoUser() {
    const users = loadUsers();
    if (!users.some(u => u.email === DEMO_EMAIL)) {
      const salt = randomSalt();
      const hash = await hashPassword(DEMO_PASS, salt);
      const now = new Date().toISOString();
      users.push({
        id: "usr_demo_admin",
        householdId: "demo",
        name: "Household Caregiver",
        email: DEMO_EMAIL,
        phone: "",
        role: "admin",
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: now,
        updatedAt: now
      });
      saveUsers(users);
    }
    return loadUsers();
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(DoseCueConfig.SESSION_KEY) || sessionStorage.getItem(DoseCueConfig.SESSION_KEY);
      if (!raw) return null;
      const sess = JSON.parse(raw);
      if (!sess || !sess.userId) return null;
      const users = loadUsers();
      const user = users.find(u => u.id === sess.userId);
      if (!user) return null;
      return user;
    } catch (_) {
      return null;
    }
  }

  function setSession(user, remember = true) {
    const payload = JSON.stringify({ userId: user.id, email: user.email, signedInAt: new Date().toISOString() });
    localStorage.removeItem(DoseCueConfig.SESSION_KEY);
    sessionStorage.removeItem(DoseCueConfig.SESSION_KEY);
    if (remember) localStorage.setItem(DoseCueConfig.SESSION_KEY, payload);
    else sessionStorage.setItem(DoseCueConfig.SESSION_KEY, payload);
  }

  function clearSession() {
    localStorage.removeItem(DoseCueConfig.SESSION_KEY);
    sessionStorage.removeItem(DoseCueConfig.SESSION_KEY);
  }

  async function signUp({ name, email, password, phone = "", role = "guardian", householdId = "default", remember = true }) {
    const cleanEmail = sanitizeEmail(email);
    const cleanName = String(name || "").trim();
    if (!cleanName) throw new Error("Please enter your full name.");
    if (!cleanEmail || !cleanEmail.includes("@")) throw new Error("Please enter a valid email address.");
    if (!password || password.length < 6) throw new Error("Password must be at least 6 characters.");

    const users = loadUsers();
    if (users.some(u => u.email === cleanEmail)) {
      throw new Error("An account with this email already exists. Please sign in.");
    }

    const salt = randomSalt();
    const hash = await hashPassword(password, salt);
    const now = new Date().toISOString();
    const user = {
      id: makeId(),
      householdId: String(householdId || "default").trim() || "default",
      name: cleanName,
      email: cleanEmail,
      phone: String(phone || "").trim(),
      role: ["guardian", "elder", "admin"].includes(role) ? role : "guardian",
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      updatedAt: now
    };
    users.push(user);
    saveUsers(users);
    setSession(user, remember);
    return user;
  }

  async function signIn(email, password, remember = true) {
    const cleanEmail = sanitizeEmail(email);
    if (!cleanEmail || !password) throw new Error("Enter your email and password.");

    await ensureDemoUser();
    const users = loadUsers();
    const user = users.find(u => u.email === cleanEmail);
    if (!user) throw new Error("No account found with that email.");

    const candidate = await hashPassword(password, user.passwordSalt);
    if (candidate !== user.passwordHash) {
      throw new Error("Incorrect password. Please try again.");
    }

    setSession(user, remember);
    return user;
  }

  async function signInDemo() {
    await ensureDemoUser();
    return signIn(DEMO_EMAIL, DEMO_PASS, true);
  }

  async function upsertUserByAdmin({ id, name, email, phone = "", role = "guardian", password = "", householdId = "default" }) {
    const cleanEmail = sanitizeEmail(email);
    const cleanName = String(name || "").trim();
    if (!cleanName) throw new Error("Name is required.");
    if (!cleanEmail || !cleanEmail.includes("@")) throw new Error("A valid email is required.");

    const users = loadUsers();
    const conflict = users.find(u => u.email === cleanEmail && u.id !== id);
    if (conflict) throw new Error("Another account already uses this email.");

    const now = new Date().toISOString();
    const idx = id ? users.findIndex(u => u.id === id) : -1;

    if (idx >= 0) {
      const existing = users[idx];
      existing.name = cleanName;
      existing.email = cleanEmail;
      existing.phone = String(phone || "").trim();
      existing.role = ["guardian", "elder", "admin"].includes(role) ? role : existing.role;
      existing.householdId = String(householdId || existing.householdId || "default").trim() || "default";
      if (password) {
        if (password.length < 6) throw new Error("New password must be at least 6 characters.");
        existing.passwordSalt = randomSalt();
        existing.passwordHash = await hashPassword(password, existing.passwordSalt);
      }
      existing.updatedAt = now;
      saveUsers(users);
      return existing;
    }

    if (!password || password.length < 6) {
      throw new Error("Password must be at least 6 characters.");
    }
    const salt = randomSalt();
    const hash = await hashPassword(password, salt);
    const created = {
      id: makeId(),
      householdId: String(householdId || "default").trim() || "default",
      name: cleanName,
      email: cleanEmail,
      phone: String(phone || "").trim(),
      role: ["guardian", "elder", "admin"].includes(role) ? role : "guardian",
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      updatedAt: now
    };
    users.push(created);
    saveUsers(users);
    return created;
  }

  function removeUser(userId) {
    const users = loadUsers();
    if (users.length <= 1) {
      throw new Error("At least one user account must remain.");
    }
    const next = users.filter(u => u.id !== userId);
    saveUsers(next);
    const current = getSession();
    if (current && current.id === userId) {
      clearSession();
      return { signedOut: true, users: next };
    }
    return { signedOut: false, users: next };
  }

  function mergeRemoteUsers(remoteUsers) {
    const local = loadUsers();
    const map = new Map();
    for (const u of local) map.set(u.id, u);
    for (const r of remoteUsers) {
      const ex = map.get(r.id);
      if (!ex || String(r.updatedAt || "") >= String(ex.updatedAt || "")) {
        map.set(r.id, r);
      }
    }
    const merged = Array.from(map.values());
    saveUsers(merged);
    return merged;
  }

  return {
    DEMO_EMAIL,
    DEMO_PASS,
    loadUsers,
    saveUsers,
    ensureDemoUser,
    getSession,
    setSession,
    clearSession,
    signUp,
    signIn,
    signInDemo,
    upsertUserByAdmin,
    removeUser,
    mergeRemoteUsers
  };
})();
