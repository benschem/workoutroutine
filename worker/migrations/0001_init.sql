CREATE TABLE sessions (
  at              INTEGER PRIMARY KEY,
  location        TEXT NOT NULL CHECK (location IN ('gym','home')),
  completed_count INTEGER NOT NULL,
  removed_count   INTEGER NOT NULL,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000)
) STRICT;

CREATE TABLE session_entries (
  session_at      INTEGER NOT NULL
                    REFERENCES sessions(at) ON DELETE CASCADE,
  position        INTEGER NOT NULL,
  slug            TEXT NOT NULL,
  weight_kg       REAL,
  reps            INTEGER NOT NULL,
  sets_completed  INTEGER,
  PRIMARY KEY (session_at, position)
) STRICT;

CREATE INDEX session_entries_slug ON session_entries (slug);

CREATE TABLE outcomes (
  slug      TEXT NOT NULL,
  location  TEXT NOT NULL CHECK (location IN ('gym','home')),
  at        INTEGER NOT NULL,
  outcome   TEXT NOT NULL
              CHECK (outcome IN ('progress','hold','deload-suggested')),
  PRIMARY KEY (slug, location, at)
) STRICT;

CREATE INDEX outcomes_slug_location_at ON outcomes (slug, location, at DESC);

CREATE TABLE working_weights (
  slug       TEXT NOT NULL,
  location   TEXT NOT NULL CHECK (location IN ('gym','home')),
  kg         REAL NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (slug, location)
) STRICT;

CREATE TABLE meta (
  id                 INTEGER PRIMARY KEY CHECK (id = 1),
  last_worked_out_at INTEGER,
  last_location      TEXT CHECK (last_location IN ('gym','home'))
) STRICT;
INSERT INTO meta (id) VALUES (1);
