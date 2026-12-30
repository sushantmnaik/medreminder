/* ==========================================================================
   DoseCue — Configuration, Compartment Map & Localized Voice Scripts
   ========================================================================== */
window.DoseCueConfig = {
  APP_VERSION: "1.1.0",
  STORAGE_KEY: "dosecue_state_v2",
  LEGACY_STORAGE_KEY: "dosecue_state_v1",
  USERS_KEY: "dosecue_users_v1",
  SESSION_KEY: "dosecue_session_v1",
  SYNC_QUEUE_KEY: "dosecue_sync_dirty_v1",

  DAYS: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  DAYS_FULL: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],

  ROLES: {
    guardian: { label: "Parent / Guardian" },
    elder: { label: "Patient / Elder" },
    admin: { label: "Household Admin" }
  },

  COMPARTMENTS: [
    { id: 1, code: "C1", label: "Mon", color: "#0D9488", colorName: "Teal" },
    { id: 2, code: "C2", label: "Tue", color: "#2563EB", colorName: "Blue" },
    { id: 3, code: "C3", label: "Wed", color: "#7C3AED", colorName: "Violet" },
    { id: 4, code: "C4", label: "Thu", color: "#D97706", colorName: "Amber" },
    { id: 5, code: "C5", label: "Fri", color: "#DB2777", colorName: "Pink" },
    { id: 6, code: "C6", label: "Sat", color: "#059669", colorName: "Emerald" },
    { id: 7, code: "C7", label: "Sun", color: "#475569", colorName: "Slate" }
  ],

  LANGUAGES: {
    en: { label: "English", bcp47: "en-IN" },
    hi: { label: "हिन्दी (Hindi)", bcp47: "hi-IN" },
    kn: { label: "ಕನ್ನಡ (Kannada)", bcp47: "kn-IN" }
  },

  VOICE_TEMPLATES: {
    en: {
      reminder: (med, dose, comp, colorName) =>
        `Time to take ${med}, ${dose || ""}. Please open glowing compartment ${comp}, ${colorName} light, take with water, and press Taken.`,
      wrongLid: (openComp, rightComp) =>
        `Wrong compartment. Compartment ${openComp} is locked. Please open glowing compartment ${rightComp}.`,
      confirmed: (med) => `${med} marked as taken. Well done.`,
      snoozed: (mins) => `Reminder snoozed for ${mins} minutes.`,
      test: () => `Hello. This is your DoseCue medication reminder voice test. Audio is working clearly.`
    },
    hi: {
      reminder: (med, dose, comp) =>
        `दवा लेने का समय हो गया है। ${med} ${dose || ""}। कृपया चमकता हुआ डिब्बा नंबर ${comp} खोलें, पानी के साथ दवा लें, और टेकन बटन दबाएँ।`,
      wrongLid: (openComp, rightComp) =>
        `गलत डिब्बा। डिब्बा ${openComp} बंद है। कृपया चमकता हुआ डिब्बा ${rightComp} खोलें।`,
      confirmed: (med) => `${med} दर्ज हो गई है। धन्यवाद।`,
      snoozed: (mins) => `रिमाइंडर ${mins} मिनट के लिए टाल दिया गया है।`,
      test: () => `नमस्ते। यह डोज़क्यू दवा रिमाइंडर की आवाज़ जांच है।`
    },
    kn: {
      reminder: (med, dose, comp) =>
        `ಔಷಧಿ ತೆಗೆದುಕೊಳ್ಳುವ ಸಮಯವಾಗಿದೆ. ${med} ${dose || ""}. ದಯವಿಟ್ಟು ಹೊಳೆಯುತ್ತಿರುವ ಕಂಪಾರ್ಟ್‌ಮೆಂಟ್ ${comp} ತೆರೆಯಿರಿ, ನೀರಿನೊಂದಿಗೆ ತೆಗೆದುಕೊಳ್ಳಿ ಮತ್ತು ಟೇಕನ್ ಒತ್ತಿರಿ.`,
      wrongLid: (openComp, rightComp) =>
        `ತಪ್ಪು ಕಂಪಾರ್ಟ್‌ಮೆಂಟ್. ದಯವಿಟ್ಟು ಹೊಳೆಯುತ್ತಿರುವ ಕಂಪಾರ್ಟ್‌ಮೆಂಟ್ ${rightComp} ತೆರೆಯಿರಿ.`,
      confirmed: (med) => `${med} ತೆಗೆದುಕೊಂಡಿರುವುದು ದಾಖಲಾಗಿದೆ. ಧನ್ಯವಾದಗಳು.`,
      snoozed: (mins) => `ಜ್ಞಾಪನೆಯನ್ನು ${mins} ನಿಮಿಷ ಮುಂದೂಡಲಾಗಿದೆ.`,
      test: () => `ನಮಸ್ಕಾರ. ಇದು ಡೋಸ್‌ಕ್ಯೂ ಔಷಧಿ ಜ್ಞಾಪನೆಯ ಧ್ವನಿ ಪರೀಕ್ಷೆಯಾಗಿದೆ.`
    }
  },

  DEFAULT_SETTINGS: {
    patientName: "Household Member",
    caregiverName: "Primary Caregiver",
    caregiverPhone: "",
    language: "en",
    voiceEnabled: true,
    soundEnabled: true,
    volume: 0.75,
    vibrationEnabled: true,
    highContrast: false,
    fontSize: "normal",
    snoozeMinutes: 10,
    maxSnoozes: 2,
    missedAfterMinutes: 15,
    notificationsEnabled: false,
    turso: {
      url: "",
      token: "",
      householdId: "default",
      autoSync: true,
      lastSyncedAt: null
    }
  },

  SCHEMA_SQL: `CREATE TABLE IF NOT EXISTS users (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'guardian',
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS patients (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  age INTEGER,
  relation TEXT NOT NULL DEFAULT 'Self',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE IF NOT EXISTS guardians (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  relation TEXT NOT NULL DEFAULT 'Parent / Guardian',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  notify_missed INTEGER NOT NULL DEFAULT 1,
  notify_refill INTEGER NOT NULL DEFAULT 1,
  is_primary INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  patient_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  dosage TEXT NOT NULL DEFAULT '',
  compartment INTEGER NOT NULL,
  time TEXT NOT NULL,
  days_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
  instructions TEXT NOT NULL DEFAULT '',
  remaining_pills INTEGER NOT NULL DEFAULT 30,
  refill_threshold INTEGER NOT NULL DEFAULT 7,
  pills_per_dose INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE IF NOT EXISTS dose_logs (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  patient_id TEXT NOT NULL DEFAULT '',
  schedule_id TEXT NOT NULL,
  medication_name TEXT NOT NULL,
  dosage TEXT NOT NULL DEFAULT '',
  compartment INTEGER NOT NULL,
  scheduled_date TEXT NOT NULL,
  scheduled_time TEXT NOT NULL,
  status TEXT NOT NULL,
  action_time TEXT,
  snooze_count INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'app',
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT NOT NULL,
  household_id TEXT NOT NULL DEFAULT 'default',
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  compartment INTEGER,
  schedule_id TEXT,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE IF NOT EXISTS app_settings (
  household_id TEXT NOT NULL DEFAULT 'default',
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, key)
);`
};
