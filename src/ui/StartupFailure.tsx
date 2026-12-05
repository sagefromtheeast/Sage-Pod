import { reloadAppAsync } from 'expo';
import { Directory } from 'expo-file-system';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { createIn } from '@/backup/files';
import { exportFileName, exportMimeType } from '@/backup/formats';
import { exportDatabaseBytes } from '@/db/backup';
import { palettes, radius, space, type as typography } from '@/ui/theme';

// Drawn before settings load, so it can't know the listener's theme.
const theme = palettes.dark;

/**
 * What the listener sees when the database can't be opened or brought up to
 * this version. Their library is still on the phone, so offer to save it
 * (SQLite's backup API copies it whatever version it is at) and to try again.
 */
export function StartupFailure({ message }: { message: string }) {
  const [status, setStatus] = useState<string | null>(null);

  const saveBackup = async () => {
    let folder: Directory;
    try {
      folder = await Directory.pickDirectoryAsync();
    } catch {
      return; // Backed out of the picker.
    }
    try {
      const name = exportFileName('database', Date.now());
      createIn(folder, name, exportMimeType('database')).write(await exportDatabaseBytes());
      setStatus(`Saved ${name}. You can restore it from Settings › Import/Export once Sage Pod opens.`);
    } catch (error) {
      setStatus(`Couldn't save a backup: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return (
    <View style={[styles.centered, { backgroundColor: theme.bg }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
        Sage Pod couldn't finish starting
      </Text>
      <Text style={[styles.body, { color: theme.textMuted }]}>
        Your podcasts and listening history are still on this phone. Save a backup to be safe, then try again.
      </Text>
      <Text style={[styles.detail, { color: theme.textMuted }]}>{message}</Text>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          onPress={() => void saveBackup()}
          style={[styles.button, { backgroundColor: theme.accent }]}
        >
          <Text style={[styles.buttonText, { color: theme.onAccent }]}>Save a backup</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => void reloadAppAsync()}
          style={[styles.button, { borderColor: theme.border, borderWidth: StyleSheet.hairlineWidth }]}
        >
          <Text style={[styles.buttonText, { color: theme.text }]}>Try again</Text>
        </Pressable>
      </View>
      {status ? (
        <Text accessibilityLiveRegion="polite" style={[styles.body, { color: theme.text }]}>
          {status}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    padding: space.xl,
  },
  title: { ...typography.heading, textAlign: 'center' },
  body: { ...typography.body, textAlign: 'center' },
  detail: { ...typography.caption, textAlign: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md, marginTop: space.sm },
  button: { paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.pill, minHeight: 44, justifyContent: 'center' },
  buttonText: { ...typography.subheading },
});
