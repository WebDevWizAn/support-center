CREATE TABLE IF NOT EXISTS Session (
  id TEXT NOT NULL PRIMARY KEY,
  shop TEXT NOT NULL,
  state TEXT NOT NULL,
  isOnline INTEGER NOT NULL DEFAULT 0,
  scope TEXT,
  expires INTEGER,
  accessToken TEXT NOT NULL,
  userId TEXT,
  firstName TEXT,
  lastName TEXT,
  email TEXT,
  accountOwner INTEGER NOT NULL DEFAULT 0,
  locale TEXT,
  collaborator INTEGER DEFAULT 0,
  emailVerified INTEGER DEFAULT 0,
  refreshToken TEXT,
  refreshTokenExpires INTEGER
);
