-- Portalrinth's default accent is Crimson. The old 'theme' default came
-- from the upstream launcher and resolves to Noctrinth's purple on dark themes.
-- Keep 'theme' available as an explicit user choice, but migrate the old default.
UPDATE settings
SET accent_preset = 'crimson'
WHERE accent_preset = 'theme';
