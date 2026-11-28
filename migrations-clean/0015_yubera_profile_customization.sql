-- Custom profile name and avatar fields for the Android profile/editor.
ALTER TABLE yume_profiles ADD COLUMN custom_name TEXT;
ALTER TABLE yume_profiles ADD COLUMN avatar_url TEXT;
ALTER TABLE yume_profiles ADD COLUMN avatar_data_url TEXT;
