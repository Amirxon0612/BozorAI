CREATE TABLE IF NOT EXISTS observations (
  target TEXT NOT NULL,
  city TEXT NOT NULL,
  observed TEXT NOT NULL,
  day TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (target, city, observed)
);
CREATE INDEX IF NOT EXISTS observations_day ON observations(day, target);
CREATE TABLE IF NOT EXISTS source_status (
  source TEXT PRIMARY KEY,
  checked TEXT NOT NULL,
  payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS refresh_lease (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  until_ms INTEGER NOT NULL,
  token TEXT NOT NULL
);
