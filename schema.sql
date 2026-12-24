PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  passcode_salt TEXT NOT NULL,
  passcode_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS meal_attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL,
  meal_date TEXT NOT NULL,
  meal_type TEXT NOT NULL CHECK(meal_type IN ('breakfast', 'lunch', 'dinner')),
  checked_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'employee',
  UNIQUE(employee_id, meal_date, meal_type),
  FOREIGN KEY(employee_id) REFERENCES employees(id)
);

CREATE TABLE IF NOT EXISTS meal_absences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL,
  meal_date TEXT NOT NULL,
  meal_type TEXT NOT NULL CHECK(meal_type IN ('breakfast', 'lunch', 'dinner')),
  submitted_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK(status IN ('active', 'overridden', 'cancelled')),
  source TEXT NOT NULL DEFAULT 'employee',
  FOREIGN KEY(employee_id) REFERENCES employees(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_meal_absences_one_active
ON meal_absences(employee_id, meal_date, meal_type)
WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_attendance_date_meal
ON meal_attendance(meal_date, meal_type);

CREATE INDEX IF NOT EXISTS idx_absences_date_meal_status
ON meal_absences(meal_date, meal_type, status);

CREATE INDEX IF NOT EXISTS idx_attendance_employee_date
ON meal_attendance(employee_id, meal_date);

CREATE INDEX IF NOT EXISTS idx_absences_employee_date
ON meal_absences(employee_id, meal_date);
