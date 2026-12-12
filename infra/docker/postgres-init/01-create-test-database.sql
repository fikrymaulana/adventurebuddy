-- Runs once, when the data volume is first created.
-- Integration tests use a separate database so they never touch development data.
CREATE DATABASE adventure_buddy_test OWNER adventure_buddy;
